const { randomUUID } = require('node:crypto');
const { HttpError } = require('../../utils/http');
const { promoteQueue } = require('./queue');

const registrationColumns = `i.id, i.estado, i.criado_em, i.confirmado_em, i.cancelado_em,
  i.motivo_cancelamento, i.encerrado_em, i.motivo_encerramento,
  json_build_object('id', e.id, 'titulo', e.titulo) AS evento,
  json_build_object('id', a.id, 'titulo', a.titulo, 'inicio_em', a.inicio_em,
    'fim_em', a.fim_em, 'local', a.local) AS atividade`;
const registrationJoins = 'inscricoes i JOIN atividades a ON a.id = i.atividade_id JOIN eventos e ON e.id = a.evento_id';

function missing() {
  return new HttpError(404, 'RECURSO_NAO_ENCONTRADO', 'Recurso não encontrado.');
}

async function pageQuery(database, sql, values, order, { page, limit }) {
  const result = await database.query(`
    WITH filtrados AS (${sql}),
    pagina AS (SELECT * FROM filtrados p ORDER BY ${order}
      LIMIT $${values.length + 1} OFFSET $${values.length + 2})
    SELECT (SELECT count(*)::int FROM filtrados) AS total,
      COALESCE((SELECT json_agg(p ORDER BY ${order}) FROM pagina p), '[]'::json) AS dados
  `, [...values, limit, (page - 1) * limit]);
  return {
    dados: result.rows[0].dados,
    paginacao: { pagina: page, limite: limit, total: result.rows[0].total },
  };
}

async function history(client, id, action, actorId, details = {}) {
  await client.query(`
    INSERT INTO historico_alteracoes (id, entidade, entidade_id, acao, autor_id, detalhes)
    VALUES ($1, 'inscricao', $2, $3, $4, $5)
  `, [randomUUID(), id, action, actorId, JSON.stringify(details)]);
}

async function expireWaiting(database) {
  return database.transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(8142, 2)');
    const expired = await client.query(`
      UPDATE inscricoes i SET estado = 'encerrada', encerrado_em = clock_timestamp(),
        motivo_encerramento = 'ATIVIDADE_INICIADA'
      FROM atividades a WHERE a.id = i.atividade_id
        AND i.estado = 'em_espera' AND a.inicio_em <= clock_timestamp()
      RETURNING i.id
    `);
    for (const row of expired.rows) {
      await history(client, row.id, 'encerrada_por_inicio', null, { origem: 'sistema' });
    }
    return expired.rows.length;
  });
}

function createRegistrationService(database) {
  async function change(userId, callback) {
    return database.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(8142, 2)');
      const user = await client.query('SELECT perfil FROM usuarios WHERE id = $1 FOR SHARE', [userId]);
      if (user.rows[0]?.perfil !== 'aluno') {
        throw new HttpError(403, 'ACESSO_NEGADO', 'Perfil sem permissão.');
      }
      return callback(client);
    });
  }

  async function getOwn(client, userId, id) {
    const result = await client.query(
      `SELECT ${registrationColumns} FROM ${registrationJoins} WHERE i.id = $1 AND i.aluno_id = $2`,
      [id, userId],
    );
    if (!result.rows[0]) throw missing();
    return result.rows[0];
  }

  async function register(userId, eventId, activityId) {
    return change(userId, async (client) => {
      const result = await client.query(`
        SELECT a.id, a.inicio_em, a.fim_em, a.capacidade,
          (a.inscricoes_abrem_em <= clock_timestamp()
            AND clock_timestamp() < a.inscricoes_encerram_em
            AND clock_timestamp() < a.inicio_em) AS prazo_valido
        FROM atividades a JOIN eventos e ON e.id = a.evento_id
        WHERE a.id = $1 AND e.id = $2 AND a.estado = 'publicado' AND e.estado = 'publicado'
          AND a.excluido_em IS NULL AND e.excluido_em IS NULL
      `, [activityId, eventId]);
      const activity = result.rows[0];
      if (!activity) throw missing();
      if (!activity.prazo_valido) {
        throw new HttpError(409, 'PRAZO_INSCRICAO', 'As inscrições estão fora do período permitido.');
      }
      const duplicate = await client.query(`
        SELECT id FROM inscricoes WHERE aluno_id = $1 AND atividade_id = $2
          AND estado IN ('confirmada', 'em_espera') LIMIT 1
      `, [userId, activityId]);
      if (duplicate.rows.length) {
        throw new HttpError(409, 'INSCRICAO_DUPLICADA', 'Você já possui uma inscrição ativa nesta atividade.');
      }
      await promoteQueue(client, activityId, userId);
      const conflict = await client.query(`
        SELECT i.id FROM inscricoes i JOIN atividades a ON a.id = i.atividade_id
        WHERE i.aluno_id = $1 AND i.estado = 'confirmada'
          AND a.inicio_em < $3 AND $2 < a.fim_em LIMIT 1
      `, [userId, activity.inicio_em, activity.fim_em]);
      if (conflict.rows.length) {
        throw new HttpError(409, 'CONFLITO_DE_HORARIO', 'Você já tem uma inscrição confirmada neste horário.');
      }
      const occupied = await client.query(
        "SELECT count(*)::int AS total FROM inscricoes WHERE atividade_id = $1 AND estado = 'confirmada'",
        [activityId],
      );
      const state = activity.capacidade === null || occupied.rows[0].total < activity.capacidade
        ? 'confirmada' : 'em_espera';
      const id = randomUUID();
      const inserted = await client.query(`
        INSERT INTO inscricoes (id, aluno_id, atividade_id, estado, confirmado_em, ordem_fila)
        SELECT $1::uuid, $2::uuid, a.id, $4::text,
          CASE WHEN $4::text = 'confirmada' THEN clock_timestamp() ELSE NULL END,
          CASE WHEN $4::text = 'em_espera' THEN nextval('inscricoes_ordem_fila_seq') ELSE NULL END
        FROM atividades a WHERE a.id = $3 AND a.inscricoes_abrem_em <= clock_timestamp()
          AND clock_timestamp() < a.inscricoes_encerram_em AND clock_timestamp() < a.inicio_em
        RETURNING id
      `, [id, userId, activityId, state]);
      if (!inserted.rows.length) {
        throw new HttpError(409, 'PRAZO_INSCRICAO', 'O prazo de inscrição terminou.');
      }
      await history(client, id, state === 'confirmada' ? 'confirmada' : 'entrada_na_fila', userId);
      return getOwn(client, userId, id);
    });
  }

  async function cancel(userId, id, reason) {
    return change(userId, async (client) => {
      const row = await getOwn(client, userId, id);
      if (row.estado === 'cancelada') return row;
      if (!['confirmada', 'em_espera'].includes(row.estado)) {
        throw new HttpError(409, 'ESTADO_INVALIDO', 'A solicitação já foi encerrada.');
      }
      const canceled = await client.query(`
        UPDATE inscricoes i SET estado = 'cancelada', cancelado_em = clock_timestamp(),
          cancelado_por_id = $2, motivo_cancelamento = $3
        FROM atividades a WHERE i.id = $1 AND i.atividade_id = a.id
          AND a.inicio_em > clock_timestamp() RETURNING i.id
      `, [id, userId, reason || null]);
      if (!canceled.rows.length) {
        throw new HttpError(409, 'PRAZO_CANCELAMENTO', 'O cancelamento só é permitido antes do início da atividade.');
      }
      await history(client, id, 'cancelada_pelo_aluno', userId);
      if (row.estado === 'confirmada') await promoteQueue(client, row.atividade.id, userId);
      return getOwn(client, userId, id);
    });
  }

  async function listOwn(userId, options) {
    const values = [userId];
    let where = 'i.aluno_id = $1';
    if (options.state) {
      values.push(options.state);
      where += ' AND i.estado = $2';
    }
    return pageQuery(database,
      `SELECT ${registrationColumns} FROM ${registrationJoins} WHERE ${where}`,
      values, 'p.criado_em DESC, p.id DESC', options);
  }

  async function ownerEvent(userId, eventId, activityId) {
    const result = await database.query('SELECT id FROM eventos WHERE id = $1 AND organizador_id = $2', [eventId, userId]);
    if (!result.rows.length) throw missing();
    if (activityId) {
      const activity = await database.query('SELECT id FROM atividades WHERE id = $1 AND evento_id = $2', [activityId, eventId]);
      if (!activity.rows.length) throw missing();
    }
  }

  async function listActivity(userId, eventId, activityId, options) {
    await ownerEvent(userId, eventId, activityId);
    const state = options.state || 'confirmada';
    const values = [activityId];
    let where = 'i.atividade_id = $1';
    if (state !== 'todas') {
      values.push(state);
      where += ' AND i.estado = $2';
    }
    return pageQuery(database, `
      SELECT i.id, i.estado, i.criado_em, i.confirmado_em, i.cancelado_em,
        i.encerrado_em, i.motivo_encerramento, i.ordem_fila,
        json_build_object('id', u.id, 'nome', u.nome) AS aluno
      FROM inscricoes i JOIN usuarios u ON u.id = i.aluno_id WHERE ${where}
    `, values, state === 'em_espera' ? 'p.ordem_fila, p.id' : 'p.criado_em DESC, p.id DESC', options);
  }

  async function summary(userId, eventId) {
    await ownerEvent(userId, eventId);
    const result = await database.query(`
      SELECT count(DISTINCT i.aluno_id)::int AS participantes_distintos FROM inscricoes i
      JOIN atividades a ON a.id = i.atividade_id JOIN eventos e ON e.id = a.evento_id
      WHERE e.id = $1 AND i.estado = 'confirmada'
        AND a.estado = 'publicado' AND a.excluido_em IS NULL
        AND e.estado = 'publicado' AND e.excluido_em IS NULL
    `, [eventId]);
    return { evento_id: eventId, participantes_distintos: result.rows[0].participantes_distintos };
  }

  async function notifications(userId, options) {
    return pageQuery(database, `
      SELECT n.id, n.tipo, n.inscricao_id, n.criado_em, n.lido_em FROM notificacoes n
      JOIN inscricoes i ON i.id = n.inscricao_id WHERE i.aluno_id = $1
    `, [userId], 'p.criado_em DESC, p.id DESC', options);
  }

  async function readNotification(userId, id) {
    const result = await database.query(`
      UPDATE notificacoes n SET lido_em = COALESCE(n.lido_em, clock_timestamp())
      FROM inscricoes i WHERE n.id = $1 AND i.id = n.inscricao_id AND i.aluno_id = $2
      RETURNING n.id, n.tipo, n.inscricao_id, n.criado_em, n.lido_em
    `, [id, userId]);
    if (!result.rows[0]) throw missing();
    return result.rows[0];
  }

  return {
    register, cancel, listOwn, getOwn: (userId, id) => getOwn(database, userId, id),
    listActivity, summary, notifications, readNotification,
  };
}

module.exports = { createRegistrationService, expireWaiting };
