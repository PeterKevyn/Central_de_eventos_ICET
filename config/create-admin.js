const { randomUUID } = require('node:crypto');
const { HttpError, normalizeEmail } = require('../utils/http');
const { hashPassword } = require('../microservices/auth/password');

async function createAdmin(database, { nome, email, senha }) {
  if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > 120
      || typeof email !== 'string' || typeof senha !== 'string' || !senha) {
    throw new Error('Defina ADMIN_NAME, ADMIN_EMAIL e ADMIN_PASSWORD para criar a conta.');
  }
  const normalizedEmail = normalizeEmail(email);
  const hash = await hashPassword(senha);
  try {
    await database.query(`
      INSERT INTO usuarios (id, nome, email, senha_hash, perfil)
      VALUES ($1, $2, $3, $4, 'admin')
    `, [randomUUID(), nome.trim(), normalizedEmail, hash]);
  } catch (error) {
    if (error.code === '23505') throw new Error('O e-mail já está cadastrado. Nenhum perfil foi alterado.');
    throw error;
  }
}

if (require.main === module) {
  const database = require('../db');
  const credentials = {
    nome: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    senha: process.env.ADMIN_PASSWORD,
  };
  delete process.env.ADMIN_PASSWORD;
  createAdmin(database, credentials)
    .then(() => console.log('Conta administrativa criada.'))
    .catch((error) => {
      const detail = error instanceof HttpError ? error.message : error.code || error.message;
      console.error('Falha ao criar administrador:', detail);
      process.exitCode = 1;
    })
    .finally(() => database.pool.end());
}

module.exports = { createAdmin };
