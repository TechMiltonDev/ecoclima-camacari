// Migrações aditivas e idempotentes: só ADICIONAM colunas/índices que faltam; nunca alteram nem apagam dados.
const db = require('../config/database');

const ignorar = (e) => e && (e.errno === 1060 || e.errno === 1061); // coluna/índice já criado por outra instância

async function garantirColunas(tabela, colunas) {
  const [rows] = await db.query(
    'SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [tabela]);
  const tem = new Set(rows.map((r) => String(r.c).toLowerCase()));
  for (const [nome, ddl] of Object.entries(colunas)) {
    if (tem.has(nome)) continue;
    try { await db.query(`ALTER TABLE \`${tabela}\` ADD COLUMN \`${nome}\` ${ddl}`); } catch (e) { if (!ignorar(e)) throw e; }
  }
}

async function garantirIndice(tabela, nome, colunasSql) {
  const [rows] = await db.query(
    'SELECT 1 AS ok FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1', [tabela, nome]);
  if (rows.length) return;
  try { await db.query(`ALTER TABLE \`${tabela}\` ADD INDEX \`${nome}\` (${colunasSql})`); } catch (e) { if (!ignorar(e)) throw e; }
}

module.exports = { garantirColunas, garantirIndice };
