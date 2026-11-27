const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { prepareDatabase } = require('../test-support/database');
const { createAuthService } = require('../microservices/auth/service');
const { authorizeOrganizer } = require('../microservices/admin/service');

test('código org123 exige autorização e fica desativado com SMTP ou em produção', async () => {
  const database = await prepareDatabase();
  const sent = [];
  const mailer = async (email, token) => sent.push({ email, token });
  const config = { production: false };
  const temporary = createAuthService(database, mailer, config);
  const password = 'senha-teste';
  const admin = randomUUID();
  try {
    await database.query(
      "INSERT INTO usuarios (id, nome, email, senha_hash, perfil) VALUES ($1, 'Admin', 'admin@example.test', 'hash-teste', 'admin')",
      [admin],
    );
    const allowed = await temporary.register({ nome: 'Autorizado', email: 'autorizado@example.test', senha: password });
    const denied = await temporary.register({ nome: 'Sem autorização', email: 'aluno@example.test', senha: password });
    const session = await temporary.login({ email: allowed.email, senha: password });
    assert.equal((await temporary.me(denied)).codigo_organizador_temporario, null);
    await assert.rejects(temporary.confirmEmail(denied, 'org123'), { status: 422 });
    await assert.rejects(temporary.requestVerification(denied), { status: 404 });
    await authorizeOrganizer(database, allowed.email, admin);
    assert.equal((await temporary.me(allowed)).codigo_organizador_temporario, 'org123');
    await assert.rejects(temporary.confirmEmail(allowed, 'incorreto'), { status: 422 });

    const emailMode = createAuthService(database, mailer, {
      production: false, smtpHost: 'smtp.example.test', mailFrom: 'noreply@example.test',
    });
    assert.equal((await emailMode.me(allowed)).codigo_organizador_temporario, null);
    await assert.rejects(emailMode.confirmEmail(allowed, 'org123'), { status: 422 });
    const production = createAuthService(database, mailer, { production: true });
    assert.equal((await production.me(allowed)).codigo_organizador_temporario, null);
    await assert.rejects(production.confirmEmail(allowed, 'org123'), { status: 422 });

    // A tela pode confirmar diretamente sem solicitar envio de e-mail.
    await temporary.confirmEmail(allowed, 'org123');
    assert.equal(sent.length, 0);
    assert.equal(await temporary.getSession(session.token), null);
    const login = await temporary.login({ email: allowed.email, senha: password });
    assert.equal(login.user.perfil, 'organizador');
    await assert.rejects(temporary.confirmEmail(allowed, 'org123'), { status: 422 });
    const authorization = await database.query(
      'SELECT ativado_por_id, token_hash FROM autorizacoes_organizador WHERE email = $1', [allowed.email],
    );
    assert.equal(authorization.rows[0].ativado_por_id, allowed.id);
    assert.equal(authorization.rows[0].token_hash, null);

    // Clientes que ainda chamam solicitar-verificacao também funcionam no modo temporário.
    await authorizeOrganizer(database, denied.email, admin);
    await temporary.requestVerification(denied);
    assert.equal(sent.length, 0);
    await temporary.confirmEmail(denied, 'org123');
  } finally {
    await database.close();
  }
});
