// models/PlantaRegistro.js — Guia Botânico Colaborativo (só guarda URLs do ImgBB, nunca arquivos)
const db = require('../config/database');
const { agoraBr } = require('../utils/helpers');
const { haversineKm } = require('../config/cidades');
const { garantirColunas, garantirIndice } = require('./schema');

const STATUS = ['pendente', 'validada', 'rejeitada'];

class PlantaRegistro {
  static tableName = 'plantas_registros';

  static async createTable() {
    await db.query(`
      CREATE TABLE IF NOT EXISTS ${this.tableName} (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        cidade VARCHAR(255) NOT NULL,
        nome_popular VARCHAR(120) NULL,
        descricao TEXT,
        latitude DECIMAL(10,7) NOT NULL,
        longitude DECIMAL(10,7) NOT NULL,
        precisao_m INT NULL,
        imagem_url VARCHAR(500) NOT NULL,
        thumb_url VARCHAR(500) NULL,
        visivel TINYINT(1) NOT NULL DEFAULT 1,
        status VARCHAR(12) NOT NULL DEFAULT 'pendente',
        nome_cientifico VARCHAR(160) NULL,
        validado_por INT NULL,
        validado_em DATETIME NULL,
        motivo_rejeicao VARCHAR(300) NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_planta_cidade_data (cidade, created_at),
        INDEX idx_planta_user (user_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Bancos criados na versão anterior: adiciona as colunas de validação (registros antigos entram como 'pendente').
    await garantirColunas(this.tableName, {
      status: "VARCHAR(12) NOT NULL DEFAULT 'pendente'",
      nome_cientifico: 'VARCHAR(160) NULL',
      validado_por: 'INT NULL',
      validado_em: 'DATETIME NULL',
      motivo_rejeicao: 'VARCHAR(300) NULL',
    });
    await garantirIndice(this.tableName, 'idx_planta_status', '`status`, `created_at`');
    console.log(`✅ Tabela '${this.tableName}' verificada/criada.`);
  }

  static async buscarPorId(id) {
    const [rows] = await db.query(`SELECT * FROM ${this.tableName} WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  }

  // Revisão por validador/admin: pode corrigir nome e descrição ao aprovar, ou rejeitar com motivo.
  static async validar(id, { status, validadoPor, nomePopular, nomeCientifico, descricao, motivo }) {
    const [r] = await db.query(
      `UPDATE ${this.tableName} SET status = ?, validado_por = ?, validado_em = ?, motivo_rejeicao = ?,
         nome_popular = ?, nome_cientifico = ?, descricao = ? WHERE id = ?`,
      [status, validadoPor, agoraBr().datetime, status === 'rejeitada' ? motivo : null,
        nomePopular || null, nomeCientifico || null, descricao || null, id]);
    return r.affectedRows > 0;
  }

  static async contarPorStatus() {
    const [rows] = await db.query(`SELECT status, COUNT(*) AS total FROM ${this.tableName} WHERE visivel = 1 GROUP BY status`);
    const o = { pendente: 0, validada: 0, rejeitada: 0 };
    rows.forEach((r) => { o[r.status] = +r.total; });
    return o;
  }

  static async removerPorId(id) {
    const [r] = await db.query(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
    return r.affectedRows > 0;
  }

  static async criar(d) {
    const [r] = await db.query(
      `INSERT INTO ${this.tableName}
        (user_id, cidade, nome_popular, descricao, latitude, longitude, precisao_m, imagem_url, thumb_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [d.userId, d.cidade, d.nomePopular || null, d.descricao || null, d.latitude, d.longitude,
        d.precisaoM ?? null, d.imagemUrl, d.thumbUrl || null, agoraBr().datetime],
    );
    return r.insertId;
  }

  /**
   * Lista registros. Opções: cidade (dbNome), limite, ano, proximidade {lat,lng,raioKm}.
   * Com proximidade, filtra por caixa no SQL e refina por Haversine, ordenando por distância.
   */
  static async listar({ cidade, limite = 200, ano, proximidade, status, autorId } = {}) {
    // status: undefined → só 'validada' (padrão público) | null → todos | 'pendente' | ['a','b']
    const st = status === undefined ? ['validada'] : status === null ? null : [].concat(status).filter((x) => STATUS.includes(x));
    const w = ['p.visivel = 1'];
    const a = [];
    if (st) { w.push(`p.status IN (${st.map(() => '?').join(',') || "''"})`); a.push(...st); }
    if (autorId) { w.push('p.user_id = ?'); a.push(autorId); }
    if (cidade) { w.push('p.cidade = ?'); a.push(cidade); }
    if (ano) { w.push('p.created_at >= ? AND p.created_at < ?'); a.push(`${ano}-01-01 00:00:00`, `${+ano + 1}-01-01 00:00:00`); }
    if (proximidade) {
      const { lat, lng, raioKm } = proximidade;
      const dLat = raioKm / 111.32;
      const dLng = raioKm / (111.32 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
      w.push('p.latitude BETWEEN ? AND ? AND p.longitude BETWEEN ? AND ?');
      a.push(lat - dLat, lat + dLat, lng - dLng, lng + dLng);
    }
    limite = Math.min(Math.max(parseInt(limite, 10) || 200, 1), 1000);
    const [rows] = await db.query(
      `SELECT p.id, p.user_id, p.cidade, p.nome_popular, p.descricao, p.latitude, p.longitude,
              p.precisao_m, p.imagem_url, p.thumb_url, p.created_at, u.nome AS autor,
              p.status, p.nome_cientifico, p.validado_em, p.motivo_rejeicao, v.nome AS validador
       FROM ${this.tableName} p LEFT JOIN usuarios u ON u.id = p.user_id LEFT JOIN usuarios v ON v.id = p.validado_por
       WHERE ${w.join(' AND ')} ORDER BY p.created_at DESC LIMIT ?`,
      [...a, limite],
    );
    let out = rows.map((r) => ({
      ...r,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      autor: r.autor ? String(r.autor).split(' ')[0] : 'Colaborador', // só o primeiro nome (privacidade)
      validador: r.validador ? String(r.validador).split(' ')[0] : null,
    }));
    if (proximidade) {
      out = out
        .map((r) => ({ ...r, distancia_km: +haversineKm(proximidade.lat, proximidade.lng, r.latitude, r.longitude).toFixed(2) }))
        .filter((r) => r.distancia_km <= proximidade.raioKm)
        .sort((x, y) => x.distancia_km - y.distancia_km);
    }
    return out;
  }

  static async contarPorMes(ano) {
    const [rows] = await db.query(
      `SELECT cidade, MONTH(created_at) AS mes, COUNT(*) AS total FROM ${this.tableName}
       WHERE visivel = 1 AND status = 'validada' AND created_at >= ? AND created_at < ? GROUP BY cidade, MONTH(created_at)`,
      [`${ano}-01-01 00:00:00`, `${+ano + 1}-01-01 00:00:00`],
    );
    return rows.map((r) => ({ cidade: r.cidade, mes: +r.mes, total: +r.total }));
  }

  static async contarRecentesPorUsuario(userId, desde) {
    const [rows] = await db.query(
      `SELECT COUNT(*) AS total FROM ${this.tableName} WHERE user_id = ? AND created_at >= ?`,
      [userId, desde],
    );
    return +rows[0].total;
  }

  static async remover(id, userId) {
    const [r] = await db.query(`DELETE FROM ${this.tableName} WHERE id = ? AND user_id = ?`, [id, userId]);
    return r.affectedRows > 0;
  }
}

PlantaRegistro.STATUS = STATUS;
module.exports = PlantaRegistro;
