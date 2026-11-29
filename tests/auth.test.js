const { prepareDatabase } = require('../test-support/database');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../app');
const { createAdmin } = require('../config/create-admin');
const { tokenHash } = require('../modules/auth/service');
const { createVerificationMailer } = require('../modules/auth/mail');
const { HttpError } = require('../utils/http');

test('cadastro, sessões, autorização administrativa e ativação por e-mail', async () => {
  const database = await prepareDatabase();
  const sent = [];
  let failMail = false;
  const app = createApp({
    database,
    config: {
      appOrigin: 'http://localhost:3000', production: false,
      smtpHost: 'smtp.example.test', mailFrom: 'noreply@example.test',
    },
    async sendVerification(email, token) {
      if (failMail) throw new HttpError(503, 'EMAIL_INDISPONIVEL', 'SMTP de teste indisponível');
      sent.push({ email, token });
    },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  const password = 'teste6';

  async function request(path, { method = 'GET', body, cookie, origin } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    if (origin) headers.Origin = origin;
    const response = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text.startsWith('{') ? JSON.parse(text) : null,
      cookie: response.headers.get('set-cookie'),
    };
  }

  async function login(email, senha = password) {
    const response = await request('/auth/login', {
      method: 'POST', body: { email, senha },
    });
    assert.equal(response.status, 200);
    assert.match(response.cookie, /HttpOnly/);
    assert.match(response.cookie, /SameSite=Lax/);
    return response.cookie.split(';')[0];
  }

  try {
    await assert.rejects(createVerificationMailer({})('aluno@example.com', 'token'), {
      status: 503, code: 'EMAIL_INDISPONIVEL',
    });
    await createAdmin(database, { nome: 'Admin', email: 'admin@example.com', senha: password });
    await assert.rejects(createAdmin(database, {
      nome: 'Outro admin', email: 'extra-admin@example.com', senha: 'a'.repeat(13),
    }), { status: 422, code: 'DADOS_INVALIDOS' });
    const adminCookie = await login('admin@example.com');
    assert.equal((await request('/admin/organizadores', {
      method: 'POST', body: { email: 'organizador@example.com' },
    })).status, 401);
    const authorization = await request('/admin/organizadores', {
      method: 'POST', cookie: adminCookie, body: { email: ' Organizador@Example.com ' },
    });
    assert.equal(authorization.status, 201);
    assert.equal(authorization.body.dados.email, 'organizador@example.com');
    const adminList = '/admin/organizadores';
    const organizerEmail = 'organizador@example.com';
    const revokePath = adminList + '/' + encodeURIComponent(organizerEmail);
    const list = cookie => request(adminList, { cookie });
    const revoke = cookie => request(revokePath, { method: 'DELETE', cookie });
    assert.equal((await list(adminCookie)).body.dados[0].status, 'pendente');
    await createAdmin(database, { nome: 'Segunda admin', email: 'segunda@example.com', senha: password });
    const secondAdmin = await login('segunda@example.com');
    assert.deepEqual((await list(secondAdmin)).body.dados, []);
    assert.equal((await revoke(secondAdmin)).status, 404);
    assert.equal((await revoke(adminCookie)).status, 204);
    assert.deepEqual((await list(adminCookie)).body.dados, []);
    const reauthorized = await request(adminList, { method: 'POST', cookie: adminCookie, body: { email: organizerEmail } });
    assert.equal(reauthorized.status, 201);
    const duplicateAuthorization = await request('/admin/organizadores', {
      method: 'POST', cookie: adminCookie, body: { email: 'organizador@example.com' },
    });
    assert.equal(duplicateAuthorization.status, 200);
    assert.equal(duplicateAuthorization.body.dados.autorizado_em, reauthorized.body.dados.autorizado_em);
    assert.equal((await request('/admin/organizadores', {
      method: 'POST', cookie: adminCookie, body: { email: 'admin@example.com' },
    })).status, 409);
    assert.equal((await request('/auth/cadastro', {
      method: 'POST', body: { nome: 'Tentativa', email: 'extra@example.com', senha: password, perfil: 'admin' },
    })).status, 422);
    assert.equal((await request('/auth/cadastro', {
      method: 'POST', body: { nome: 'Aluno', email: 'curta@example.com', senha: 'curta' },
    })).status, 422);

    const registered = await request('/auth/cadastro', {
      method: 'POST', body: { nome: 'Organizador', email: 'ORGANIZADOR@example.com', senha: password },
    });
    assert.equal(registered.status, 201);
    assert.equal(registered.body.dados.perfil, 'aluno');
    assert.equal(registered.body.dados.senha_hash, undefined);
    assert.equal((await request('/auth/cadastro', {
      method: 'POST', body: { nome: 'Aluno', email: 'longa@example.com', senha: 'a'.repeat(13) },
    })).status, 422);
    assert.equal((await request('/auth/cadastro', {
      method: 'POST', body: { nome: 'Duplicado', email: 'organizador@example.com', senha: password },
    })).status, 409);
    const studentCookie = await login('organizador@example.com');
    const secondCookie = await login('organizador@example.com');
    assert.equal((await request('/auth/me', { cookie: studentCookie })).body.dados.ativacao_organizador_disponivel, true);
    assert.equal((await request('/admin/organizadores', {
      method: 'POST', cookie: studentCookie, body: { email: 'terceiro@example.com' },
    })).status, 403);
    assert.equal((await request('/auth/logout', {
      method: 'POST', cookie: studentCookie, origin: 'https://outro.example',
    })).status, 403);

    assert.equal((await request('/auth/organizador/solicitar-verificacao', {
      method: 'POST', cookie: studentCookie,
    })).status, 202);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].email, 'organizador@example.com');
    const pending = await database.query(
      'SELECT token_hash FROM autorizacoes_organizador WHERE email = $1', ['organizador@example.com'],
    );
    assert.equal(pending.rows[0].token_hash, tokenHash(sent[0].token));
    assert.notEqual(pending.rows[0].token_hash, sent[0].token);

    failMail = true;
    assert.equal((await request('/auth/organizador/solicitar-verificacao', {
      method: 'POST', cookie: studentCookie,
    })).status, 503);
    const preserved = await database.query('SELECT token_hash FROM autorizacoes_organizador WHERE email = $1',
      ['organizador@example.com']);
    assert.equal(preserved.rows[0].token_hash, pending.rows[0].token_hash);
    failMail = false;

    assert.equal((await request('/auth/organizador/confirmar-email', {
      method: 'POST', cookie: studentCookie, body: { token: '0'.repeat(64) },
    })).status, 422);
    await database.query(`
      UPDATE autorizacoes_organizador SET token_expira_em = clock_timestamp() - interval '1 minute'
      WHERE email = $1
    `, ['organizador@example.com']);
    assert.equal((await request('/auth/organizador/confirmar-email', {
      method: 'POST', cookie: studentCookie, body: { token: sent[0].token },
    })).status, 422);
    assert.equal((await request('/auth/organizador/solicitar-verificacao', {
      method: 'POST', cookie: studentCookie,
    })).status, 202);
    assert.equal((await request('/auth/organizador/confirmar-email', {
      method: 'POST', cookie: studentCookie, body: { token: sent[0].token },
    })).status, 422);
    const confirmations = await Promise.all([1, 2].map(() => request('/auth/organizador/confirmar-email', {
      method: 'POST', cookie: studentCookie, body: { token: sent[1].token },
    })));
    assert.equal(confirmations.filter((response) => response.status === 204).length, 1);
    assert.ok(confirmations.every((response) => [204, 401, 403, 422].includes(response.status)));
    assert.equal((await request('/auth/me', { cookie: studentCookie })).status, 401);
    assert.equal((await request('/auth/me', { cookie: secondCookie })).status, 401);
    assert.equal((await list(adminCookie)).body.dados[0].status, 'ativada');
    const organizerCookie = await login('organizador@example.com');
    assert.equal((await request('/auth/me', { cookie: organizerCookie })).body.dados.perfil, 'organizador');
    assert.equal((await request('/admin/organizadores', {
      method: 'POST', cookie: organizerCookie, body: { email: 'terceiro@example.com' },
    })).status, 403);
    assert.equal((await list(organizerCookie)).status, 403);
    assert.equal((await revoke(organizerCookie)).status, 403);
    assert.equal((await revoke(adminCookie)).status, 204);
    assert.equal((await request('/auth/me', { cookie: organizerCookie })).status, 401);
    const revokedCookie = await login(organizerEmail);
    const afterRevocation = (await request('/auth/me', { cookie: revokedCookie })).body.dados;
    assert.equal(afterRevocation.perfil, 'aluno');
    assert.equal(afterRevocation.ativacao_organizador_disponivel, false);
    assert.equal((await request('/organizador/eventos', { cookie: revokedCookie })).status, 403);
    assert.equal((await request('/auth/logout', { method: 'POST', cookie: organizerCookie })).status, 204);
    await assert.rejects(createAdmin(database, {
      nome: 'Outro admin', email: 'organizador@example.com', senha: password,
    }), /já está cadastrado/);

    const other = await request('/auth/cadastro', {
      method: 'POST', body: { nome: 'Outro aluno', email: 'outro@example.com', senha: 'a'.repeat(12) },
    });
    assert.equal(other.status, 201);
    const otherCookie = await login('outro@example.com', 'a'.repeat(12));
    assert.equal((await request('/auth/organizador/confirmar-email', {
      method: 'POST', cookie: otherCookie, body: { token: sent[1].token },
    })).status, 422);
    const session = otherCookie.split('=')[1];
    await database.query("UPDATE sessoes SET criado_em = clock_timestamp() - interval '2 days', expira_em = clock_timestamp() - interval '1 day' WHERE token_hash = $1",
      [tokenHash(session)]);
    assert.equal((await request('/auth/me', { cookie: otherCookie })).status, 401);
    for (let attempt = 0; attempt < 10; attempt++) {
      const denied = await request('/auth/login', {
        method: 'POST', body: { email: 'ausente@example.com', senha: password },
      });
      if (denied.status === 429) break;
      assert.equal(denied.status, 401);
    }
    assert.equal((await request('/auth/login', {
      method: 'POST', body: { email: 'ausente@example.com', senha: password },
    })).status, 429);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await database.close();
  }
});
