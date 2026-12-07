// utils/helpers.js
const getAttrSafe = ($element, attr) => {
  if (!$element || $element.length === 0) return '';
  const val = $element.attr(attr);
  return val ? val.trim() : '';
};

const getTextSafe = ($element) => {
  if (!$element || $element.length === 0) return '';
  const val = $element.text();
  return val ? val.trim() : '';
};

// Mantida por compatibilidade (campos de "relógio" no fuso de Brasília).
const getDateBr = () =>
  new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));

const fmtBr = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

// Data/hora de Brasília como texto, independente do fuso do servidor (Vercel roda em UTC).
function agoraBr(d = new Date()) {
  const p = Object.fromEntries(fmtBr.formatToParts(d).map((x) => [x.type, x.value]));
  const data = `${p.year}-${p.month}-${p.day}`;
  const hora = `${p.hour}:${p.minute}:${p.second}`;
  return { data, hora, datetime: `${data} ${hora}`, ano: +p.year, mes: +p.month, dia: +p.day };
}

// Primeiro número de um texto ("78%", "28 °C", "12,5km/h") ou null.
function numero(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

// Velocidade do vento em km/h (converte m/s e nós, se informado).
function velocidadeKmh(v) {
  const n = numero(v);
  if (n == null) return null;
  const t = String(v).toLowerCase();
  if (/m\s*\/\s*s/.test(t)) return n * 3.6;
  if (/\bkt|n[oó]s/.test(t)) return n * 1.852;
  return n;
}

// Aceita 'YYYY-MM-DD' ou 'YYYY-MM-DDTHH:mm[:ss]' e devolve 'YYYY-MM-DD HH:mm:ss' (ou null).
function normalizarDataHora(s, fimDoDia = false) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(s || '').trim());
  if (!m) return null;
  if (!m[2]) return `${m[1]} ${fimDoDia ? '23:59:59' : '00:00:00'}`;
  return `${m[1]} ${m[2]}:${m[3]}:${m[4] || '00'}`;
}

module.exports = { getAttrSafe, getTextSafe, getDateBr, agoraBr, numero, velocidadeKmh, normalizarDataHora };
