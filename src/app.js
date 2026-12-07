const express = require('express');
const dotenv = require('dotenv');
const cookieParser = require('cookie-parser');
const ejs = require('ejs');
const path = require('path');

dotenv.config();

const { initializeModels } = require('./models');
const auth = require('./middlewares/auth');
const { publico } = require('./config/cidades');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.engine('html', ejs.renderFile);
app.set('view engine', 'html');
app.set('views', path.join(__dirname, 'views'));
app.locals.CIDADES = publico();

app.use(express.json({ limit: '4mb' })); // fotos já chegam comprimidas (≤ 3 MB); Vercel limita o corpo a ~4,5 MB
app.use(cookieParser());

// Garante as tabelas uma vez por instância (cold start); falha não derruba o processo.
app.use(async (req, res, next) => { try { await initializeModels(); next(); } catch (e) { next(e); } });
app.use(auth.opcional);

app.use('/api', require('./routes/api'));
app.use('/', require('./routes/paginas'));

app.use((req, res) => (req.path.startsWith('/api')
  ? res.status(404).json({ sucesso: false, message: 'Rota não encontrada.' })
  : res.status(404).send('Página não encontrada.')));

// Express 5 encaminha rejeições de handlers async para cá.
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('❌', req.method, req.originalUrl, err);
  const msg = status >= 500 ? 'Erro interno no servidor.' : err.message;
  if (req.path.startsWith('/api') || req.accepts(['html', 'json']) === 'json') return res.status(status).json({ sucesso: false, message: msg });
  res.status(status).send(msg);
});

module.exports = app;
