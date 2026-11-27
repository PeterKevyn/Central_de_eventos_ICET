const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
const { prepareDatabase } = require('../test-support/database');
const { createApp } = require('../app');
const argon2 = require('argon2');

test('gestão, publicação, imagens e capacidade de eventos e atividades', async () => {
  const database = await prepareDatabase();
  const app = createApp({
    database,
    config: { appOrigin: 'http://localhost:3000', production: false, maxImageBytes: 1024 },
    sendVerification: async () => {},
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  // As contas já existentes podem ter senhas criadas sob o limite anterior.
  const password = 'senha-de-teste-segura';
  const eventInput = {
    titulo: 'Connect Tech', descricao: 'Programação acadêmica',
    inicio_em: '2027-03-18T08:00:00-04:00', fim_em: '2027-03-18T18:00:00-04:00',
  };
  const activityInput = {
    titulo: 'Palestra', descricao: 'Uma palestra', tipo: 'Palestra', local: 'Auditório',
    ministrante: 'Pessoa', inicio_em: '2027-03-18T09:00:00-04:00', fim_em: '2027-03-18T10:00:00-04:00',
    inscricoes_abrem_em: '2027-01-01T00:00:00-04:00', inscricoes_encerram_em: '2027-03-18T09:00:00-04:00',
    capacidade: 1,
  };

  async function request(path, { method = 'GET', body, cookie, form, origin } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    if (origin) headers.Origin = origin;
    const res = await fetch(base + path, {
      method, headers, body: form || (body === undefined ? undefined : JSON.stringify(body)),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      body: res.headers.get('content-type')?.includes('application/json') ? JSON.parse(bytes.toString()) : null,
      bytes, headers: res.headers, cookie: res.headers.get('set-cookie')?.split(';')[0],
    };
  }

  async function account(profile) {
    const id = randomUUID();
    const email = id + '@example.com';
    await database.query(
      'INSERT INTO usuarios (id, nome, email, senha_hash, perfil) VALUES ($1, $2, $3, $4, $5)',
      [id, profile, email, await argon2.hash(password, { type: argon2.argon2id }), profile],
    );
    const result = await request('/auth/login', { method: 'POST', body: { email, senha: password } });
    assert.equal(result.status, 200);
    return { id, cookie: result.cookie };
  }

  function imageForm(data, field, buffer, filename = 'imagem.png') {
    const form = new FormData();
    form.append('dados', JSON.stringify(data));
    form.append(field, new Blob([buffer], { type: 'image/png' }), filename);
    return form;
  }

  try {
    const owner = await account('organizador');
    const other = await account('organizador');
    const student = await account('aluno');
    const admin = await account('admin');
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#287' } }).png().toBuffer();
    const jpeg = await sharp(png).jpeg().toBuffer();
    for (const cookie of [undefined, student.cookie, admin.cookie]) {
      assert.equal((await request('/organizador/eventos', { cookie })).status, cookie ? 403 : 401);
    }
    const created = await request('/organizador/eventos', {
      method: 'POST', cookie: owner.cookie, form: imageForm(eventInput, 'logo', png),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.dados.possui_logo, true);
    const eventId = created.body.dados.id;
    const eventPath = '/organizador/eventos/' + eventId;
    assert.equal((await request(eventPath, { cookie: other.cookie })).status, 404);
    assert.equal((await request(eventPath, {
      method: 'PATCH', cookie: other.cookie, body: { titulo: 'Invasão' },
    })).status, 404);
    assert.equal((await request('/eventos/' + eventId)).status, 404);
    assert.equal((await request('/eventos/' + eventId + '/logo')).status, 404);
    assert.equal((await request('/eventos')).body.paginacao.total, 0);
    assert.equal((await request(eventPath + '/publicacao', { method: 'POST', cookie: owner.cookie })).status, 409);
    const privateLogo = await request(eventPath + '/logo', { cookie: owner.cookie });
    assert.equal(privateLogo.status, 200);
    assert.deepEqual(privateLogo.bytes, png);

    const createdActivity = await request(eventPath + '/atividades', {
      method: 'POST', cookie: owner.cookie, body: activityInput,
    });
    assert.equal(createdActivity.status, 201);
    const activityId = createdActivity.body.dados.id;
    const activityPath = eventPath + '/atividades/' + activityId;
    assert.equal((await request(activityPath + '/publicacao', { method: 'POST', cookie: owner.cookie })).status, 200);
    assert.equal((await request(eventPath + '/publicacao', { method: 'POST', cookie: owner.cookie })).status, 200);
    const publicActivity = '/eventos/' + eventId + '/atividades/' + activityId;
    assert.equal((await request('/eventos')).body.paginacao.total, 1);
    assert.equal((await request('/eventos/' + eventId + '/atividades')).body.dados.length, 1);
    assert.equal((await request('/eventos?pagina=2')).body.paginacao.total, 1);
    assert.equal((await request('/eventos?pagina=2')).body.dados.length, 0);
    assert.equal((await request('/eventos?limite=0')).status, 400);
    assert.equal((await request('/eventos/invalido')).status, 400);
    assert.equal((await request(publicActivity)).body.dados.estado, undefined);
    const publicLogo = await request('/eventos/' + eventId + '/logo');
    assert.equal(publicLogo.headers.get('content-type'), 'image/png');
    assert.equal(publicLogo.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(publicLogo.bytes, png);
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, form: imageForm({}, 'imagem', jpeg, 'pessoa.jpg'),
    })).status, 200);
    assert.equal((await request(publicActivity + '/imagem')).headers.get('content-type'), 'image/jpeg');
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { titulo: 'Nova palestra' },
    })).body.dados.possui_imagem, true);
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { remover_imagem: true },
    })).body.dados.possui_imagem, false);
    assert.equal((await request(publicActivity + '/imagem')).status, 404);
    assert.equal((await request(eventPath, {
      method: 'PATCH', cookie: owner.cookie, body: { descricao: '' },
    })).status, 422);
    assert.equal((await request(eventPath, {
      method: 'PATCH', cookie: owner.cookie, body: { inicio_em: '2027-02-30T08:00:00-04:00' },
    })).status, 422);
    assert.equal((await request(eventPath, {
      method: 'PATCH', cookie: owner.cookie, body: { titulo: 'Outro' }, origin: 'https://externo.example',
    })).status, 403);
    assert.equal((await request(eventPath, {
      method: 'PATCH', cookie: owner.cookie, body: JSON.parse('{"__proto__":"invasao"}'),
    })).status, 422);
    assert.equal((await request(eventPath, {
      method: 'PATCH', cookie: owner.cookie, body: { inicio_em: '2027-03-18T09:30:00-04:00' },
    })).status, 422);
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { inscricoes_encerram_em: '2027-03-18T09:01:00-04:00' },
    })).status, 422);
    const invalidUpload = await request('/organizador/eventos', {
      method: 'POST', cookie: owner.cookie, form: imageForm(eventInput, 'logo', Buffer.from('texto')),
    });
    assert.equal(invalidUpload.status, 415);
    const corrupted = await request('/organizador/eventos', {
      method: 'POST', cookie: owner.cookie, form: imageForm(eventInput, 'logo', png.subarray(0, 20)),
    });
    assert.equal(corrupted.status, 422);
    const oversized = await request('/organizador/eventos', {
      method: 'POST', cookie: owner.cookie, form: imageForm(eventInput, 'logo', Buffer.alloc(1025)),
    });
    assert.equal(oversized.status, 413);
    assert.equal((await request('/organizador/eventos', { cookie: owner.cookie })).body.paginacao.total, 1);

    const secondEvent = await request('/organizador/eventos', {
      method: 'POST', cookie: other.cookie, body: eventInput,
    });
    assert.equal((await request('/organizador/eventos/' + secondEvent.body.dados.id + '/atividades/' + activityId,
      { cookie: other.cookie })).status, 404);

    const confirmed = randomUUID();
    const waiting = randomUUID();
    const next = randomUUID();
    await database.query(`
      INSERT INTO inscricoes (id, aluno_id, atividade_id, estado, confirmado_em)
      VALUES ($1, $2, $3, 'confirmada', clock_timestamp())
    `, [confirmed, student.id, activityId]);
    const queuedA = await account('aluno');
    const queuedB = await account('aluno');
    for (const [id, aluno] of [[waiting, queuedA.id], [next, queuedB.id]]) {
      await database.query(`
        INSERT INTO inscricoes (id, aluno_id, atividade_id, estado, ordem_fila)
        VALUES ($1, $2, $3, 'em_espera', nextval('inscricoes_ordem_fila_seq'))
      `, [id, aluno, activityId]);
    }
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { capacidade: 2 },
    })).body.dados.vagas_disponiveis, 0);
    const firstPromotion = await database.query('SELECT estado FROM inscricoes WHERE id = $1', [waiting]);
    assert.equal(firstPromotion.rows[0].estado, 'confirmada');
    assert.equal((await database.query('SELECT estado FROM inscricoes WHERE id = $1', [next])).rows[0].estado, 'em_espera');
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { capacidade: 1 },
    })).status, 409);
    assert.equal((await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { fim_em: '2027-03-18T11:00:00-04:00' },
    })).status, 409);
    const opened = await request(activityPath, {
      method: 'PATCH', cookie: owner.cookie, body: { capacidade: null },
    });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.dados.vagas_disponiveis, null);
    assert.equal((await database.query('SELECT count(*)::int AS total FROM notificacoes')).rows[0].total, 2);
    await request(activityPath, { method: 'PATCH', cookie: owner.cookie, body: { capacidade: null } });
    assert.equal((await database.query('SELECT count(*)::int AS total FROM notificacoes')).rows[0].total, 2);

    const historyPath = '/organizador/historico/eventos/' + eventId;
    assert.equal((await request('/organizador/historico/eventos')).status, 401);
    assert.equal((await request('/organizador/historico/eventos', { cookie: student.cookie })).status, 403);
    assert.equal((await request('/organizador/historico/eventos', { cookie: admin.cookie })).status, 403);
    assert.equal((await request(historyPath, { cookie: other.cookie })).status, 404);
    assert.equal((await request('/organizador/historico/eventos', { cookie: owner.cookie })).body.paginacao.total, 1);
    const extraActivity = await request(eventPath + '/atividades', {
      method: 'POST', cookie: owner.cookie, body: { ...activityInput, titulo: 'Atividade excluída' },
    });
    assert.equal(extraActivity.status, 201);
    assert.equal((await request(eventPath + '/atividades/' + extraActivity.body.dados.id, {
      method: 'DELETE', cookie: owner.cookie,
    })).status, 204);
    assert.equal((await request(eventPath + '/atividades', { cookie: owner.cookie })).body.paginacao.total, 1);
    const activityHistory = await request(historyPath + '/atividades', { cookie: owner.cookie });
    assert.equal(activityHistory.body.paginacao.total, 2);
    assert.ok(activityHistory.body.dados.find((row) => row.id === extraActivity.body.dados.id).excluido_em);

    assert.equal((await request(eventPath + '/cancelamento', {
      method: 'POST', cookie: owner.cookie, body: { motivo: 'Evento cancelado' },
    })).status, 200);
    assert.equal((await request(publicActivity)).status, 404);
    assert.equal((await request('/eventos/' + eventId + '/logo')).status, 404);
    assert.equal((await database.query("SELECT count(*)::int AS total FROM inscricoes WHERE estado = 'cancelada'")).rows[0].total, 3);
    assert.equal((await request(activityPath + '/publicacao', { method: 'POST', cookie: owner.cookie })).status, 409);
    assert.equal((await request(eventPath, { method: 'DELETE', cookie: owner.cookie })).status, 204);
    assert.equal((await request(eventPath, { method: 'DELETE', cookie: owner.cookie })).status, 204);
    assert.equal((await request(eventPath, { cookie: owner.cookie })).status, 404);
    assert.equal((await database.query('SELECT count(*)::int AS total FROM inscricoes')).rows[0].total, 3);
    const history = await request('/organizador/historico/eventos', { cookie: owner.cookie });
    assert.equal(history.body.paginacao.total, 1);
    assert.equal(history.body.dados[0].id, eventId);
    assert.ok(history.body.dados[0].excluido_em);
    assert.equal((await request(historyPath, { cookie: owner.cookie })).body.dados.titulo, eventInput.titulo);
    assert.equal((await request(historyPath + '/atividades', { cookie: owner.cookie })).body.paginacao.total, 2);
    assert.equal((await request(activityPath + '/inscricoes?estado=todas', { cookie: owner.cookie })).body.paginacao.total, 3);
    assert.equal((await request('/organizador/historico/eventos?pagina=2&limite=1', { cookie: owner.cookie })).body.dados.length, 0);
    assert.equal((await request(historyPath, { method: 'PATCH', cookie: owner.cookie, body: { titulo: 'Alteração' } })).status, 404);
    assert.equal((await request('/eventos/' + eventId)).status, 404);
    assert.equal((await request(historyPath + '/atividades', { cookie: other.cookie })).status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await database.close();
  }
});
