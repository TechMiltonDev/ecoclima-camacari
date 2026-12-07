// services/emailLogin.js — login por link mágico: o link enviado por e-mail leva um token assinado (JWT, 15 min).
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { ErroLogin } = require('../utils/erros');

const VALIDADE_MIN = 15;
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Evita open redirect: só caminhos internos simples.
const caminhoSeguro = (n, padrao = '/flora') => (typeof n === 'string' && /^\/(?!\/)[\w\-./?=&%]{0,200}$/.test(n) ? n : padrao);

function normalizarEmail(e) {
  const email = String(e || '').trim().toLowerCase();
  if (!REGEX_EMAIL.test(email) || email.length > 254) throw new ErroLogin('email_invalido');
  return email;
}

function gerarToken({ email, nome, next }) {
  return jwt.sign({ typ: 'magic', email, nome: nome || undefined, next: caminhoSeguro(next) }, process.env.JWTENCRIPT, { expiresIn: `${VALIDADE_MIN}m` });
}

function lerToken(token) {
  try {
    const p = jwt.verify(String(token || ''), process.env.JWTENCRIPT);
    if (p.typ !== 'magic' || !p.email) throw new Error('tipo');
    return p;
  } catch (e) {
    throw new ErroLogin(e.name === 'TokenExpiredError' ? 'expirado' : 'link_invalido');
  }
}

function urlBase(req) {
  return process.env.APP_URL ? process.env.APP_URL.replace(/\/+$/, '') : `${req.protocol}://${req.get('host')}`;
}
const montarLink = (req, token) => `${urlBase(req)}/auth/verificar?token=${encodeURIComponent(token)}`;

// Limite simples em memória (por instância): 1 e-mail por endereço a cada 60 s e 10 por IP a cada 15 min.
const porEmail = new Map(), porIp = new Map();
function limitar(email, ip) {
  const agora = Date.now();
  for (const [k, t] of porEmail) if (agora - t > 60000) porEmail.delete(k);
  for (const [k, v] of porIp) if (agora - v.ini > 900000) porIp.delete(k);
  if (porEmail.has(email)) throw new ErroLogin('muito_rapido');
  const v = porIp.get(ip) || { ini: agora, n: 0 };
  if (++v.n > 10) throw new ErroLogin('muito_rapido');
  porIp.set(ip, v); porEmail.set(email, agora);
}

let transporte;
function obterTransporte() {
  if (transporte) return transporte;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) throw new ErroLogin('config');
  const porta = Number(SMTP_PORT) || 465;
  transporte = nodemailer.createTransport({ host: SMTP_HOST, port: porta, secure: porta === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } });
  return transporte;
}

async function enviarLink({ email, link }) {
  const remetente = process.env.MAIL_FROM || `EcoClima <${process.env.SMTP_USER}>`;
  try {
    await obterTransporte().sendMail({
      from: remetente, to: email, subject: 'Seu link de acesso ao EcoClima',
      text: `Olá!\n\nClique no link abaixo para entrar no EcoClima (vale por ${VALIDADE_MIN} minutos):\n\n${link}\n\nSe você não pediu este acesso, ignore este e-mail.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto">
        <h2 style="color:#047857">EcoClima 🌿</h2>
        <p>Clique no botão para entrar. O link vale por <b>${VALIDADE_MIN} minutos</b>.</p>
        <p><a href="${link}" style="display:inline-block;background:#059669;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold">Entrar no EcoClima</a></p>
        <p style="font-size:12px;color:#64748b">Se você não pediu este acesso, ignore este e-mail.</p></div>`,
    });
  } catch (e) {
    if (e.codigo) throw e;
    console.error('Falha ao enviar e-mail de login:', e.code || e.message);
    throw new ErroLogin('envio');
  }
}

module.exports = { caminhoSeguro, normalizarEmail, gerarToken, lerToken, montarLink, limitar, enviarLink };
