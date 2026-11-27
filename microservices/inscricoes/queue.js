const { randomUUID } = require('node:crypto');

async function promoteQueue(client, activityId, actorId) {
  const result = await client.query(`
    SELECT a.* FROM atividades a JOIN eventos e ON e.id = a.evento_id
    WHERE a.id = $1 AND a.estado = 'publicado' AND a.excluido_em IS NULL
      AND e.estado = 'publicado' AND e.excluido_em IS NULL AND a.inicio_em > clock_timestamp()
  `, [activityId]);
  const activity = result.rows[0];
  if (!activity) return;
  const occupied = await client.query(
    "SELECT count(*)::int AS total FROM inscricoes WHERE atividade_id = $1 AND estado = 'confirmada'",
    [activityId],
  );
  let available = activity.capacidade === null ? Infinity : activity.capacidade - occupied.rows[0].total;
  const waiting = await client.query(
    "SELECT id, aluno_id FROM inscricoes WHERE atividade_id = $1 AND estado = 'em_espera' ORDER BY ordem_fila",
    [activityId],
  );
  for (const registration of waiting.rows) {
    if (available <= 0) break;
    const conflict = await client.query(`
      SELECT i.id FROM inscricoes i JOIN atividades a ON a.id = i.atividade_id
      WHERE i.aluno_id = $1 AND i.estado = 'confirmada'
        AND a.inicio_em < $3 AND $2 < a.fim_em LIMIT 1
    `, [registration.aluno_id, activity.inicio_em, activity.fim_em]);
    if (conflict.rows.length) {
      await client.query(`
        UPDATE inscricoes SET estado = 'encerrada', encerrado_em = clock_timestamp(),
          motivo_encerramento = 'CONFLITO_DE_HORARIO' WHERE id = $1
      `, [registration.id]);
    } else {
      const promoted = await client.query(`
        UPDATE inscricoes SET estado = 'confirmada', confirmado_em = clock_timestamp()
        WHERE id = $1 AND $2 > clock_timestamp() RETURNING id
      `, [registration.id, activity.inicio_em]);
      if (!promoted.rows.length) break;
      await client.query(`
        INSERT INTO notificacoes (id, inscricao_id, tipo) VALUES ($1, $2, 'VAGA_CONFIRMADA')
        ON CONFLICT (inscricao_id, tipo) DO NOTHING
      `, [randomUUID(), registration.id]);
      available--;
    }
    await client.query(`
      INSERT INTO historico_alteracoes (id, entidade, entidade_id, acao, autor_id)
      VALUES ($1, 'inscricao', $2, $3, $4)
    `, [randomUUID(), registration.id, conflict.rows.length ? 'encerrada_por_conflito' : 'confirmada_pela_fila', actorId]);
  }
}

module.exports = { promoteQueue };
