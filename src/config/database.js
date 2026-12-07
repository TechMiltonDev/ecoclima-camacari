// config/database.js — pool MySQL/TiDB otimizado para serverless (Vercel)
const mysql = require('mysql2/promise');

function criarPool() {
  const ca = process.env.TIDB_CA_CERT ? process.env.TIDB_CA_CERT.replace(/\\n/g, '\n') : undefined;
  return mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: { ...(ca ? { ca } : {}), minVersion: 'TLSv1.2', rejectUnauthorized: true },
    waitForConnections: true,
    // Cada instância serverless tem seu próprio pool: poucas conexões evitam esgotar o TiDB.
    connectionLimit: Number(process.env.DB_POOL_SIZE || 3),
    maxIdle: 3,
    idleTimeout: 30000,
    queueLimit: 0,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    // Datas como texto "YYYY-MM-DD HH:mm:ss", sem conversão de fuso (created_at já é horário de Brasília).
    timezone: 'Z',
    dateStrings: true,
  });
}

// Reaproveita o pool entre invocações "quentes" da mesma instância.
module.exports = globalThis.__ecoclimaPool || (globalThis.__ecoclimaPool = criarPool());
