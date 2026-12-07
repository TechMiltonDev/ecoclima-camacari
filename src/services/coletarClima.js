// Fonte dos dados: Climatempo (https://www.climatempo.com.br) — páginas públicas de previsão, usadas apenas para fins
// acadêmicos (TCC). Crédito ao site. (Os testes iniciais usaram O Tempo: https://www.otempo.com.br/tempo.)
const axios = require('axios');
const cheerio = require('cheerio');
const { PrevisaoHistorica } = require('../models/index');
const { getAttrSafe, getTextSafe, agoraBr } = require('../utils/helpers');
const { resolverCidade } = require('../config/cidades');

const BASE = 'https://www.climatempo.com.br';
const HTTP = { timeout: 8000, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EcoClimaTCC/3.0)' } };

// Aceita { nome, id } ou o nome/slug de uma cidade monitorada (usa o id do Climatempo de config/cidades.js).
function normalizarCidade(entrada) {
  if (entrada && typeof entrada === 'object' && entrada.id) return { nome: entrada.nome, id: entrada.id };
  const c = resolverCidade(entrada);
  if (!c || !c.climatempoId) throw new Error(`Cidade sem id do Climatempo configurado: ${typeof entrada === 'string' ? entrada : entrada?.nome}`);
  return { nome: c.dbNome, id: c.climatempoId };
}

const slug = (nome) => nome
  .replaceAll(' ', '-').normalize('NFD').replace(/[Çç]/g, 'c').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();

async function coletarClimaAtual(salvarDados = false, entrada = 'Camacari-BA') {
  try {
    const cidade = normalizarCidade(entrada);
    const response = await axios.get(`${BASE}/previsao-do-tempo/agora/cidade/${cidade.id}/${slug(cidade.nome)}`, HTTP);
    const $ = cheerio.load(response.data);

    const climaAtual = $('.now-forecast-card').map((i, el) => {
      const $el = $(el);
      const $imgClima = $el.find('img.now-forecast-card__weather-icon');
      const $elTemp = $el.find('span.now-forecast-card__temperature');
      const metricas = { vento: '', umidade: '', sensacaoTermica: '' };

      $el.find('.now-forecast-card__metric').each((j, m) => {
        const nome = $(m).find('.now-forecast-card__metric-heading').text().replace(/\s+/g, '').toLowerCase();
        let valor = $(m).find('.now-forecast-card__metric-value').text().replace(/\s+/g, '');
        valor = valor.includes('-') ? valor.split('-')[1] : valor;
        if (nome.includes('vento')) metricas.vento = valor;
        else if (nome.includes('umidade')) metricas.umidade = valor;
        else if (nome.includes('sensa')) metricas.sensacaoTermica = valor;
      });

      const src = getAttrSafe($imgClima, 'src').replace(/\s+/g, '');
      return {
        horario: agoraBr().hora,
        temperatura: getTextSafe($elTemp).replace(/\s+/g, '').replaceAll('°', ''),
        vento: metricas.vento,
        umidade: metricas.umidade,
        sensacaoTermica: metricas.sensacaoTermica,
        clima: getAttrSafe($imgClima, 'alt'),
        linkClima: /^https?:/.test(src) ? src : (src ? BASE + src : ''),
      };
    }).get();

    const atual = climaAtual[0];
    if (!atual || !atual.temperatura) throw new Error('Layout do Climatempo mudou ou página sem dados.');
    if (Number.parseFloat(atual.temperatura) === 0) throw new Error('Leitura com temperatura 0 descartada (erro da fonte).');

    // Formato usado pelo restante do sistema (home e banco): lista nome/valor.
    const infoDia = [
      { nome: 'Ventos', valor: atual.vento },
      { nome: 'Umidade', valor: atual.umidade },
      { nome: 'Sensação', valor: atual.sensacaoTermica },
    ].filter((i) => i.valor);

    if (salvarDados) await PrevisaoHistorica.registrar(cidade.nome, { ...atual, infoDia });

    return { dadosAtual: atual, infoDia, cidade: cidade.nome, dadosSemanais: [] };
  } catch (error) {
    console.error('Erro ao coletar dados do clima:', error.message);
    return { dadosAtual: null, infoDia: null, cidade: null, dadosSemanais: null };
  }
}

// Previsão por hora do dia (ainda não usada pelas telas).
async function coletarClimaHoje(entrada = 'Camacari-BA') {
  const cidade = normalizarCidade(entrada);
  const { data } = await axios.get(`${BASE}/previsao-do-tempo/cidade/${cidade.id}/${slug(cidade.nome)}`, HTTP);
  const $ = cheerio.load(data);
  const previsaoDia = $('.hourly-forecast-card').map((i, el) => ({
    horario: $(el).find('.hourly-forecast-card__time').text().replace(/\s+/g, ''),
    temperatura: $(el).find('.hourly-forecast-card__temp').text().replace(/\s+/g, '').replaceAll('°', ''),
    clima: getAttrSafe($(el).find('.hourly-forecast-card__weather-icon'), 'alt').trim(),
  })).get();
  const infoDia = $('div.today-forecast-card__grid').map((i, el) => ({
    nome: $(el).find('.daily-variables-grid__title').text().replace(/\s+/g, ''),
    valor: $(el).find('.daily-variables-grid__values').text().trim(),
  })).get();
  return { previsaoDia, infoDia, cidade: cidade.nome };
}

// Previsão de 15 dias (ainda não usada pelas telas).
async function coletarClimaSemana(entrada = 'Camacari-BA') {
  const cidade = normalizarCidade(entrada);
  const { data } = await axios.get(`${BASE}/previsao-do-tempo/15-dias/cidade/${cidade.id}/${slug(cidade.nome)}`, HTTP);
  const $ = cheerio.load(data);
  const dadosSemanais = $('.agg-daily__header').map((i, el) => {
    const $item = $(el).parent().parent();
    const $img = $item.find('.agg-daily__icon');
    return {
      nomeDia: $item.find('.weekday').text().trim(),
      dia: $item.find('.date-inside-circle__day').text().trim(),
      tempMin: $item.find('.agg-daily__temp.-min').text().replace(/\s+/g, '').replaceAll('°', ''),
      tempMax: $item.find('.agg-daily__temp.-max').text().replace(/\s+/g, '').replaceAll('°', ''),
      clima: getAttrSafe($img, 'alt'),
    };
  }).get();
  return { dadosSemanais, cidade: cidade.nome };
}

module.exports = coletarClimaAtual;
module.exports.coletarClimaAtual = coletarClimaAtual;
module.exports.coletarClimaHoje = coletarClimaHoje;
module.exports.coletarClimaSemana = coletarClimaSemana;
