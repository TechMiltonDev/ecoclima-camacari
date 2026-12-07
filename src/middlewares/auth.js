const jwt = require('jsonwebtoken');
const { Users } = require('../models');

function lerToken(req) {
  const token = req.cookies?.token;
  if (!token) return null;
  try { return jwt.verify(token, process.env.JWTENCRIPT); } catch { return null; }
}

// Usuário confirmado no banco (papel e status "ativo" sempre atuais, mesmo que o JWT esteja antigo).
async function obterUsuarioDb(req) {
  const t = lerToken(req);
  if (!t) return null;
  const u = await Users.buscarPorId(t.id);
  if (!u || !u.ativo) return null;
  return { id: u.id, email: u.email, nome: u.nome, papel: u.papel || 'usuario' };
}

// Só para a interface (nav): usa o JWT, sem consultar o banco. Nunca use para autorizar.
const opcional = (req, res, next) => {
  const t = lerToken(req);
  req.user = t;
  res.locals.user = t ? { id: t.id, nome: t.nome || t.email, papel: t.papel || 'usuario' } : null;
  next();
};

// APIs: 401/403 em JSON. Sem argumentos exige apenas estar logado.
const api = (...papeis) => async (req, res, next) => {
  const u = await obterUsuarioDb(req);
  if (!u) return res.status(401).json({ sucesso: false, message: 'Faça login para continuar.' });
  if (papeis.length && !papeis.includes(u.papel)) return res.status(403).json({ sucesso: false, message: 'Você não tem permissão para esta ação.' });
  req.user = u;
  next();
};

// Páginas: redireciona ao login ou responde 403.
const pagina = (...papeis) => async (req, res, next) => {
  const u = await obterUsuarioDb(req);
  if (!u) { res.clearCookie('token'); return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl)); }
  if (papeis.length && !papeis.includes(u.papel)) return res.status(403).send('Acesso restrito a usuários autorizados.');
  req.user = u;
  next();
};

module.exports = { opcional, api, pagina, obterUsuarioDb };
