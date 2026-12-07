const jwt = require('jsonwebtoken');
const { Users } = require('../models');
const m = require('../services/emailLogin');

const opcCookie = (maxAge) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge });

// POST /auth/enviar-link  { email, nome?, next? } — responde igual exista a conta ou não
async function enviarLink(req, res) {
  const form = req.is('application/json') ? req.body : {};
  try {
    const email = m.normalizarEmail(form.email);
    const nome = String(form.nome || '').trim().slice(0, 100);
    m.limitar(email, req.ip);
    const link = m.montarLink(req, m.gerarToken({ email, nome, next: form.next }));
    await m.enviarLink({ email, link });
    res.json({ sucesso: true, message: 'Enviamos um link de acesso para o seu e-mail. Ele vale por 15 minutos.' });
  } catch (e) {
    if (!e.codigo) throw e;
    const msgs = { email_invalido: 'Informe um e-mail válido.', muito_rapido: 'Aguarde um minuto antes de pedir outro link.',
      config: 'O envio de e-mail ainda não foi configurado no servidor.', envio: 'Não foi possível enviar o e-mail agora. Tente novamente.' };
    res.status(e.codigo === 'muito_rapido' ? 429 : e.codigo === 'email_invalido' ? 400 : 500).json({ sucesso: false, message: msgs[e.codigo] || 'Erro ao enviar o link.' });
  }
}

// GET /auth/verificar?token=... — valida o link, cria/atualiza o usuário e abre a sessão
async function verificar(req, res) {
  try {
    const p = m.lerToken(req.query.token);
    const user = await Users.loginEmail({ email: p.email, nome: p.nome });
    if (!user.ativo) return res.redirect('/login?erro=desativado');
    const token = jwt.sign({ id: user.id, email: user.email, nome: user.nome, papel: user.papel }, process.env.JWTENCRIPT, { expiresIn: '7d' });
    res.cookie('token', token, opcCookie(7 * 24 * 60 * 60 * 1000));
    res.redirect(m.caminhoSeguro(p.next));
  } catch (e) {
    if (!e.codigo) console.error('Erro no login por e-mail:', e);
    res.redirect('/login?erro=' + (e.codigo || 'falha'));
  }
}

module.exports = { enviarLink, verificar };
