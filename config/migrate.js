const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

async function migrate(pool) {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    // Todas as migrações pendentes usam uma transação e o mesmo bloqueio.
    await client.query('SELECT pg_advisory_xact_lock(8142, 1)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        nome text PRIMARY KEY,
        checksum text NOT NULL,
        aplicado_em timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const directory = path.join(__dirname, 'migrations');
    const files = (await fs.readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
    const applied = await client.query('SELECT nome, checksum FROM schema_migrations ORDER BY nome');
    const checksums = new Map(applied.rows.map((row) => [row.nome, row.checksum]));

    for (const row of applied.rows) {
      if (!files.includes(row.nome)) {
        throw new Error(`Migração aplicada ausente no projeto: ${row.nome}`);
      }
    }

    const pending = [];
    for (const name of files) {
      const sql = await fs.readFile(path.join(directory, name), 'utf8');
      const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
      if (checksums.has(name)) {
        if (checksums.get(name) !== checksum) {
          throw new Error(`Migração já aplicada foi alterada: ${name}`);
        }
        continue;
      }
      if (applied.rows.some((row) => row.nome > name)) {
        throw new Error(`Migração fora de ordem: ${name}`);
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (nome, checksum) VALUES ($1, $2)', [name, checksum]);
      pending.push(name);
    }

    await client.query('COMMIT');
    transactionOpen = false;
    for (const name of pending) console.log(`Aplicada: ${name}`);
    if (pending.length === 0) console.log('Banco atualizado. Nenhuma migração pendente.');
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  const { pool } = require('../db');
  migrate(pool)
    .catch((error) => {
      console.error('Falha ao migrar o banco:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { migrate };
