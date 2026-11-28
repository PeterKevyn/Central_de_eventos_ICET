const { Pool } = require('pg');
const config = require('./config');

if (!config.databaseUrl) {
  throw new Error('Defina DATABASE_URL no arquivo .env.');
}

const pool = new Pool({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (error) => {
  console.error('Erro em conexão ociosa do PostgreSQL:', error.message);
});

async function transaction(callback) {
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
}

module.exports = { pool, transaction, query: (sql, values) => pool.query(sql, values) };
