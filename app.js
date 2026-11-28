const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { createAuthService } = require('./microservices/auth/service');
const { createEventRouter } = require('./microservices/eventos/routes');
const { createRegistrationRouter } = require('./microservices/inscricoes/routes');
const { createAuthRouter } = require('./microservices/auth/routes');
const { createVerificationMailer } = require('./microservices/auth/mail');
const { HttpError } = require('./utils/http');

function createApp({ database, config, sendVerification = createVerificationMailer(config) }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/api/v1/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/v1', cookieParser(), (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== config.appOrigin)) {
      return next(new HttpError(403, 'ACESSO_NEGADO', 'Origem não autorizada.'));
    }
    return next();
  });
  const auth = createAuthService(database, sendVerification, config);
  app.use('/api/v1', createAuthRouter(database, auth, config));
  app.use('/api/v1', createEventRouter(database, auth, config));
  app.use('/api/v1', createRegistrationRouter(database, auth));
  app.use('/api/v1', (req, res) => {
    res.status(404).json({
      erro: { codigo: 'RECURSO_NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' },
    });
  });
  app.use((error, req, res, next) => {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ erro: { codigo: error.code, mensagem: error.message } });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({
        erro: { codigo: 'REQUISICAO_INVALIDA', mensagem: 'JSON inválido.' },
      });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({
        erro: { codigo: 'REQUISICAO_INVALIDA', mensagem: 'O corpo da requisição excede o limite.' },
      });
    }
    console.error('Erro na API:', error.code || error.name);
    return res.status(500).json({
      erro: { codigo: 'ERRO_INTERNO', mensagem: 'Ocorreu um erro interno.' },
    });
  });
  return app;
}

module.exports = { createApp };
