const express = require('express');
const { createAccess } = require('../auth/access');
const { asyncRoute } = require('../../utils/http');
const { createEventService } = require('./service');
const { validateFields, uuid, pagination, invalid } = require('./validation');
const { createImageUpload, validateImage } = require('./upload');

function createEventRouter(database, auth, config) {
  const router = express.Router();
  const service = createEventService(database);
  const { authenticated, profile } = createAccess(auth);
  const maxBytes = config.maxImageBytes || 5 * 1024 * 1024;

  const historyBase = '/organizador/historico/eventos';
  router.use(historyBase, authenticated, profile('organizador'));
  router.get(historyBase, asyncRoute(async (req, res) => {
    res.json(await service.list(null, req.user.id, pagination(req.query, true), true));
  }));
  router.get(historyBase + '/:eventoId', asyncRoute(async (req, res) => {
    res.json({ dados: await service.get(uuid(req.params.eventoId), null, req.user.id, true) });
  }));
  router.get(historyBase + '/:eventoId/atividades', asyncRoute(async (req, res) => {
    res.json(await service.list(uuid(req.params.eventoId), req.user.id, pagination(req.query, true), true));
  }));

  for (const owner of [false, true]) {
    const base = owner ? '/organizador/eventos' : '/eventos';
    if (owner) router.use(base, authenticated, profile('organizador'));
    const user = (req) => owner ? req.user.id : null;
    router.get(base, asyncRoute(async (req, res) => {
      res.json(await service.list(null, user(req), pagination(req.query, owner)));
    }));
    router.get(base + '/:eventoId/atividades', asyncRoute(async (req, res) => {
      res.json(await service.list(uuid(req.params.eventoId), user(req), pagination(req.query, owner)));
    }));

    for (const isActivity of [false, true]) {
      const route = base + '/:eventoId' + (isActivity ? '/atividades/:atividadeId' : '');
      const ids = (req) => [
        uuid(req.params.eventoId), isActivity ? uuid(req.params.atividadeId) : null,
      ];
      router.get(route, asyncRoute(async (req, res) => {
        const [eventId, activityId] = ids(req);
        res.json({ dados: await service.get(eventId, activityId, user(req)) });
      }));
      router.get(route + (isActivity ? '/imagem' : '/logo'), asyncRoute(async (req, res) => {
        const [eventId, activityId] = ids(req);
        const result = await service.image(eventId, activityId, user(req));
        res.set('Content-Type', result.mime).set('X-Content-Type-Options', 'nosniff');
        res.set('Cache-Control', 'no-store').send(Buffer.from(result.dados));
      }));
      if (!owner) continue;
      const upload = createImageUpload(isActivity ? 'imagem' : 'logo', maxBytes);
      router.post(isActivity ? base + '/:eventoId/atividades' : base, upload, asyncRoute(async (req, res) => {
        const eventId = isActivity ? uuid(req.params.eventoId) : null;
        const fields = validateFields(req.body, isActivity, false);
        const image = await validateImage(req.file);
        res.status(201).json({ dados: await service.create(req.user.id, fields, image, eventId) });
      }));
      router.patch(route, upload, asyncRoute(async (req, res) => {
        const [eventId, activityId] = ids(req);
        const fields = validateFields(req.body, isActivity, true);
        const remove = req.body[isActivity ? 'remover_imagem' : 'remover_logo'] === true;
        if ((remove && req.file) || (!Object.keys(fields).length && !remove && !req.file)) {
          throw invalid('Envie uma alteração válida. Escolha remover ou substituir a imagem.');
        }
        res.json({ dados: await service.edit(req.user.id, eventId, activityId, fields,
          await validateImage(req.file), remove) });
      }));
      router.post(route + '/publicacao', asyncRoute(async (req, res) => {
        const [eventId, activityId] = ids(req);
        if (req.body && (Array.isArray(req.body) || Object.keys(req.body).length)) {
          throw invalid('A publicação não recebe campos.');
        }
        res.json({ dados: await service.publish(req.user.id, eventId, activityId) });
      }));
      router.post(route + '/cancelamento', asyncRoute(async (req, res) => {
        const [eventId, activityId] = ids(req);
        const body = req.body || {};
        if (Array.isArray(body) || Object.keys(body).some((key) => key !== 'motivo')
            || (body.motivo !== undefined && (typeof body.motivo !== 'string' || body.motivo.length > 500))) {
          throw invalid('Informe um motivo de até 500 caracteres.');
        }
        res.json({ dados: await service.cancel(req.user.id, eventId, activityId, false, body.motivo) });
      }));
      router.delete(route, asyncRoute(async (req, res) => {
        const [eventId, activityId] = ids(req);
        await service.cancel(req.user.id, eventId, activityId, true);
        res.sendStatus(204);
      }));
    }
  }
  return router;
}

module.exports = { createEventRouter };
