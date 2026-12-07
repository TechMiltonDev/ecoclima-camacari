const { PlantaRegistro, Users } = require('../models');
const { detectarCidade, resolverCidade } = require('../config/cidades');
const { enviarImagem, validarImagem, ErroUpload } = require('../services/imgbb');
const { plantasComClima } = require('../services/analises');
const { agoraBr } = require('../utils/helpers');
const { obterUsuarioDb } = require('../middlewares/auth');

const LIMITE_POR_HORA = 10;
const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const REVISORES = ['validador', 'admin'];

// POST /api/plantas — o registro nasce 'pendente' e só aparece publicamente depois de validado
async function criarPlanta(req, res) {
  try {
    const lat = Number(req.body.latitude), lng = Number(req.body.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({ sucesso: false, message: 'Localização inválida. Permita o acesso à localização do navegador.' });
    }
    const cidade = detectarCidade(lat, lng);
    if (!cidade) return res.status(422).json({ sucesso: false, message: 'A localização está fora de Camaçari e Vitória da Conquista.' });
    if ((await PlantaRegistro.contarRecentesPorUsuario(req.user.id, agoraBr(new Date(Date.now() - 3600000)).datetime)) >= LIMITE_POR_HORA) {
      return res.status(429).json({ sucesso: false, message: `Limite de ${LIMITE_POR_HORA} envios por hora atingido.` });
    }
    const img = validarImagem(req.body.imagem);
    const up = await enviarImagem(img.base64, `ecoclima-${cidade.slug}-${Date.now()}`);
    const precisao = Number(req.body.precisao);
    const id = await PlantaRegistro.criar({
      userId: req.user.id, cidade: cidade.dbNome, nomePopular: texto(req.body.nome_popular, 120),
      descricao: texto(req.body.descricao, 500), latitude: lat, longitude: lng,
      precisaoM: Number.isFinite(precisao) ? Math.round(precisao) : null, imagemUrl: up.url, thumbUrl: up.thumb,
    });
    res.status(201).json({ sucesso: true, message: `Registro enviado em ${cidade.nome}! Ele aparecerá no guia e no mapa depois de validado.`, planta: { id, cidade: cidade.nome, status: 'pendente' } });
  } catch (e) {
    if (e instanceof ErroUpload) return res.status(e.status).json({ sucesso: false, message: e.message });
    throw e;
  }
}

// GET /api/plantas?cidade=&lat=&lng=&raio_km=&limite=&com_clima=0|1&status=&meus=1
// Público: só 'validada'. 'meus=1' exige login; 'status' ≠ validada exige validador/admin.
async function listarPlantas(req, res) {
  const { cidade, lat, lng, raio_km, limite, com_clima, status, meus } = req.query;
  const c = cidade ? resolverCidade(cidade) : null;
  if (cidade && !c) return res.status(400).json({ sucesso: false, message: 'Cidade desconhecida.' });
  let proximidade;
  if (lat != null && lng != null) {
    const la = Number(lat), lo = Number(lng), r = Math.min(Math.max(Number(raio_km) || 10, 0.1), 200);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return res.status(400).json({ sucesso: false, message: 'Coordenadas inválidas.' });
    proximidade = { lat: la, lng: lo, raioKm: r };
  }
  const opcoes = { cidade: c?.dbNome, limite: limite || 300, proximidade };
  let privado = false;
  if (meus === '1' || (status && status !== 'validada')) {
    const u = await obterUsuarioDb(req);
    if (!u) return res.status(401).json({ sucesso: false, message: 'Faça login para continuar.' });
    privado = true;
    if (meus === '1') { opcoes.autorId = u.id; opcoes.status = null; }
    else if (!REVISORES.includes(u.papel)) return res.status(403).json({ sucesso: false, message: 'Sem permissão para ver registros não validados.' });
    else opcoes.status = status === 'todas' ? null : status;
  }
  const plantas = await plantasComClima(opcoes, com_clima !== '0');
  res.set('Cache-Control', privado ? 'private, no-store' : 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
  res.json({ sucesso: true, total: plantas.length, plantas });
}

// POST /api/plantas/:id/validar  { acao: 'aprovar'|'rejeitar', nome_popular, nome_cientifico, descricao, motivo }
async function validarPlanta(req, res) {
  const id = parseInt(req.params.id, 10);
  const p = await PlantaRegistro.buscarPorId(id);
  if (!p) return res.status(404).json({ sucesso: false, message: 'Registro não encontrado.' });
  if (p.user_id === req.user.id && req.user.papel !== 'admin') {
    return res.status(403).json({ sucesso: false, message: 'Você não pode validar o seu próprio registro.' });
  }
  const { acao } = req.body;
  if (acao === 'rejeitar') {
    const motivo = texto(req.body.motivo, 300);
    if (motivo.length < 3) return res.status(400).json({ sucesso: false, message: 'Informe o motivo da rejeição.' });
    await PlantaRegistro.validar(id, { status: 'rejeitada', validadoPor: req.user.id, nomePopular: p.nome_popular, nomeCientifico: p.nome_cientifico, descricao: p.descricao, motivo });
    return res.json({ sucesso: true, message: 'Registro rejeitado.' });
  }
  if (acao !== 'aprovar') return res.status(400).json({ sucesso: false, message: 'Ação inválida.' });
  const nomePopular = texto(req.body.nome_popular, 120), nomeCientifico = texto(req.body.nome_cientifico, 160);
  if (!nomePopular && !nomeCientifico) return res.status(400).json({ sucesso: false, message: 'Para aprovar, informe o nome popular ou o científico da planta.' });
  await PlantaRegistro.validar(id, { status: 'validada', validadoPor: req.user.id, nomePopular, nomeCientifico, descricao: texto(req.body.descricao, 500) });
  res.json({ sucesso: true, message: 'Registro validado e publicado.' });
}

// DELETE /api/plantas/:id — dono do registro ou admin
async function removerPlanta(req, res) {
  const id = parseInt(req.params.id, 10);
  const ok = req.user.papel === 'admin' ? await PlantaRegistro.removerPorId(id) : await PlantaRegistro.remover(id, req.user.id);
  res.status(ok ? 200 : 404).json({ sucesso: ok, message: ok ? 'Registro removido.' : 'Registro não encontrado.' });
}

// --- Administração de usuários ---
async function listarUsuarios(req, res) {
  const [usuarios, plantas] = await Promise.all([Users.listarComEstatisticas(), PlantaRegistro.contarPorStatus()]);
  res.set('Cache-Control', 'private, no-store');
  res.json({ sucesso: true, eu: req.user.id, usuarios, plantas });
}
async function criarUsuario(req, res) {
  const id = await Users.preCadastrar({ nome: req.body.nome, email: req.body.email, papel: req.body.papel });
  res.status(201).json({ sucesso: true, id, message: 'Usuário cadastrado. Ele já pode entrar pedindo um link de acesso nesse e-mail.' });
}
async function atualizarUsuario(req, res) {
  const id = parseInt(req.params.id, 10);
  if (id === req.user.id) return res.status(400).json({ sucesso: false, message: 'Você não pode alterar o seu próprio papel ou status.' });
  const { papel, ativo } = req.body;
  const ok = await Users.atualizar(id, { papel, ativo: ativo === undefined ? undefined : !!ativo });
  res.status(ok ? 200 : 404).json({ sucesso: ok, message: ok ? 'Usuário atualizado.' : 'Usuário não encontrado.' });
}

module.exports = { criarPlanta, listarPlantas, validarPlanta, removerPlanta, listarUsuarios, criarUsuario, atualizarUsuario };
