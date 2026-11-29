const { HttpError } = require('../../utils/http');

async function authorizeOrganizer(database, email, adminId) {
  return database.transaction(async (client) => {
    const user = await client.query('SELECT perfil FROM usuarios WHERE email = $1 FOR UPDATE', [email]);
    if (user.rows[0]?.perfil === 'admin') {
      throw new HttpError(409, 'ESTADO_INVALIDO', 'O e-mail pertence a uma conta administrativa.');
    }
    const inserted = await client.query(`
      INSERT INTO autorizacoes_organizador (email, autorizado_por_id)
      VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING email
    `, [email, adminId]);
    const result = await client.query(
      'SELECT email, autorizado_em, ativado_em FROM autorizacoes_organizador WHERE email = $1 AND autorizado_por_id = $2', [email, adminId],
    );
    const row = result.rows[0];
    if (!row) throw new HttpError(409, 'ESTADO_INVALIDO', 'Este e-mail já foi autorizado por outro administrador.');
    return {
      created: inserted.rows.length > 0,
      data: { email: row.email, autorizado_em: row.autorizado_em, status: row.ativado_em ? 'ativada' : 'pendente' },
    };
  });
}

async function listAuthorizations(database, adminId, { page, limit }) {
  const { rows } = await database.query(`
    WITH minhas AS (
      SELECT email, autorizado_em, CASE WHEN ativado_em IS NULL THEN 'pendente' ELSE 'ativada' END AS status
      FROM autorizacoes_organizador WHERE autorizado_por_id = $1
    ), pagina AS (
      SELECT * FROM minhas ORDER BY autorizado_em DESC, email LIMIT $2 OFFSET $3
    )
    SELECT (SELECT count(*)::int FROM minhas) AS total,
      COALESCE(json_agg(pagina ORDER BY autorizado_em DESC, email), '[]'::json) AS dados FROM pagina
  `, [adminId, limit, (page - 1) * limit]);
  return { dados: rows[0].dados, paginacao: { pagina: page, limite: limit, total: rows[0].total } };
}

async function revokeAuthorization(database, email, adminId) {
  await database.transaction(async (client) => {
    // A ativação também bloqueia primeiro a conta e depois a autorização.
    await client.query('SELECT id FROM usuarios WHERE email = $1 FOR UPDATE', [email]);
    const result = await client.query(`
      DELETE FROM autorizacoes_organizador WHERE email = $1 AND autorizado_por_id = $2
      RETURNING ativado_por_id
    `, [email, adminId]);
    if (!result.rows.length) {
      throw new HttpError(404, 'RECURSO_NAO_ENCONTRADO', 'Autorização não encontrada.');
    }
    const organizerId = result.rows[0].ativado_por_id;
    if (organizerId) {
      await client.query("UPDATE usuarios SET perfil = 'aluno' WHERE id = $1 AND perfil = 'organizador'", [organizerId]);
      await client.query('DELETE FROM sessoes WHERE usuario_id = $1', [organizerId]);
    }
  });
}

module.exports = { authorizeOrganizer, listAuthorizations, revokeAuthorization };
