// services/scheduler.js — coleta das cidades (chamada pelo Vercel Cron em /api/coleta-cron)
const coletarClima = require('./coletarClima');
const { CIDADES } = require('../config/cidades');

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function executarColeta() {
  // Em sequência, com pausa entre as cidades, para não sobrecarregar o Climatempo.
  const resultados = [];
  for (const [i, c] of CIDADES.entries()) {
    if (i) await esperar(2000);
    let ok = false;
    try { ok = !!(await coletarClima(true, c.dbNome))?.dadosAtual; } catch (e) { console.error(`Erro ao coletar ${c.dbNome}:`, e.message); }
    resultados.push({ cidade: c.dbNome, ok });
  }
  return resultados;
}

module.exports = executarColeta;
