class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function validateBody(body, required) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !required.includes(key))
      || required.some((key) => typeof body[key] !== 'string')) {
    throw new HttpError(422, 'DADOS_INVALIDOS', 'Confira os campos enviados.');
  }
}

function normalizeEmail(value) {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(422, 'DADOS_INVALIDOS', 'Informe um e-mail válido.');
  }
  return email;
}

module.exports = { HttpError, asyncRoute, validateBody, normalizeEmail };
