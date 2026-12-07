const assert = require('assert');
const M = require('../src/services/metricas');

// dados sintéticos: 40 dias horários em duas cidades, com eventos plantados
function gerar(cidade, base, amp, ventoBase) {
  const rows = [];
  for (let d = 0; d < 40; d++) for (let h = 0; h < 24; h++) {
    const data = new Date(Date.UTC(2026, 3, 1 + d, h));
    let t = base + amp * Math.sin(((h - 9) / 24) * 2 * Math.PI) + (d % 3) * 0.2;
    let v = ventoBase + 4 * Math.sin((h / 24) * 2 * Math.PI) + (h % 2);
    if (cidade === 'Camacari-BA' && d === 20 && h === 14) t += 7;          // dia muito quente
    if (cidade === 'Camacari-BA' && d === 25 && h === 16) v += 40;         // rajada
    if (cidade === 'Camacari-BA' && d === 30 && h === 17) t -= 9;          // queda brusca
    rows.push({ cidade, created_at: data.toISOString().slice(0, 19).replace('T', ' '),
      temperatura: String(Math.round(t * 10) / 10), umidade_valor: '75%', ventos_valor: `${Math.round(v)}km/h`, raio_uv_valor: '5', clima: 'Sol' });
  }
  return rows;
}
const am = M.prepararAmostras([...gerar('Camacari-BA', 28, 3, 15), ...gerar('Vitoria Da Conquista-BA', 21, 6, 10)]);
assert.strictEqual(am.length, 40 * 24 * 2);
const r = M.analisarPeriodo(am);
const c = r.cidades.camacari, v = r.cidades['vitoria-da-conquista'];
assert(c.resumo.amplitudeMedia > 5 && c.resumo.amplitudeMedia < 8, 'amp camacari ' + c.resumo.amplitudeMedia);
assert(v.resumo.amplitudeMedia > c.resumo.amplitudeMedia, 'VdC deve ter maior amplitude');
const tipos = c.anomalias.map((a) => a.tipo);
['dia_quente', 'vento_atipico', 'queda_brusca'].forEach((t) => assert(tipos.includes(t), 'faltou ' + t + ' -> ' + tipos));
assert.strictEqual(c.rankings.maisQuentes[0].data, '2026-04-21');
assert.strictEqual(c.qualidade.aviso, null);
// sensação térmica: mais vento => menos sensação; mais umidade => mais sensação
assert(M.sensacaoTermica(30, 20, 70) < M.sensacaoTermica(30, 0, 70));
assert(M.sensacaoTermica(30, 5, 90) > M.sensacaoTermica(30, 5, 40));
assert.strictEqual(M.sensacaoTermica(30, 14.4, 70), 33);
// comparativo
const comp = M.compararMicroclimas(r, { slug: 'camacari', altitudeM: 36 }, { slug: 'vitoria-da-conquista', altitudeM: 923 });
assert(comp.delta.tempMedia < -5); assert.strictEqual(comp.gradiente.esperadoC, -5.8);
// sazonal + flora
const s = M.sazonalCidade(am.filter((a) => a.cidade === 'camacari'), 2026, 5, { 4: 3, 5: 2 });
assert.strictEqual(s.serie[3].floraAcumulada, 3); assert.strictEqual(s.serie[4].floraAcumulada, 5);
assert.strictEqual(s.serie[0].media, null);
const pl = M.anexarClima([{ id: 1, cidade: 'Camacari-BA', created_at: '2026-04-10 14:20:00' }, { id: 2, cidade: 'Camacari-BA', created_at: '2026-01-10 14:20:00' }], am);
assert(pl[0].clima && pl[0].clima.diferencaMin <= 30); assert.strictEqual(pl[1].clima, null);
// poucos dados por dia -> aviso
const raro = M.prepararAmostras(gerar('Camacari-BA', 28, 3, 15).filter((x) => x.created_at.endsWith('12:00:00')));
assert(M.analisarPeriodo(raro).cidades.camacari.qualidade.aviso);
// leituras com temperatura 0 são erro e não entram nos cálculos
const comZero = gerar('Camacari-BA', 28, 3, 15); comZero[5].temperatura = '0'; comZero[6].temperatura = '0°'; comZero[7].umidade_valor = '0%';
const amZ = M.prepararAmostras(comZero);
assert.strictEqual(amZ.length, 40 * 24 - 2); assert(amZ.every((a) => a.temp !== 0));
assert.strictEqual(amZ.find((a) => a.umid === 0), undefined);
assert.strictEqual(M.leituraValida({ temperatura: '0' }), false); assert.strictEqual(M.leituraValida({ temperatura: '27' }), true);
console.log('metricas OK |', c.anomalias.length, 'anomalias Camaçari |', 'amp', c.resumo.amplitudeMedia, v.resumo.amplitudeMedia);
