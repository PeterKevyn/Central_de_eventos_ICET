const { randomUUID } = require('node:crypto');
const { HttpError } = require('../../utils/http');
const { validatePeriod } = require('./validation');
const { promoteQueue } = require('../inscricoes/queue');

const eventColumns = `e.id, e.organizador_id, e.titulo, e.descricao, e.inicio_em, e.fim_em,
  e.estado, e.excluido_em, (e.logo_dados IS NOT NULL) AS possui_logo`;
const activityColumns = `a.id, a.evento_id, a.titulo, a.descricao, a.tipo, a.local, a.ministrante,
  a.inicio_em, a.fim_em, a.inscricoes_abrem_em, a.inscricoes_encerram_em,
  a.capacidade, a.estado, a.excluido_em, (a.imagem_dados IS NOT NULL) AS possui_imagem,
  CASE WHEN a.capacidade IS NULL THEN NULL ELSE a.capacidade -
    (SELECT count(*)::int FROM inscricoes i WHERE i.atividade_id = a.id AND i.estado = 'confirmada')
  END AS vagas_disponiveis`;

function missing() {
  return new HttpError(404, 'RECURSO_NAO_ENCONTRADO', 'Recurso não encontrado.');
}

function stateError(message = 'O recurso está cancelado ou excluído.') {
  return new HttpError(409, 'ESTADO_INVALIDO', message);
}

function responseData(row, owner, historical = false) {
  const { estado, excluido_em, organizador_id, ...data } = row;
  return owner ? { ...data, estado, ...(historical ? { excluido_em } : {}) } : data;
}

async function insertRow(client, table, values) {
  // Colunas são construídas pelos validadores e serviços, com nomes fixos.
  const columns = Object.keys(values);
  const placeholders = columns.map((key, index) => '$' + (index + 1));
  await client.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`,
    Object.values(values));
}

async function updateRow(client, table, id, values) {
  const columns = Object.keys(values);
  const assignments = columns.map((key, index) => key + ' = $' + (index + 2));
  await client.query(
    `UPDATE ${table} SET ${assignments.join(', ')}, atualizado_em = clock_timestamp() WHERE id = $1`,
    [id, ...Object.values(values)],
  );
}

function imageFields(image, remove, activity) {
  if (!image && !remove) return {};
  return activity
    ? { imagem_dados: image?.data || null, imagem_tipo_mime: image?.mime || null }
    : { logo_dados: image?.data || null, logo_tipo_mime: image?.mime || null };
}

function createEventService(database) {
  async function event(client, id, userId, includeDeleted = false) {
    const result = await client.query(`SELECT ${eventColumns} FROM eventos e WHERE e.id = $1`, [id]);
    const row = result.rows[0];
    if (!row || (userId && row.organizador_id !== userId)
        || (!includeDeleted && row.excluido_em)
        || (!userId && row.estado !== 'publicado')) throw missing();
    return row;
  }

  async function activity(client, eventId, activityId, userId, includeDeleted = false) {
    await event(client, eventId, userId, includeDeleted);
    const result = await client.query(
      `SELECT ${activityColumns} FROM atividades a WHERE a.id = $1 AND a.evento_id = $2`, [activityId, eventId],
    );
    const row = result.rows[0];
    if (!row || (!includeDeleted && row.excluido_em) || (!userId && row.estado !== 'publicado')) throw missing();
    return row;
  }

  async function change(userId, callback) {
    return database.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(8142, 2)');
      const result = await client.query('SELECT perfil FROM usuarios WHERE id = $1', [userId]);
      if (result.rows[0]?.perfil !== 'organizador') {
        throw new HttpError(403, 'ACESSO_NEGADO', 'Perfil sem permissão.');
      }
      return callback(client);
    });
  }

  async function history(client, entity, id, action, userId, details = {}) {
    await client.query(`
      INSERT INTO historico_alteracoes (id, entidade, entidade_id, acao, autor_id, detalhes)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [randomUUID(), entity, id, action, userId, JSON.stringify(details)]);
  }

  async function list(eventId, userId, { page, limit, state }, historical = false) {
    if (historical && !userId) throw missing();
    if (eventId) await event(database, eventId, userId, historical);
    const values = [];
    const conditions = historical ? [] : [eventId ? 'a.excluido_em IS NULL' : 'e.excluido_em IS NULL'];
    const add = (condition, value) => {
      values.push(value);
      conditions.push(condition.replace('?', '$' + values.length));
    };
    if (eventId) add('a.evento_id = ?', eventId);
    if (userId) add('e.organizador_id = ?', userId);
    else conditions.push("e.estado = 'publicado'");
    if (!userId && eventId) conditions.push("a.estado = 'publicado'");
    if (state) add((eventId ? 'a' : 'e') + '.estado = ?', state);
    const from = eventId ? 'atividades a JOIN eventos e ON e.id = a.evento_id' : 'eventos e';
    const where = conditions.join(' AND ');
    // Total e página compartilham o mesmo snapshot de uma única consulta.
    const result = await database.query(`
      WITH filtrados AS (SELECT ${eventId ? activityColumns : eventColumns} FROM ${from} WHERE ${where}),
      pagina AS (SELECT * FROM filtrados ORDER BY inicio_em, id LIMIT $${values.length + 1} OFFSET $${values.length + 2})
      SELECT (SELECT count(*)::int FROM filtrados) AS total,
        COALESCE((SELECT json_agg(p ORDER BY p.inicio_em, p.id) FROM pagina p), '[]'::json) AS dados
    `, [...values, limit, (page - 1) * limit]);
    return {
      dados: result.rows[0].dados.map((row) => responseData(row, Boolean(userId), historical)),
      paginacao: { pagina: page, limite: limit, total: result.rows[0].total },
    };
  }

  async function create(userId, fields, image, eventId) {
    return change(userId, async (client) => {
      const parent = eventId ? await event(client, eventId, userId) : null;
      if (parent?.estado === 'cancelado') throw stateError();
      validatePeriod(fields, parent);
      const id = randomUUID();
      await insertRow(client, eventId ? 'atividades' : 'eventos', {
        id,
        ...(eventId ? { evento_id: eventId } : { organizador_id: userId }),
        ...fields,
        ...imageFields(image, false, Boolean(eventId)),
      });
      await history(client, eventId ? 'atividade' : 'evento', id, 'criado', userId);
      const row = eventId ? await activity(client, eventId, id, userId) : await event(client, id, userId);
      return responseData(row, true);
    });
  }

  async function edit(userId, eventId, activityId, fields, image, remove) {
    return change(userId, async (client) => {
      const parent = await event(client, eventId, userId);
      const row = activityId ? await activity(client, eventId, activityId, userId) : parent;
      if (row.estado === 'cancelado' || parent.estado === 'cancelado') throw stateError();
      const updated = { ...row, ...fields };
      validatePeriod(updated, activityId ? parent : null);
      if (activityId) {
        const occupied = await client.query(
          "SELECT count(*)::int AS total FROM inscricoes WHERE atividade_id = $1 AND estado = 'confirmada'", [activityId],
        );
        if (updated.capacidade !== null && updated.capacidade < occupied.rows[0].total) {
          throw new HttpError(409, 'CAPACIDADE_INFERIOR_A_OCUPACAO', 'A capacidade é inferior às inscrições confirmadas.');
        }
        if (occupied.rows[0].total > 0
            && (updated.inicio_em.getTime() !== row.inicio_em.getTime()
              || updated.fim_em.getTime() !== row.fim_em.getTime())) {
          throw stateError('A atividade possui inscrições confirmadas e não pode mudar de horário.');
        }
      } else {
        const outside = await client.query(`
          SELECT id FROM atividades WHERE evento_id = $1 AND excluido_em IS NULL
            AND (inicio_em < $2 OR fim_em > $3) LIMIT 1
        `, [eventId, updated.inicio_em, updated.fim_em]);
        if (outside.rows.length) {
          throw new HttpError(422, 'DADOS_INVALIDOS', 'O período deve comportar as atividades do evento.');
        }
      }
      const values = { ...fields, ...imageFields(image, remove, Boolean(activityId)) };
      await updateRow(client, activityId ? 'atividades' : 'eventos', activityId || eventId, values);
      if (activityId && Object.hasOwn(fields, 'capacidade')) {
        await promoteQueue(client, activityId, userId);
      }
      await history(client, activityId ? 'atividade' : 'evento', activityId || eventId, 'editado', userId);
      return responseData(activityId
        ? await activity(client, eventId, activityId, userId) : await event(client, eventId, userId), true);
    });
  }

  async function publish(userId, eventId, activityId) {
    return change(userId, async (client) => {
      const parent = await event(client, eventId, userId);
      const row = activityId ? await activity(client, eventId, activityId, userId) : parent;
      if (row.estado === 'cancelado' || parent.estado === 'cancelado') throw stateError();
      if (row.estado === 'publicado') return responseData(row, true);
      validatePeriod(row, activityId ? parent : null);
      if (!activityId) {
        const active = await client.query(`
          SELECT id FROM atividades WHERE evento_id = $1 AND estado = 'publicado' AND excluido_em IS NULL LIMIT 1
        `, [eventId]);
        if (!active.rows.length) throw stateError('Publique pelo menos uma atividade antes de publicar o evento.');
      }
      await updateRow(client, activityId ? 'atividades' : 'eventos', activityId || eventId, { estado: 'publicado' });
      await history(client, activityId ? 'atividade' : 'evento', activityId || eventId, 'publicado', userId);
      return responseData(activityId
        ? await activity(client, eventId, activityId, userId) : await event(client, eventId, userId), true);
    });
  }

  async function cancel(userId, eventId, activityId, deleting, reason) {
    return change(userId, async (client) => {
      const parent = await event(client, eventId, userId, deleting);
      const row = activityId ? await activity(client, eventId, activityId, userId, deleting) : parent;
      if (row.excluido_em || (!deleting && row.estado === 'cancelado')) return responseData(row, true);
      const activities = activityId ? [activityId] : (await client.query(
        'SELECT id FROM atividades WHERE evento_id = $1 AND excluido_em IS NULL ORDER BY id', [eventId],
      )).rows.map((item) => item.id);
      for (const id of activities) {
        const registrations = await client.query(`
          UPDATE inscricoes SET estado = 'cancelada', cancelado_em = clock_timestamp(),
            cancelado_por_id = $2, motivo_cancelamento = $3
          WHERE atividade_id = $1 AND estado IN ('confirmada', 'em_espera') RETURNING id
        `, [id, userId, reason || 'Atividade ou evento cancelado pelo organizador.']);
        for (const registration of registrations.rows) {
          await history(client, 'inscricao', registration.id, 'cancelada_pelo_organizador', userId);
        }
        await updateRow(client, 'atividades', id, {
          estado: 'cancelado', ...(deleting ? { excluido_em: new Date() } : {}),
        });
        if (!activityId) await history(client, 'atividade', id, deleting ? 'excluido' : 'cancelado', userId);
      }
      if (!activityId) {
        await updateRow(client, 'eventos', eventId, {
          estado: 'cancelado', ...(deleting ? { excluido_em: new Date() } : {}),
        });
      }
      await history(client, activityId ? 'atividade' : 'evento', activityId || eventId,
        deleting ? 'excluido' : 'cancelado', userId, { motivo: reason || null });
      return responseData(activityId
        ? await activity(client, eventId, activityId, userId, true) : await event(client, eventId, userId, true), true);
    });
  }

  async function get(eventId, activityId, userId, historical = false) {
    if (historical && !userId) throw missing();
    return responseData(activityId
      ? await activity(database, eventId, activityId, userId, historical)
      : await event(database, eventId, userId, historical), Boolean(userId), historical);
  }

  async function image(eventId, activityId, userId) {
    if (activityId) await activity(database, eventId, activityId, userId);
    else await event(database, eventId, userId);
    const result = activityId
      ? await database.query('SELECT imagem_dados AS dados, imagem_tipo_mime AS mime FROM atividades WHERE id = $1', [activityId])
      : await database.query('SELECT logo_dados AS dados, logo_tipo_mime AS mime FROM eventos WHERE id = $1', [eventId]);
    if (!result.rows[0]?.dados) throw missing();
    return result.rows[0];
  }

  return { list, create, edit, publish, cancel, get, image };
}

module.exports = { createEventService };
