require('dotenv').config();

const port = Number(process.env.PORT || 3000);
const smtpPort = Number(process.env.SMTP_PORT || 587);
const maxImageBytes = Number(process.env.MAX_IMAGE_BYTES || 5242880);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT deve ser um número inteiro entre 1 e 65535.');
}

if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
  throw new Error('SMTP_PORT deve ser uma porta válida.');
}
if (!Number.isSafeInteger(maxImageBytes) || maxImageBytes < 1) {
  throw new Error('MAX_IMAGE_BYTES deve ser um inteiro positivo.');
}
const appUrl = new URL(process.env.APP_ORIGIN || `http://localhost:${port}`);
if (!['http:', 'https:'].includes(appUrl.protocol)) {
  throw new Error('APP_ORIGIN deve ser uma origem HTTP ou HTTPS.');
}

module.exports = {
  port,
  databaseUrl: process.env.DATABASE_URL,
  production: process.env.NODE_ENV === 'production',
  maxImageBytes,
  appOrigin: appUrl.origin,
  smtpHost: process.env.SMTP_HOST,
  smtpPort,
  smtpUser: process.env.SMTP_USER,
  smtpPassword: process.env.SMTP_PASSWORD,
  mailFrom: process.env.MAIL_FROM,
};
