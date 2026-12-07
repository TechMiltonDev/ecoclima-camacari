// services/analises.js — orquestra banco + cache + métricas
const cache = require('./cache');
const M = require('./metricas');
const { PrevisaoHistorica, PlantaRegistro } = require('../models');
const { CIDADES, resolverCidade } = require('../config/cidades');
const { agoraBr, normalizarDataHora } = require('../utils/helpers');

const TTL = 5 * 60 * 1000;
const [LITORAL, PLANALTO] = CIDADES;

// Período a partir da query: ?dias=N | ?desde=&ate= | ?ano=. Padrão: ano corrente inteiro (chave de cache estável).
function periodo(q = {}) {
  const hoje = agoraBr();
  const dias = parseInt(q.dias, 10);
  if (dias > 0 && dias <= 366) {
    const d = new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia) - (dias - 1) * 86400000).toISOString().slice(0, 10);
    return { inicio: `${d} 00:00:00`, fim: `${hoje.ano}-12-31 23:59:59`, ano: hoje.ano };
  }
  if (q.desde || q.ate) {
    const inicio = normalizarDataHora(q.desde || `${hoje.ano}-01-01`), fim = normalizarDataHora(q.ate || `${hoje.ano}-12-31`, true);
    if (!inicio || !fim || inicio > fim) { const e = new Error('Período inválido.'); e.status = 400; throw e; }
    return { inicio, fim, ano: +inicio.slice(0, 4) };
  }
  const ano = parseInt(q.ano, 10) || hoje.ano;
  if (ano < 2020 || ano > hoje.ano + 1) { const e = new Error('Ano inválido.'); e.status = 400; throw e; }
  return { inicio: `${ano}-01-01 00:00:00`, fim: `${ano}-12-31 23:59:59`, ano };
}

const amostras = (inicio, fim) =>
  cache.memo(`am:${inicio}|${fim}`, TTL, async () => M.prepararAmostras(await PrevisaoHistorica.listarAmostras(inicio, fim)));

async function analises(q) {
  const p = periodo(q);
  return { periodo: p, ...M.analisarPeriodo(await amostras(p.inicio, p.fim)) };
}

async function microclimas(q) {
  const p = periodo(q);
  const a = M.analisarPeriodo(await amostras(p.inicio, p.fim));
  return { periodo: p, cidades: a.cidades, referencias: { litoral: LITORAL.slug, planalto: PLANALTO.slug }, ...M.compararMicroclimas(a, LITORAL, PLANALTO) };
}

async function sazonal(q) {
  const hoje = agoraBr();
  const ano = parseInt(q.ano, 10) || hoje.ano;
  if (ano < 2020 || ano > hoje.ano) { const e = new Error('Ano inválido.'); e.status = 400; throw e; }
  const p = { inicio: `${ano}-01-01 00:00:00`, fim: `${ano}-12-31 23:59:59` };
  const am = await amostras(p.inicio, p.fim);
  const g = M.porCidade(am);
  const ultimoMes = ano === hoje.ano ? hoje.mes : 12;
  const contagem = await PlantaRegistro.contarPorMes(ano);
  const plantas = await PlantaRegistro.listar({ ano, limite: 1000 });
  const comClima = M.anexarClima(plantas, am);
  const out = { ano, ultimoMes, cidades: {} };
  for (const c of CIDADES) {
    const mes = {};
    contagem.filter((x) => resolverCidade(x.cidade)?.slug === c.slug).forEach((x) => { mes[x.mes] = (mes[x.mes] || 0) + x.total; });
    const s = M.sazonalCidade(g[c.slug] || [], ano, ultimoMes, mes);
    const cl = comClima.filter((x) => x.cidadeSlug === c.slug && x.clima);
    out.cidades[c.slug] = {
      ...s,
      registrosFlora: Object.values(mes).reduce((a, b) => a + b, 0),
      condicoesNosRegistros: cl.length ? {
        n: cl.length, temperatura: M.media(cl.map((x) => x.clima.temperatura)), umidade: M.media(cl.map((x) => x.clima.umidade)),
        sensacao: M.media(cl.map((x) => x.clima.sensacao)),
      } : null,
    };
  }
  return out;
}

// Registros botânicos + clima registrado na mesma cidade/horário (leitura mais próxima, ±2 h)
async function plantasComClima(opcoes, comClima = true) {
  const lista = await PlantaRegistro.listar(opcoes);
  if (!comClima || !lista.length) return lista.map((p) => ({ ...p, cidadeSlug: resolverCidade(p.cidade)?.slug, clima: null }));
  const anos = lista.map((p) => +String(p.created_at).slice(0, 4));
  const am = await amostras(`${Math.min(...anos)}-01-01 00:00:00`, `${Math.max(...anos)}-12-31 23:59:59`);
  return M.anexarClima(lista, am);
}

module.exports = { periodo, amostras, analises, microclimas, sazonal, plantasComClima };
