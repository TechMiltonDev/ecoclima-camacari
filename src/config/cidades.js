// Configuração central das cidades monitoradas.
// `dbNome` é o nome gravado em previsoes_historicas.cidade e plantas_registros.cidade.
const CIDADES = [
  {
    slug: 'camacari',
    nome: 'Camaçari',
    uf: 'BA',
    dbNome: 'Camacari-BA',
    climatempoId: 892, // id da cidade em climatempo.com.br/previsao-do-tempo/agora/cidade/<id>/...
    lat: -12.6996,
    lng: -38.3263,
    altitudeM: 36,
    perfil: 'Litoral (maritimidade, baixa altitude)',
    cor: '#10b981',
    raioKm: 40,
  },
  {
    slug: 'vitoria-da-conquista',
    nome: 'Vitória da Conquista',
    uf: 'BA',
    dbNome: 'Vitoria Da Conquista-BA',
    climatempoId: 59,
    lat: -14.8615,
    lng: -40.8442,
    altitudeM: 923,
    perfil: 'Planalto (altitude > 900 m)',
    cor: '#f59e0b',
    raioKm: 60,
  },
];

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Aceita slug, nome, nome do banco (com ou sem acento / "-BA").
function resolverCidade(entrada) {
  const n = norm(entrada);
  if (!n) return null;
  return (
    CIDADES.find(
      (c) => n === c.slug || n === norm(c.dbNome) || n === norm(c.nome) || n === norm(`${c.nome}-${c.uf}`),
    ) || null
  );
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Cidade monitorada mais próxima, desde que o ponto esteja dentro do raio aceito.
function detectarCidade(lat, lng) {
  let melhor = null;
  for (const c of CIDADES) {
    const d = haversineKm(lat, lng, c.lat, c.lng);
    if (d <= c.raioKm && (!melhor || d < melhor.d)) melhor = { c, d };
  }
  return melhor ? melhor.c : null;
}

const publico = () =>
  CIDADES.map(({ slug, nome, uf, dbNome, lat, lng, altitudeM, perfil, cor, raioKm }) => ({
    slug, nome, uf, dbNome, lat, lng, altitudeM, perfil, cor, raioKm,
  }));

module.exports = { CIDADES, resolverCidade, detectarCidade, haversineKm, publico, norm };
