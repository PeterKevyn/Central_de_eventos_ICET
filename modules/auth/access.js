const { HttpError, asyncRoute } = require('../../utils/http');

function createAccess(auth) {
  const authenticated = asyncRoute(async (req, res, next) => {
    req.user = await auth.getSession(req.cookies.icet_session);
    if (!req.user) throw new HttpError(401, 'NAO_AUTENTICADO', 'Entre na sua conta para continuar.');
    next();
  });
  const profile = (allowed) => (req, res, next) => {
    if (req.user.perfil !== allowed) return next(new HttpError(403, 'ACESSO_NEGADO', 'Perfil sem permissão.'));
    return next();
  };
  return { authenticated, profile };
}

module.exports = { createAccess };
