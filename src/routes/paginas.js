const router = require('express').Router();
const cache = require('../services/cache');
const coletarClima = require('../services/coletarClima');
const { PrevisaoHistorica } = require('../models');
const { resolverCidade, CIDADES } = require('../config/cidades');
const { prepararAmostras, leituraValida, diario, resumo, sensacaoTermica, classificarSensacao } = require('../services/metricas');
const { numero, velocidadeKmh, normalizarDataHora } = require('../utils/helpers');
const auth = require('../middlewares/auth');
const authCtl = require('../controller/auth');
const { caminhoSeguro } = require('../services/emailLogin');

const pagina = (view, extra = {}) => (req, res) => res.render(view, extra);

router.get('/', async (req, res) => {
  const dev = process.env.DEVELOPMENT === 'true';
  let r = dev ? null : cache.get('home:camacari');
  if (!r) {
    r = await coletarClima(dev, CIDADES[0].dbNome);
    if (r.dadosAtual && !dev) cache.set('home:camacari', r, 10 * 60 * 1000); // evita raspar o site a cada visita
  }
  const dadosAtual = r.dadosAtual || { temperatura: '--', clima: 'Indisponível no momento', linkClima: '' };
  const infoDia = r.infoDia || [];
  const pega = (t) => infoDia.find((i) => i.nome?.toLowerCase().includes(t))?.valor;
  const sens = sensacaoTermica(numero(dadosAtual.temperatura), velocidadeKmh(pega('vento')), numero(pega('umidade')));
  res.render('index', {
    dadosAtual, infoDia, cidade: r.cidade || CIDADES[0].dbNome, dadosSemanais: r.dadosSemanais || [],
    sensacao: sens, sensacaoClasse: classificarSensacao(sens),
  });
});

router.get('/climas', pagina('climas'));

// Histórico (ajustes: validação, sem passar datas como "limite", sensação térmica e resumo por cidade)
router.post('/climas', async (req, res) => {
  try {
    const c = req.body.cidade ? resolverCidade(req.body.cidade) : null;
    if (req.body.cidade && !c) return res.status(400).json({ sucesso: false, error: 'Cidade desconhecida.' });
    const limite = Math.min(Math.max(parseInt(req.body.limite, 10) || 100, 1), 5000);
    const ini = normalizarDataHora(req.body.dataInicio), fim = normalizarDataHora(req.body.dataFim, true);
    const alvo = c ? [c] : CIDADES;
    const listas = await Promise.all(alvo.map((x) => (ini && fim
      ? PrevisaoHistorica.buscarPorPeriodo(x.dbNome, ini, fim) : PrevisaoHistorica.buscarPorCidade(x.dbNome, limite))));
    const dadosCidade = listas.flat().filter(leituraValida).map((d) => ({
      ...d, sensacao_termica: sensacaoTermica(numero(d.temperatura), velocidadeKmh(d.ventos_valor), numero(d.umidade_valor)),
    }));
    const resumos = {};
    alvo.forEach((x, i) => { const am = prepararAmostras(listas[i]); resumos[x.slug] = resumo(am, diario(am)); });
    res.json({ sucesso: true, dadosCidade, resumos });
  } catch (error) {
    console.error('Erro /climas:', error.message);
    res.status(500).json({ sucesso: false, error: 'Erro ao consultar o histórico.' });
  }
});

router.get('/analises', pagina('analises'));
router.get('/microclimas', pagina('microclimas'));
router.get('/sazonal', pagina('sazonal'));
router.get('/flora', pagina('flora'));
router.get('/mapa', pagina('mapa'));

router.get('/validacao', auth.pagina('validador', 'admin'), pagina('validacao'));
router.get('/admin', auth.pagina('admin'), pagina('admin'));

// Autenticação somente por link enviado ao e-mail (login e cadastro são o mesmo fluxo)
const ERROS = {
  link_invalido: 'Link inválido. Peça um novo link de acesso.', expirado: 'Este link expirou. Peça um novo link de acesso.',
  falha: 'Não foi possível entrar. Tente novamente.', desativado: 'Esta conta está desativada. Fale com o administrador.',
};
router.get('/login', async (req, res) => {
  const proximo = caminhoSeguro(req.query.next);
  if (await auth.obterUsuarioDb(req)) return res.redirect(proximo);
  res.render('login', { proximo, erroMsg: ERROS[req.query.erro] || null });
});
router.get('/cadastro', (req, res) => res.redirect('/login'));
router.post('/auth/enviar-link', authCtl.enviarLink);
router.get('/auth/verificar', authCtl.verificar);
router.post('/logout', (req, res) => { res.clearCookie('token'); res.json({ message: 'Logout realizado!' }); });

module.exports = router;
