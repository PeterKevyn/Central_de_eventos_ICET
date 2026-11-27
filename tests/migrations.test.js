const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { migrate } = require('../config/migrate');

test('migrações, imagens binárias e integridade das inscrições', async () => {
  const db = new PGlite();
  let simulateFailure = true;
  // PGlite tem uma conexão. O bloqueio entre processos é verificado em PostgreSQL nativo.
  const pool = {
    async connect() {
      return {
        query(sql, values) {
          if (sql.startsWith('SELECT pg_advisory_xact_lock')) return Promise.resolve();
          if (simulateFailure && sql.includes('CREATE INDEX sessoes_expira_em_idx')) {
            return Promise.reject(new Error('Falha simulada na última migração'));
          }
          if (values) return db.query(sql, values);
          return db.exec(sql).then((results) => results[results.length - 1]);
        },
        release() {},
      };
    },
  };

  try {
    await assert.rejects(migrate(pool), /Falha simulada/);
    const tablesAfterFailure = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    assert.equal(tablesAfterFailure.rows.length, 0);
    simulateFailure = false;
    await migrate(pool);
    await migrate(pool);
    const applied = await db.query('SELECT count(*)::int AS total FROM schema_migrations');
    assert.equal(applied.rows[0].total, 5);

    const admin = randomUUID();
    const organizer = randomUUID();
    const student = randomUUID();
    for (const [id, perfil] of [[admin, 'admin'], [organizer, 'organizador'], [student, 'aluno']]) {
      await db.query(
        'INSERT INTO usuarios (id, nome, email, senha_hash, perfil) VALUES ($1, $2, $3, $4, $5)',
        [id, perfil, id + '@example.com', 'hash-de-teste', perfil],
      );
    }
    const event = randomUUID();
    await db.query(`
      INSERT INTO eventos (id, organizador_id, titulo, descricao, inicio_em, fim_em,
        logo_dados, logo_tipo_mime)
      VALUES ($1, $2, 'Evento', 'Descrição', '2027-03-18 08:00Z', '2027-03-18 18:00Z',
        decode('89504e47', 'hex'), 'image/png')
    `, [event, organizer]);
    const image = await db.query('SELECT encode(logo_dados, \'hex\') AS dados FROM eventos WHERE id = $1', [event]);
    assert.equal(image.rows[0].dados, '89504e47');

    const activity = randomUUID();
    await db.query(`
      INSERT INTO atividades (id, evento_id, titulo, descricao, tipo, local, ministrante,
        inicio_em, fim_em, capacidade, inscricoes_abrem_em, inscricoes_encerram_em)
      VALUES ($1, $2, 'Palestra', 'Descrição', 'Palestra', 'Sala 1', 'Pessoa',
        '2027-03-18 10:00Z', '2027-03-18 11:00Z', NULL,
        '2027-03-01 08:00Z', '2027-03-18 10:00Z')
    `, [activity, event]);

    const first = randomUUID();
    await db.query(`
      INSERT INTO inscricoes (id, aluno_id, atividade_id, estado, ordem_fila)
      VALUES ($1, $2, $3, 'em_espera', nextval('inscricoes_ordem_fila_seq'))
    `, [first, student, activity]);
    await assert.rejects(db.query(`
      INSERT INTO inscricoes (id, aluno_id, atividade_id, estado, confirmado_em)
      VALUES ($1, $2, $3, 'confirmada', CURRENT_TIMESTAMP)
    `, [randomUUID(), student, activity]), { code: '23505' });
    await db.query(`
      UPDATE inscricoes SET estado = 'cancelada', cancelado_em = CURRENT_TIMESTAMP,
        cancelado_por_id = $2 WHERE id = $1
    `, [first, student]);
    const confirmed = randomUUID();
    await db.query(`
      INSERT INTO inscricoes (id, aluno_id, atividade_id, estado, confirmado_em)
      VALUES ($1, $2, $3, 'confirmada', CURRENT_TIMESTAMP)
    `, [confirmed, student, activity]);

    await db.query("INSERT INTO notificacoes (id, inscricao_id, tipo) VALUES ($1, $2, 'VAGA_CONFIRMADA')",
      [randomUUID(), confirmed]);
    await assert.rejects(db.query(
      "INSERT INTO notificacoes (id, inscricao_id, tipo) VALUES ($1, $2, 'VAGA_CONFIRMADA')",
      [randomUUID(), confirmed]), { code: '23505' });
    await assert.rejects(db.query('DELETE FROM atividades WHERE id = $1', [activity]), { code: '23001' });
    await assert.rejects(db.query('UPDATE atividades SET capacidade = 0 WHERE id = $1', [activity]), { code: '23514' });
    await assert.rejects(db.query(`
      UPDATE atividades SET inscricoes_encerram_em = inicio_em + interval '1 minute' WHERE id = $1
    `, [activity]), { code: '23514' });
    await assert.rejects(db.query('UPDATE eventos SET logo_tipo_mime = NULL WHERE id = $1', [event]), { code: '23514' });
    await assert.rejects(db.query(`
      INSERT INTO historico_alteracoes (id, entidade, entidade_id, acao, autor_id)
      VALUES ($1, 'inscricao', $2, 'editado', NULL)
    `, [randomUUID(), confirmed]), { code: '23514' });

    await db.query("UPDATE schema_migrations SET checksum = 'alterado' WHERE nome = '001_usuarios.sql'");
    await assert.rejects(migrate(pool), /Migração já aplicada foi alterada/);
    const count = await db.query('SELECT count(*)::int AS total FROM inscricoes');
    assert.equal(count.rows[0].total, 2);
  } finally {
    await db.close();
  }
});
