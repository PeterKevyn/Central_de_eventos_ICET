const argon2 = require('argon2');
const { HttpError } = require('../../utils/http');

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 12) {
    throw new HttpError(422, 'DADOS_INVALIDOS', 'A senha deve ter entre 6 e 12 caracteres.');
  }
}

async function hashPassword(password) {
  validatePassword(password);
  return argon2.hash(password, { type: argon2.argon2id });
}

module.exports = { validatePassword, hashPassword };
