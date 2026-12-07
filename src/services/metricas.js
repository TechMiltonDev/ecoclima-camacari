// services/metricas.js — funções PURAS (sem banco/rede) de análise climática.
const { resolverCidade } = require('../config/cidades');
const { numero, velocidadeKmh } = require('../utils/helpers');

const MIN_AMOSTRAS_DIA = 12; // leituras/dia para considerar o dia "completo" (amplitude confiável)
const HORA_MS = 3600000;
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const ESTACOES = ['Verão', 'Verão', 'Outono', 'Outono', 'Outono', 'Inverno', 'Inverno', 'Inverno', 'Primavera', 'Primavera', 'Primavera', 'Verão'];

// ---------- estatística básica ----------
const validos = (a) => a.filter((x) => x != null && Number.isFinite(x));
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const media = (a) => { const v = validos(a); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const maxv = (a) => { const v = validos(a); return v.length ? v.reduce((m, x) => (x > m ? x : m)) : null; };
const minv = (a) => { const v = validos(a); return v.length ? v.reduce((m, x) => (x < m ? x : m)) : null; };
const mediana = (a) => {
  const v = validos(a).sort((x, y) => x - y);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const desvio = (a) => {
  const v = validos(a); if (v.length < 2) return 0;
  const m = media(v);
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1));
};
// sigma robusto: 1,4826 × MAD (cai para o desvio-padrão se MAD = 0)
function sigmaRobusto(a, med) {
  const mad = mediana(validos(a).map((x) => Math.abs(x - med)));
  return mad > 0 ? 1.4826 * mad : desvio(a);
}
const nivel = (z) => { const a = Math.abs(z); return a >= 5 ? 'extrema' : a >= 4 ? 'forte' : 'atenção'; };

function agrupar(arr, fn) {
  const m = new Map();
  for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

// ---------- sensação térmica ----------
/**
 * Temperatura aparente (Steadman / Bureau of Meteorology):
 *   AT = T + 0,33·e − 0,70·v − 4,00,  e = (UR/100)·6,105·exp(17,27·T/(237,7+T)),  v em m/s.
 * Combina temperatura, vento e umidade (se ausente, assume UR 60%). Vale para clima tropical,
 * ao contrário do "wind chill", que só se aplica abaixo de ~10 °C.
 */
function sensacaoTermica(temp, ventoKmh, umid) {
  if (temp == null) return null;
  const ur = umid == null ? 60 : Math.min(100, Math.max(0, umid));
  const v = Math.max(0, ventoKmh || 0) / 3.6;
  const e = (ur / 100) * 6.105 * Math.exp((17.27 * temp) / (237.7 + temp));
  return r1(temp + 0.33 * e - 0.7 * v - 4);
}
function classificarSensacao(s) {
  if (s == null) return null;
  return s < 16 ? 'Frio' : s < 24 ? 'Ameno' : s < 30 ? 'Agradável' : s < 35 ? 'Quente' : s < 40 ? 'Muito quente' : 'Calor extremo';
}

// ---------- preparo ----------
function parseDataHora(v) {
  if (v instanceof Date) {
    return { ts: v.getTime(), data: v.toISOString().slice(0, 10), mes: v.getUTCMonth() + 1, hora: v.getUTCHours() };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(v || ''));
  if (!m) return null;
  return { ts: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)), data: `${m[1]}-${m[2]}-${m[3]}`, mes: +m[2], hora: +m[4] };
}
const formatTs = (ts) => new Date(ts).toISOString().slice(0, 19).replace('T', ' ');

// Leitura com temperatura 0 (ou ausente/absurda) é erro da coleta: Camaçari e Vitória da Conquista nunca chegam perto de 0 °C.
function leituraValida(r) {
  const temp = numero(r.temperatura);
  return temp != null && temp !== 0 && temp >= -10 && temp <= 55;
}

// Linhas do banco -> amostras numéricas (descarta leituras com erro: sem temperatura, temperatura 0 ou absurda).
function prepararAmostras(rows) {
  const out = [];
  for (const r of rows) {
    if (!leituraValida(r)) continue;
    const c = resolverCidade(r.cidade);
    const dt = parseDataHora(r.created_at);
    const temp = numero(r.temperatura);
    if (!c || !dt) continue;
    let umid = numero(r.umidade_valor); if (umid != null && (umid <= 0 || umid > 100)) umid = null; // 0% também é erro
    const vento = velocidadeKmh(r.ventos_valor);
    out.push({
      cidade: c.slug, ts: dt.ts, data: dt.data, mes: dt.mes, hora: dt.hora,
      temp, umid, vento, uv: numero(r.raio_uv_valor), clima: r.clima || null,
      sens: sensacaoTermica(temp, vento, umid),
    });
  }
  return out.sort((a, b) => a.ts - b.ts);
}
const porCidade = (am) => { const o = {}; for (const a of am) (o[a.cidade] ||= []).push(a); return o; };

// ---------- agregações ----------
function diario(am) {
  return [...agrupar(am, (a) => a.data).entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([data, arr]) => {
    const t = arr.map((x) => x.temp), v = arr.map((x) => x.vento), s = arr.map((x) => x.sens);
    const tmax = maxv(t), tmin = minv(t);
    return {
      data, n: arr.length, completo: arr.length >= MIN_AMOSTRAS_DIA,
      tmax, tmin, tmedia: r1(media(t)), amplitude: r1(tmax - tmin),
      umidMedia: r1(media(arr.map((x) => x.umid))), ventoMedio: r1(media(v)), ventoMax: r1(maxv(v)),
      sensMax: maxv(s), sensMin: minv(s), sensMedia: r1(media(s)),
    };
  });
}

function mensal(am, dias) {
  return [...agrupar(am, (a) => a.mes).entries()].sort((x, y) => x[0] - y[0]).map(([mes, arr]) => {
    const t = arr.map((x) => x.temp);
    const ampDias = dias.filter((d) => d.completo && +d.data.slice(5, 7) === mes).map((d) => d.amplitude);
    return {
      mes, nome: MESES[mes - 1], estacao: ESTACOES[mes - 1], n: arr.length,
      media: r1(media(t)), max: maxv(t), min: minv(t),
      amplitudeAbsoluta: r1(maxv(t) - minv(t)), amplitudeDiariaMedia: r1(media(ampDias)),
      umid: r1(media(arr.map((x) => x.umid))), vento: r1(media(arr.map((x) => x.vento))),
      ventoMax: r1(maxv(arr.map((x) => x.vento))), sens: r1(media(arr.map((x) => x.sens))),
    };
  });
}

function perfilHorario(am) {
  const g = agrupar(am, (a) => a.hora);
  return Array.from({ length: 24 }, (_, h) => {
    const arr = g.get(h) || [];
    return { hora: h, n: arr.length, temp: r1(media(arr.map((x) => x.temp))), vento: r1(media(arr.map((x) => x.vento))),
      umid: r1(media(arr.map((x) => x.umid))), sens: r1(media(arr.map((x) => x.sens))) };
  });
}

function resumo(am, dias) {
  const t = am.map((x) => x.temp), v = am.map((x) => x.vento), s = am.map((x) => x.sens);
  const amps = dias.filter((d) => d.completo).map((d) => d.amplitude);
  return {
    amostras: am.length, dias: dias.length,
    tempMedia: r1(media(t)), tempMax: maxv(t), tempMin: minv(t),
    amplitudeMedia: r1(media(amps)), amplitudeMaxima: r1(maxv(amps)), amplitudePeriodo: r1(maxv(t) - minv(t)),
    umidMedia: r1(media(am.map((x) => x.umid))), ventoMedio: r1(media(v)), ventoMax: r1(maxv(v)),
    sensMedia: r1(media(s)), sensMax: maxv(s), sensMin: minv(s),
    primeira: am.length ? formatTs(am[0].ts) : null, ultima: am.length ? formatTs(am[am.length - 1].ts) : null,
  };
}

// ---------- anomalias e eventos extremos ----------
function agruparEventos(itens, getTs, gapMs, escolher) {
  const eventos = []; let atual = null;
  for (const it of itens) {
    if (atual && getTs(it) - atual.fim <= gapMs) { atual.fim = getTs(it); atual.itens.push(it); }
    else { atual = { fim: getTs(it), itens: [it] }; eventos.push(atual); }
  }
  return eventos.map((e) => escolher(e.itens));
}

function detectarAnomalias(slug, am, dias) {
  const out = [];
  const diasOk = dias.filter((d) => d.n >= 6);

  // 1) dias muito quentes / frios — z-score robusto sobre máxima e mínima diárias
  const serie = (campo, sinal, tipo, texto) => {
    const vals = diasOk.map((d) => d[campo]);
    if (vals.length < 10) return;
    const med = mediana(vals), sigma = sigmaRobusto(vals, med);
    if (!sigma) return;
    for (const d of diasOk) {
      const z = (d[campo] - med) / sigma;
      if (sinal * z >= 3) out.push({ tipo, cidade: slug, quando: d.data, valor: d[campo], unidade: '°C', referencia: r1(med), z: r1(z), nivel: nivel(z), descricao: texto(d[campo], r1(med)) });
    }
  };
  serie('tmax', +1, 'dia_quente', (v, m) => `Máxima de ${v} °C (mediana do período: ${m} °C)`);
  serie('tmin', -1, 'dia_frio', (v, m) => `Mínima de ${v} °C (mediana do período: ${m} °C)`);

  // 2) picos de vento atípicos — resíduo em relação à mediana da mesma hora do dia
  const comVento = am.filter((a) => a.vento != null);
  if (comVento.length >= 48) {
    const medH = {};
    for (const [h, arr] of agrupar(comVento, (a) => a.hora)) medH[h] = mediana(arr.map((x) => x.vento));
    const res = comVento.map((a) => ({ a, r: a.vento - medH[a.hora] }));
    const rs = res.map((x) => x.r), medR = mediana(rs), sig = sigmaRobusto(rs, medR);
    if (sig) {
      const flag = res.filter((x) => (x.r - medR) / sig >= 3.5 && x.r >= 8);
      for (const e of agruparEventos(flag, (x) => x.a.ts, 3 * HORA_MS, (its) => its.reduce((m, x) => (x.r > m.r ? x : m)))) {
        const z = (e.r - medR) / sig;
        out.push({ tipo: 'vento_atipico', cidade: slug, quando: formatTs(e.a.ts), valor: e.a.vento, unidade: 'km/h', referencia: r1(medH[e.a.hora]), z: r1(z), nivel: nivel(z), descricao: `Vento de ${r1(e.a.vento)} km/h (típico às ${String(e.a.hora).padStart(2, '0')}h: ${r1(medH[e.a.hora])} km/h)` });
      }
    }
  }

  // 3) quedas bruscas de temperatura — taxa (°C/h) descontado o ciclo horário normal
  const quedas = [];
  for (let i = 1; i < am.length; i++) {
    const p = am[i - 1], c = am[i], dh = (c.ts - p.ts) / HORA_MS;
    if (dh < 0.5 || dh > 3) continue;
    quedas.push({ p, c, delta: c.temp - p.temp, taxa: (c.temp - p.temp) / dh });
  }
  if (quedas.length >= 48) {
    const medTaxa = {};
    for (const [h, arr] of agrupar(quedas, (q) => q.p.hora)) medTaxa[h] = mediana(arr.map((q) => q.taxa));
    const res = quedas.map((q) => ({ ...q, r: q.taxa - (medTaxa[q.p.hora] ?? 0) }));
    const rs = res.map((x) => x.r), medR = mediana(rs), sig = sigmaRobusto(rs, medR);
    if (sig) {
      const flag = res.filter((x) => (x.r - medR) / sig <= -3.5 && x.delta <= -2);
      for (const e of agruparEventos(flag, (x) => x.c.ts, 3 * HORA_MS, (its) => its.reduce((m, x) => (x.delta < m.delta ? x : m)))) {
        const z = (e.r - medR) / sig;
        const dh = r1((e.c.ts - e.p.ts) / HORA_MS);
        out.push({ tipo: 'queda_brusca', cidade: slug, quando: formatTs(e.c.ts), valor: r1(e.delta), unidade: '°C', referencia: r1(medTaxa[e.p.hora]), z: r1(z), nivel: nivel(z), descricao: `Queda de ${Math.abs(r1(e.delta))} °C em ${dh} h (${e.p.temp} → ${e.c.temp} °C)` });
      }
    }
  }
  return out.sort((a, b) => (a.quando < b.quando ? 1 : -1));
}

function rankings(dias) {
  const top = (arr, cmp, n = 5) => arr.slice().sort(cmp).slice(0, n);
  const f = (d, campo) => ({ data: d.data, valor: d[campo], tmedia: d.tmedia, n: d.n });
  return {
    maisQuentes: top(dias, (a, b) => b.tmax - a.tmax || b.tmedia - a.tmedia).map((d) => f(d, 'tmax')),
    maisFrios: top(dias, (a, b) => a.tmin - b.tmin).map((d) => f(d, 'tmin')),
    maioresAmplitudes: top(dias.filter((d) => d.completo), (a, b) => b.amplitude - a.amplitude).map((d) => f(d, 'amplitude')),
    ventosMaisFortes: top(dias.filter((d) => d.ventoMax != null), (a, b) => b.ventoMax - a.ventoMax).map((d) => f(d, 'ventoMax')),
    sensacaoMaisAlta: top(dias.filter((d) => d.sensMax != null), (a, b) => b.sensMax - a.sensMax).map((d) => f(d, 'sensMax')),
  };
}

function analisarCidade(slug, am) {
  const dias = diario(am);
  const completos = dias.filter((d) => d.completo).length;
  const mediaDia = dias.length ? am.length / dias.length : 0;
  return {
    qualidade: {
      amostras: am.length, dias: dias.length, diasCompletos: completos, mediaLeiturasPorDia: r1(mediaDia),
      aviso: dias.length && mediaDia < MIN_AMOSTRAS_DIA
        ? `Poucas leituras por dia (média ${r1(mediaDia)}). Amplitude térmica e picos podem estar subestimados.` : null,
    },
    resumo: resumo(am, dias), diario: dias, mensal: mensal(am, dias), perfilHorario: perfilHorario(am),
    anomalias: detectarAnomalias(slug, am, dias), rankings: rankings(dias),
  };
}

function analisarPeriodo(amostras) {
  const g = porCidade(amostras), cidades = {};
  for (const slug of ['camacari', 'vitoria-da-conquista']) cidades[slug] = analisarCidade(slug, g[slug] || []);
  return { cidades };
}

// ---------- comparativo de microclimas ----------
function compararMicroclimas(analise, litoral, planalto) {
  const a = analise.cidades[litoral.slug], b = analise.cidades[planalto.slug];
  const d = (k) => (a.resumo[k] != null && b.resumo[k] != null ? r1(b.resumo[k] - a.resumo[k]) : null);
  const dAlt = planalto.altitudeM - litoral.altitudeM;
  return {
    delta: { tempMedia: d('tempMedia'), tempMax: d('tempMax'), tempMin: d('tempMin'), amplitudeMedia: d('amplitudeMedia'), umidMedia: d('umidMedia'), ventoMedio: d('ventoMedio'), sensMedia: d('sensMedia') },
    gradiente: { diferencaAltitudeM: dAlt, esperadoC: r1(-(dAlt / 1000) * 6.5), observadoC: d('tempMedia'), referencia: 'Gradiente térmico padrão da atmosfera: 6,5 °C a cada 1000 m' },
  };
}

// ---------- sazonal ----------
function regressao(ys) { // inclinação (por mês) de mínimos quadrados sobre pontos não nulos
  const pts = ys.map((y, i) => [i, y]).filter(([, y]) => y != null);
  if (pts.length < 3) return null;
  const n = pts.length, sx = pts.reduce((s, p) => s + p[0], 0), sy = pts.reduce((s, p) => s + p[1], 0);
  const sxy = pts.reduce((s, p) => s + p[0] * p[1], 0), sxx = pts.reduce((s, p) => s + p[0] ** 2, 0);
  const den = n * sxx - sx ** 2;
  return den ? r1((n * sxy - sx * sy) / den) : null;
}

function sazonalCidade(am, ano, ultimoMes, plantasMes) {
  const dias = diario(am), m = mensal(am, dias), por = new Map(m.map((x) => [x.mes, x]));
  let somaT = 0, nT = 0, floraAc = 0;
  const g = agrupar(am, (a) => a.mes);
  const serie = Array.from({ length: 12 }, (_, i) => {
    const mes = i + 1, x = por.get(mes);
    if (g.get(mes)) { for (const a of g.get(mes)) { somaT += a.temp; nT++; } }
    floraAc += plantasMes[mes] || 0;
    return {
      mes, nome: MESES[i], estacao: ESTACOES[i], futuro: mes > ultimoMes,
      media: x?.media ?? null, max: x?.max ?? null, min: x?.min ?? null, amplitudeAbsoluta: x?.amplitudeAbsoluta ?? null,
      amplitudeDiariaMedia: x?.amplitudeDiariaMedia ?? null, umid: x?.umid ?? null, vento: x?.vento ?? null, sens: x?.sens ?? null, n: x?.n ?? 0,
      mediaAcumulada: mes <= ultimoMes && nT ? r1(somaT / nT) : null,
      flora: plantasMes[mes] || 0, floraAcumulada: mes <= ultimoMes ? floraAc : null,
    };
  });
  // últimos 30 dias vs 30 anteriores (tendência recente)
  let recente = null;
  if (am.length) {
    const fim = am[am.length - 1].ts, t30 = fim - 30 * 24 * HORA_MS, t60 = fim - 60 * 24 * HORA_MS;
    const a = am.filter((x) => x.ts > t30).map((x) => x.temp), b = am.filter((x) => x.ts > t60 && x.ts <= t30).map((x) => x.temp);
    if (a.length && b.length) recente = { ultimos30: r1(media(a)), anteriores30: r1(media(b)), variacao: r1(media(a) - media(b)) };
  }
  return { serie, tendencia: { inclinacaoMensalC: regressao(serie.map((s) => s.media)), recente } };
}

// ---------- cruzamento flora × clima ----------
function maisProximo(arr, ts) { // arr ordenado por ts
  let lo = 0, hi = arr.length - 1;
  if (hi < 0) return null;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].ts < ts) lo = mid + 1; else hi = mid; }
  const c = [arr[lo], arr[lo - 1]].filter(Boolean);
  return c.reduce((m, x) => (Math.abs(x.ts - ts) < Math.abs(m.ts - ts) ? x : m));
}

function anexarClima(plantas, amostras, toleranciaMin = 120) {
  const g = porCidade(amostras);
  return plantas.map((p) => {
    const c = resolverCidade(p.cidade), dt = parseDataHora(p.created_at);
    const am = c && dt ? maisProximo(g[c.slug] || [], dt.ts) : null;
    if (!am || Math.abs(am.ts - dt.ts) > toleranciaMin * 60000) return { ...p, cidadeSlug: c?.slug, clima: null };
    return { ...p, cidadeSlug: c.slug, clima: {
      temperatura: am.temp, umidade: am.umid, vento: am.vento, sensacao: am.sens, sensacaoClasse: classificarSensacao(am.sens),
      condicao: am.clima, leitura: formatTs(am.ts), diferencaMin: Math.round(Math.abs(am.ts - dt.ts) / 60000),
    } };
  });
}

module.exports = {
  MESES, sensacaoTermica, classificarSensacao, parseDataHora, formatTs, prepararAmostras, leituraValida, porCidade,
  diario, mensal, perfilHorario, resumo, detectarAnomalias, rankings, analisarCidade, analisarPeriodo,
  compararMicroclimas, sazonalCidade, anexarClima, maisProximo, regressao, mediana, media,
};
