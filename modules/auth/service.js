const { randomUUID, randomBytes, createHash } = require('node:crypto');
const argon2 = require('argon2');
const { HttpError, normalizeEmail } = require('../../utils/http');
const { hashPassword } = require('./password');

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function publicUser(user) {
  return { id: user.id, nome: user.nome, email: user.email, perfil: user.perfil };
}

function createAuthService(database, sendVerification, config = { production: true }) {
  const temporaryCode = !config.production && (!config.smtpHost || !config.mailFrom) ? 'org123' : null;
  // Custo semelhante para contas existentes e inexistentes.
  const dummyHash = argon2.hash(randomBytes(24), { type: argon2.argon2id });

  async function register({ nome, email, senha }) {
    const name = nome.trim();
    if (!name || name.length > 120) {
      throw new HttpError(422, 'DADOS_INVALIDOS', 'Informe um nome de até 120 caracteres.');
    }
    const normalizedEmail = normalizeEmail(email);
    const passwordHash = await hashPassword(senha);
    try {
      const result = await database.query(`
        INSERT INTO usuarios (id, nome, email, senha_hash)
        VALUES ($1, $2, $3, $4) RETURNING id, nome, email, perfil
      `, [randomUUID(), name, normalizedEmail, passwordHash]);
      return publicUser(result.rows[0]);
    } catch (error) {
      if (error.code === '23505') {
        throw new HttpError(409, 'EMAIL_EM_USO', 'Este e-mail já está cadastrado.');
      }
      throw error;
    }
  }

  async function login({ email, senha }) {
    const result = await database.query('SELECT * FROM usuarios WHERE email = $1', [normalizeEmail(email)]);
    const user = result.rows[0];
    const valid = await argon2.verify(user ? user.senha_hash : await dummyHash, senha);
    if (!user || !valid) {
      throw new HttpError(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
    }
    const token = randomBytes(32).toString('hex');
    await database.query(`
      INSERT INTO sessoes (token_hash, usuario_id, expira_em)
      VALUES ($1, $2, clock_timestamp() + interval '8 hours')
    `, [tokenHash(token), user.id]);
    return { user: publicUser(user), token };
  }

  async function getSession(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const result = await database.query(`
      SELECT u.id, u.nome, u.email, u.perfil FROM sessoes s
      JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token_hash = $1 AND s.expira_em > clock_timestamp()
    `, [tokenHash(token)]);
    return result.rows[0] || null;
  }

  async function logout(token) {
    if (typeof token === 'string') {
      await database.query('DELETE FROM sessoes WHERE token_hash = $1', [tokenHash(token)]);
    }
  }

  async function me(user) {
    const result = await database.query(`
      SELECT email FROM autorizacoes_organizador WHERE email = $1 AND ativado_em IS NULL
    `, [user.email]);
    const available = user.perfil === 'aluno' && result.rows.length > 0;
    return {
      ...publicUser(user),
      ativacao_organizador_disponivel: available,
      codigo_organizador_temporario: available ? temporaryCode : null,
    };
  }

  async function requestVerification(user) {
    await database.transaction(async (client) => {
      const current = await client.query('SELECT * FROM usuarios WHERE id = $1 FOR UPDATE', [user.id]);
      const account = current.rows[0];
      const result = await client.query(`
        SELECT * FROM autorizacoes_organizador WHERE email = $1 FOR UPDATE
      `, [account.email]);
      if (account.perfil !== 'aluno' || !result.rows[0] || result.rows[0].ativado_em) {
        throw new HttpError(404, 'RECURSO_NAO_ENCONTRADO', 'Autorização pendente não encontrada.');
      }
      if (temporaryCode) return;
      const token = randomBytes(32).toString('hex');
      await client.query(`
        UPDATE autorizacoes_organizador SET token_hash = $2,
          token_expira_em = clock_timestamp() + interval '30 minutes'
        WHERE email = $1
      `, [account.email, tokenHash(token)]);
      // Se o envio falhar, a transação preserva a autorização e o token anterior.
      await sendVerification(account.email, token);
    });
  }

  async function confirmEmail(user, token) {
    const isTemporary = temporaryCode !== null && token === temporaryCode;
    if (!isTemporary && !/^[a-f0-9]{64}$/.test(token)) {
      throw new HttpError(422, 'TOKEN_VERIFICACAO_INVALIDO', 'Código de verificação inválido ou vencido.');
    }
    await database.transaction(async (client) => {
      const result = await client.query('SELECT * FROM usuarios WHERE id = $1 FOR UPDATE', [user.id]);
      const account = result.rows[0];
      const authorization = await client.query(`
        SELECT email FROM autorizacoes_organizador WHERE email = $1
          AND ativado_em IS NULL
          AND ($2::boolean OR (token_hash = $3 AND token_expira_em > clock_timestamp()))
        FOR UPDATE
      `, [account.email, isTemporary, tokenHash(token)]);
      if (account.perfil !== 'aluno' || !authorization.rows[0]) {
        throw new HttpError(422, 'TOKEN_VERIFICACAO_INVALIDO', 'Código de verificação inválido ou vencido.');
      }
      await client.query("UPDATE usuarios SET perfil = 'organizador' WHERE id = $1", [account.id]);
      await client.query(`
        UPDATE autorizacoes_organizador SET ativado_por_id = $2, ativado_em = clock_timestamp(),
          token_hash = NULL, token_expira_em = NULL WHERE email = $1
      `, [account.email, account.id]);
      await client.query('DELETE FROM sessoes WHERE usuario_id = $1', [account.id]);
    });
  }

  return { register, login, getSession, logout, me, requestVerification, confirmEmail };
}

module.exports = { createAuthService, tokenHash };
