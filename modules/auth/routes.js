const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { createAccess } = require('./access');
const { pagination } = require('../eventos/validation');
const { authorizeOrganizer, listAuthorizations, revokeAuthorization } = require('../admin/service');
const { HttpError, asyncRoute, validateBody, normalizeEmail } = require('../../utils/http');

function createAuthRouter(database, auth, config) {
  const router = express.Router();
  const cookieName = 'icet_session';
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };
  const limiter = (limit, windowMs) => rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { erro: { codigo: 'LIMITE_DE_TENTATIVAS', mensagem: 'Muitas tentativas. Aguarde e tente novamente.' } },
  });
  const loginLimit = limiter(10, 15 * 60 * 1000);
  const registerLimit = limiter(10, 60 * 60 * 1000);
  const sendLimit = limiter(3, 15 * 60 * 1000);
  const confirmLimit = limiter(10, 15 * 60 * 1000);

  const { authenticated, profile } = createAccess(auth);

  router.post('/auth/cadastro', registerLimit, asyncRoute(async (req, res) => {
    validateBody(req.body, ['nome', 'email', 'senha']);
    res.status(201).json({ dados: await auth.register(req.body) });
  }));
  router.post('/auth/login', loginLimit, asyncRoute(async (req, res) => {
    validateBody(req.body, ['email', 'senha']);
    if (!req.body.senha.length || req.body.senha.length > 128) {
      throw new HttpError(422, 'DADOS_INVALIDOS', 'Informe uma senha de até 128 caracteres.');
    }
    const result = await auth.login(req.body);
    res.cookie(cookieName, result.token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
    res.json({ dados: result.user });
  }));
  router.post('/auth/logout', asyncRoute(async (req, res) => {
    await auth.logout(req.cookies[cookieName]);
    res.clearCookie(cookieName, cookieOptions).sendStatus(204);
  }));
  router.get('/auth/me', authenticated, asyncRoute(async (req, res) => {
    res.json({ dados: await auth.me(req.user) });
  }));
  router.get('/admin/organizadores', authenticated, profile('admin'), asyncRoute(async (req, res) => {
    res.json(await listAuthorizations(database, req.user.id, pagination(req.query, false)));
  }));
  router.delete('/admin/organizadores/:email', authenticated, profile('admin'), asyncRoute(async (req, res) => {
    await revokeAuthorization(database, normalizeEmail(req.params.email), req.user.id);
    res.sendStatus(204);
  }));
  router.post('/admin/organizadores', authenticated, profile('admin'), asyncRoute(async (req, res) => {
    validateBody(req.body, ['email']);
    const result = await authorizeOrganizer(database, normalizeEmail(req.body.email), req.user.id);
    res.status(result.created ? 201 : 200).json({ dados: result.data });
  }));
  router.post('/auth/organizador/solicitar-verificacao', authenticated, profile('aluno'), sendLimit,
    asyncRoute(async (req, res) => {
      if (req.body && (Array.isArray(req.body) || Object.keys(req.body).length)) {
        throw new HttpError(422, 'DADOS_INVALIDOS', 'Esta operação não recebe campos.');
      }
      await auth.requestVerification(req.user);
      res.sendStatus(202);
    }));
  router.post('/auth/organizador/confirmar-email', authenticated, profile('aluno'), confirmLimit,
    asyncRoute(async (req, res) => {
      validateBody(req.body, ['token']);
      await auth.confirmEmail(req.user, req.body.token);
      res.clearCookie(cookieName, cookieOptions).sendStatus(204);
    }));
  return router;
}

module.exports = { createAuthRouter };
