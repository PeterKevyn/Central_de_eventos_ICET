const nodemailer = require('nodemailer');
const { HttpError } = require('../../utils/http');

function createVerificationMailer(config) {
  if (!config.smtpHost || !config.mailFrom) {
    return async () => {
      throw new HttpError(503, 'EMAIL_INDISPONIVEL', 'O envio de e-mail ainda não está configurado.');
    };
  }
  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  return async (email, token) => {
    try {
      const result = await transport.sendMail({
        from: config.mailFrom,
        to: email,
        subject: 'Ativação de organizador - Central de Eventos do ICET',
        text: `Seu código de ativação é:\n\n${token}\n\nUse-o na confirmação de e-mail em até 30 minutos.`,
      });
      if (result.rejected?.length) throw new Error('Destinatário rejeitado');
    } catch {
      throw new HttpError(503, 'EMAIL_INDISPONIVEL', 'Não foi possível enviar o código. Tente novamente.');
    }
  };
}

module.exports = { createVerificationMailer };
