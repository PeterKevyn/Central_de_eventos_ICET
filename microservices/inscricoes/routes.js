const express = require('express');
const { createAccess } = require('../auth/access');
const { asyncRoute, HttpError } = require('../../utils/http');
const { uuid, pagination, invalid } = require('../eventos/validation');
const { createRegistrationService } = require('./service');

const states = ['confirmada', 'em_espera', 'cancelada', 'encerrada'];

function createRegistrationRouter(database, auth) {
  const router = express.Router();
  const service = createRegistrationService(database);
  const { authenticated, profile } = createAccess(auth);
  const learner = [authenticated, profile('aluno')];
  const organizer = [authenticated, profile('organizador')];

  router.post('/eventos/:eventoId/atividades/:atividadeId/inscricoes', ...learner, asyncRoute(async (req, res) => {
    if (req.body && (Array.isArray(req.body) || Object.keys(req.body).length)) {
      throw invalid('A inscrição não recebe campos.');
    }
    res.status(201).json({ dados: await service.register(req.user.id, uuid(req.params.eventoId), uuid(req.params.atividadeId)) });
  }));
  router.get('/me/inscricoes', ...learner, asyncRoute(async (req, res) => {
    res.json(await service.listOwn(req.user.id, pagination(req.query, true, states)));
  }));
  router.get('/me/inscricoes/:inscricaoId', ...learner, asyncRoute(async (req, res) => {
    res.json({ dados: await service.getOwn(req.user.id, uuid(req.params.inscricaoId)) });
  }));
  router.post('/me/inscricoes/:inscricaoId/cancelamento', ...learner, asyncRoute(async (req, res) => {
    const body = req.body || {};
    if (Array.isArray(body) || Object.keys(body).some((key) => key !== 'motivo')
        || (body.motivo !== undefined && (typeof body.motivo !== 'string' || body.motivo.length > 500))) {
      throw invalid('Informe um motivo de até 500 caracteres.');
    }
    res.json({ dados: await service.cancel(req.user.id, uuid(req.params.inscricaoId), body.motivo) });
  }));
  router.get('/organizador/eventos/:eventoId/atividades/:atividadeId/inscricoes', ...organizer,
    asyncRoute(async (req, res) => {
      res.json(await service.listActivity(req.user.id, uuid(req.params.eventoId), uuid(req.params.atividadeId),
        pagination(req.query, true, [...states, 'todas'])));
    }));
  router.get('/organizador/eventos/:eventoId/resumo-inscricoes', ...organizer, asyncRoute(async (req, res) => {
    res.json({ dados: await service.summary(req.user.id, uuid(req.params.eventoId)) });
  }));
  router.get('/me/notificacoes', ...learner, asyncRoute(async (req, res) => {
    res.json(await service.notifications(req.user.id, pagination(req.query, false)));
  }));
  router.patch('/me/notificacoes/:notificacaoId', ...learner, asyncRoute(async (req, res) => {
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length !== 1 || req.body.lida !== true) {
      throw new HttpError(422, 'DADOS_INVALIDOS', 'Envie lida com valor true.');
    }
    res.json({ dados: await service.readNotification(req.user.id, uuid(req.params.notificacaoId)) });
  }));
  return router;
}

module.exports = { createRegistrationRouter };
