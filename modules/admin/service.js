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
      'SELECT email, autorizado_em, ativado_em FROM autorizacoes_organizador WHERE email = $1', [email],
    );
    const row = result.rows[0];
    return {
      created: inserted.rows.length > 0,
      data: { email: row.email, autorizado_em: row.autorizado_em, status: row.ativado_em ? 'ativada' : 'pendente' },
    };
  });
}

module.exports = { authorizeOrganizer };
