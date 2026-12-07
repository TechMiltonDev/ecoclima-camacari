const router = require('express').Router();
const auth = require('../middlewares/auth');
const executarColeta = require('../services/scheduler');
const analises = require('../services/analises');
const flora = require('../controller/flora');

const publico = (res, s = 300) => res.set('Cache-Control', `public, max-age=60, s-maxage=${s}, stale-while-revalidate=${s * 2}`);

// Vercel Cron (envia Authorization: Bearer $CRON_SECRET automaticamente)
router.get('/coleta-cron', async (req, res) => {
  const CRON_SECRET = process.env.CRON_SECRET;
  if (CRON_SECRET && req.headers.authorization !== `Bearer ${CRON_SECRET}`) return res.status(401).json({ error: 'Não autorizado' });
  if (process.env.CRON_STATUS !== 'true') return res.status(200).json({ skipped: true, message: 'cron desligado' });
  const resultados = await executarColeta();
  res.status(resultados.every((r) => r.ok) ? 200 : 207).json({ success: resultados.some((r) => r.ok), resultados });
});

router.get('/analises', async (req, res) => { const d = await analises.analises(req.query); publico(res); res.json({ sucesso: true, ...d }); });
router.get('/microclimas', async (req, res) => { const d = await analises.microclimas(req.query); publico(res); res.json({ sucesso: true, ...d }); });
router.get('/sazonal', async (req, res) => { const d = await analises.sazonal(req.query); publico(res, 120); res.json({ sucesso: true, ...d }); });

router.get('/plantas', flora.listarPlantas);
router.post('/plantas', auth.api(), flora.criarPlanta);
router.post('/plantas/:id/validar', auth.api('validador', 'admin'), flora.validarPlanta);
router.delete('/plantas/:id', auth.api(), flora.removerPlanta);

// Administração (somente admin)
router.get('/admin/usuarios', auth.api('admin'), flora.listarUsuarios);
router.post('/admin/usuarios', auth.api('admin'), flora.criarUsuario);
router.patch('/admin/usuarios/:id', auth.api('admin'), flora.atualizarUsuario);

module.exports = router;
