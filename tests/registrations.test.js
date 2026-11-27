const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { prepareDatabase } = require('../test-support/database');
const { createApp } = require('../app');
const { hashPassword } = require('../microservices/auth/password');
const { expireWaiting } = require('../microservices/inscricoes/service');

test('inscrições concorrentes, fila, cancelamento, notificações e relatórios', async () => {
  const database = await prepareDatabase();
  const app = createApp({
    database, config: { appOrigin: 'http://localhost:3000', production: false },
    sendVerification: async () => {},
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  const start = Date.now() + 2 * 24 * 60 * 60 * 1000;
  const date = (hours) => new Date(start + hours * 60 * 60 * 1000).toISOString();
  const password = 'senha-teste';
  const passwordHash = await hashPassword(password);

  async function request(path, user, method = 'GET', body) {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(user ? { Cookie: user.cookie } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return {
      status: res.status, body: text.startsWith('{') ? JSON.parse(text) : null,
      cookie: res.headers.get('set-cookie')?.split(';')[0],
    };
  }

  async function account(name, profile = 'aluno') {
    const id = randomUUID();
    const email = id + '@example.com';
    await database.query('INSERT INTO usuarios (id, nome, email, senha_hash, perfil) VALUES ($1, $2, $3, $4, $5)',
      [id, name, email, passwordHash, profile]);
    const result = await request('/auth/login', null, 'POST', { email, senha: password });
    assert.equal(result.status, 200);
    return { id, cookie: result.cookie };
  }

  async function makeEvent(owner) {
    const result = await request('/organizador/eventos', owner, 'POST', {
      titulo: 'Evento', descricao: 'Descrição', inicio_em: date(0), fim_em: date(12),
    });
    assert.equal(result.status, 201);
    return result.body.dados.id;
  }

  async function makeActivity(owner, eventId, begin = 1, end = 2, capacity = 1) {
    const result = await request('/organizador/eventos/' + eventId + '/atividades', owner, 'POST', {
      titulo: 'Atividade', descricao: 'Descrição', tipo: 'Palestra', local: 'Auditório', ministrante: 'Pessoa',
      inicio_em: date(begin), fim_em: date(end), capacidade: capacity,
      inscricoes_abrem_em: new Date(Date.now() - 86400000).toISOString(),
      inscricoes_encerram_em: date(begin),
    });
    assert.equal(result.status, 201);
    const id = result.body.dados.id;
    assert.equal((await request('/organizador/eventos/' + eventId + '/atividades/' + id + '/publicacao', owner, 'POST')).status, 200);
    return id;
  }

  const registrationPath = (eventId, id) => '/eventos/' + eventId + '/atividades/' + id + '/inscricoes';
  const cancelPath = (id) => '/me/inscricoes/' + id + '/cancelamento';
  const managePath = (eventId, id) => '/organizador/eventos/' + eventId + '/atividades/' + id;
  try {
    const owner = await account('Organizador', 'organizador');
    const stranger = await account('Outro organizador', 'organizador');
    const a = await account('Aluno A');
    const b = await account('Aluno B');
    const c = await account('Aluno C');
    const d = await account('Aluno D');
    const e = await account('Aluno E');
    const f = await account('Aluno F');
    const event = await makeEvent(owner);
    const main = await makeActivity(owner, event);
    assert.equal((await request(registrationPath(event, main), a, 'POST')).status, 404);
    await request('/organizador/eventos/' + event + '/publicacao', owner, 'POST');
    assert.equal((await request(registrationPath(event, main), null, 'POST')).status, 401);
    assert.equal((await request(registrationPath(event, main), owner, 'POST')).status, 403);
    assert.equal((await request(registrationPath(event, main), a, 'POST', { aluno_id: b.id })).status, 422);
    const race = await Promise.all([a, b].map((user) => request(registrationPath(event, main), user, 'POST')));
    assert.ok(race.every((result) => result.status === 201));
    assert.deepEqual(race.map((result) => result.body.dados.estado).sort(), ['confirmada', 'em_espera']);
    const winningIndex = race.findIndex((result) => result.body.dados.estado === 'confirmada');
    const winner = [a, b][winningIndex];
    const waiting = [a, b][1 - winningIndex];
    const winningId = race[winningIndex].body.dados.id;
    const waitingId = race[1 - winningIndex].body.dados.id;
    const third = await request(registrationPath(event, main), c, 'POST');
    assert.equal(third.body.dados.estado, 'em_espera');
    assert.equal((await request(registrationPath(event, main), waiting, 'POST')).body.erro.codigo, 'INSCRICAO_DUPLICADA');
    const ownerList = await request(managePath(event, main) + '/inscricoes?estado=em_espera', owner);
    assert.deepEqual(ownerList.body.dados.map((row) => row.aluno.id), [waiting.id, c.id]);
    assert.equal(ownerList.body.dados[0].aluno.email, undefined);
    assert.equal((await request(managePath(event, main) + '/inscricoes', stranger)).status, 404);
    assert.equal((await request('/me/inscricoes/' + winningId, c)).status, 404);
    assert.equal((await request(cancelPath(winningId), c, 'POST')).status, 404);
    assert.equal((await request('/me/inscricoes?estado=invalido', a)).status, 400);
    assert.equal((await request('/me/inscricoes?limite=1&pagina=99', waiting)).body.paginacao.total, 1);

    // Um cancelamento disputa a vaga com uma nova solicitação. A fila tem prioridade.
    const [cancellation, newcomer] = await Promise.all([
      request(cancelPath(winningId), winner, 'POST', { motivo: 'Não poderei ir' }),
      request(registrationPath(event, main), d, 'POST'),
    ]);
    assert.equal(cancellation.status, 200);
    assert.equal(newcomer.body.dados.estado, 'em_espera');
    assert.equal((await request('/me/inscricoes/' + waitingId, waiting)).body.dados.estado, 'confirmada');
    const notices = await request('/me/notificacoes', waiting);
    assert.equal(notices.body.dados.length, 1);
    const notification = notices.body.dados[0];
    assert.equal(notification.inscricao_id, waitingId);
    assert.equal((await request('/me/notificacoes/' + notification.id, c, 'PATCH', { lida: true })).status, 404);
    const read = await request('/me/notificacoes/' + notification.id, waiting, 'PATCH', { lida: true });
    assert.equal(read.status, 200);
    assert.equal((await request('/me/notificacoes/' + notification.id, waiting, 'PATCH',
      { lida: true })).body.dados.lido_em, read.body.dados.lido_em);
    await request(cancelPath(winningId), winner, 'POST');
    assert.equal((await request('/me/notificacoes', waiting)).body.dados.length, 1);

    const otherEvent = await makeEvent(stranger);
    const overlap = await makeActivity(stranger, otherEvent, 1.5, 2.5, null);
    const consecutive = await makeActivity(owner, event, 2, 3, null);
    await request('/organizador/eventos/' + otherEvent + '/publicacao', stranger, 'POST');
    assert.equal((await request(registrationPath(otherEvent, overlap), waiting, 'POST')).body.erro.codigo, 'CONFLITO_DE_HORARIO');
    assert.equal((await request(registrationPath(event, consecutive), waiting, 'POST')).body.dados.estado, 'confirmada');
    const summaryPath = '/organizador/eventos/' + event + '/resumo-inscricoes';
    assert.equal((await request(summaryPath, owner)).body.dados.participantes_distintos, 1);
    assert.equal((await request(summaryPath, stranger)).status, 404);

    // A primeira pessoa da fila adquire conflito em outro evento.
    assert.equal((await request(registrationPath(otherEvent, overlap), c, 'POST')).body.dados.estado, 'confirmada');
    await database.query('UPDATE atividades SET inscricoes_encerram_em = clock_timestamp() - interval \'1 second\' WHERE id = $1', [main]);
    assert.equal((await request(registrationPath(event, main), e, 'POST')).body.erro.codigo, 'PRAZO_INSCRICAO');
    await request(cancelPath(waitingId), waiting, 'POST');
    const skipped = await request('/me/inscricoes/' + third.body.dados.id, c);
    assert.equal(skipped.body.dados.estado, 'encerrada');
    assert.equal(skipped.body.dados.motivo_encerramento, 'CONFLITO_DE_HORARIO');
    assert.equal((await request('/me/inscricoes/' + newcomer.body.dados.id, d)).body.dados.estado, 'confirmada');
    assert.equal((await request('/me/notificacoes', d)).body.dados.length, 1);

    // Duplicidade e conflitos continuam bloqueados em chamadas simultâneas.
    const wide = await makeActivity(owner, event, 4, 5, null);
    const simultaneous = await Promise.all([1, 2].map(() => request(registrationPath(event, wide), e, 'POST')));
    assert.deepEqual(simultaneous.map((result) => result.status).sort(), [201, 409]);
    const wideOther = await makeActivity(stranger, otherEvent, 4.5, 5.5, null);
    const conflictRace = await Promise.all([
      request(registrationPath(event, wide), f, 'POST'),
      request(registrationPath(otherEvent, wideOther), f, 'POST'),
    ]);
    assert.deepEqual(conflictRace.map((result) => result.status).sort(), [201, 409]);
    assert.equal(conflictRace.find((result) => result.status === 409).body.erro.codigo, 'CONFLITO_DE_HORARIO');

    // Lista de espera termina no início. Cancelamento de confirmados passa a ser proibido.
    const expiring = await makeActivity(owner, event, 6, 7, 1);
    const pastConfirmed = await request(registrationPath(event, expiring), a, 'POST');
    const pastWaiting = await request(registrationPath(event, expiring), b, 'POST');
    assert.equal(pastConfirmed.body.dados.estado, 'confirmada');
    assert.equal(pastWaiting.body.dados.estado, 'em_espera');
    await database.query(`
      UPDATE atividades SET inicio_em = clock_timestamp(), fim_em = clock_timestamp() + interval '1 hour',
        inscricoes_encerram_em = clock_timestamp() - interval '1 second' WHERE id = $1
    `, [expiring]);
    assert.equal((await request(cancelPath(pastConfirmed.body.dados.id), a, 'POST')).body.erro.codigo, 'PRAZO_CANCELAMENTO');
    assert.equal((await request(cancelPath(pastWaiting.body.dados.id), b, 'POST')).body.erro.codigo, 'PRAZO_CANCELAMENTO');
    assert.equal(await expireWaiting(database), 1);
    assert.equal(await expireWaiting(database), 0);
    assert.equal((await request('/me/inscricoes/' + pastWaiting.body.dados.id, b)).body.dados.motivo_encerramento, 'ATIVIDADE_INICIADA');
    assert.equal((await request('/me/notificacoes', b)).body.dados.filter((row) =>
      row.inscricao_id === pastWaiting.body.dados.id).length, 0);

    // Histórico fica consultável após exclusão lógica.
    assert.equal((await request('/organizador/eventos/' + event, owner, 'DELETE')).status, 204);
    assert.equal((await request(summaryPath, owner)).body.dados.participantes_distintos, 0);
    assert.equal((await request(managePath(event, main) + '/inscricoes?estado=todas', owner)).body.paginacao.total, 4);
    assert.equal((await request('/me/inscricoes/' + winningId, winner)).status, 200);
    assert.equal((await request(managePath(event, main) + '/inscricoes?estado=todas', stranger)).status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await database.close();
  }
});
