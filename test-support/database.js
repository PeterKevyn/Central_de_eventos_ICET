const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { Pool } = require('pg');
const { migrate } = require('../config/migrate');

async function prepareDatabase() {
  if (process.env.TEST_POSTGRES === '1') {
    require('dotenv').config();
    const schema = 'icet_test_' + randomUUID().replaceAll('-', '');
    const root = new Pool({ connectionString: process.env.DATABASE_URL });
    await root.query('CREATE SCHEMA ' + schema);
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      options: '-c search_path=' + schema,
    });
    try {
      await migrate(pool);
    } catch (error) {
      await pool.end();
      await root.query('DROP SCHEMA ' + schema + ' CASCADE');
      await root.end();
      throw error;
    }
    return {
      query: (sql, values) => pool.query(sql, values),
      async transaction(callback) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await callback(client);
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
        await root.query('DROP SCHEMA ' + schema + ' CASCADE');
        await root.end();
      },
    };
  }
  const db = new PGlite();
  await migrate({
    async connect() {
      return {
        query(sql, values) {
          if (sql.startsWith('SELECT pg_advisory_xact_lock')) return Promise.resolve();
          if (values) return db.query(sql, values);
          return db.exec(sql).then((results) => results.at(-1));
        },
        release() {},
      };
    },
  });
  return {
    query: (sql, values) => sql.startsWith('SELECT pg_advisory_xact_lock') ? Promise.resolve() : db.query(sql, values),
    transaction: (callback) => db.transaction((client) => callback({
      query: (sql, values) => sql.startsWith('SELECT pg_advisory_xact_lock') ? Promise.resolve() : client.query(sql, values),
    })),
    close: () => db.close(),
  };
}

module.exports = { prepareDatabase };
