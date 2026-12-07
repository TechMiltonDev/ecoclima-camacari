// models/Users.js — usuários autenticados por link enviado ao e-mail, com papéis (usuario | validador | admin)
const db = require('../config/database');
const { agoraBr } = require('../utils/helpers');
const { garantirColunas } = require('./schema');

const PAPEIS = ['usuario', 'validador', 'admin'];
const emailsAdmin = () => (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

class Users {
  static tableName = 'usuarios';
  static PAPEIS = PAPEIS;

  static async createTable() {
    await db.query(`
      CREATE TABLE IF NOT EXISTS ${this.tableName} (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nome VARCHAR(255) NOT NULL,
        email VARCHAR(254) NOT NULL,
        senha VARCHAR(128),
        assinou TINYINT(1) DEFAULT 0,
        created_at DATETIME NOT NULL,
        INDEX idx_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    // Colunas novas (papéis). Em bancos antigos são só adicionadas; `senha` fica sem uso.
    await garantirColunas(this.tableName, {
      papel: "VARCHAR(20) NOT NULL DEFAULT 'usuario'",
      ativo: 'TINYINT(1) NOT NULL DEFAULT 1',
      ultimo_login: 'DATETIME NULL',
    });
    console.log(`✅ Tabela '${this.tableName}' verificada/criada.`);
  }

  static async buscarPorId(id) {
    const [rows] = await db.query(`SELECT * FROM ${this.tableName} WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  }
  static async buscarUsuarioPorEmail(email) {
    const [rows] = await db.query(`SELECT * FROM ${this.tableName} WHERE LOWER(email) = ? ORDER BY id LIMIT 1`, [String(email).trim().toLowerCase()]);
    return rows[0] || null;
  }

  /**
   * Login/cadastro por link de e-mail (o e-mail foi provado ao abrir o link). Ordem: e-mail existente
   * (conta antiga ou pré-cadastrada pelo admin) → cria. E-mails em ADMIN_EMAILS viram administradores.
   */
  static async loginEmail({ email, nome }) {
    email = String(email).trim().toLowerCase();
    const agora = agoraBr().datetime;
    const ehAdmin = emailsAdmin().includes(email);
    const u = await this.buscarUsuarioPorEmail(email);
    if (!u) {
      const [r] = await db.query(
        `INSERT INTO ${this.tableName} (nome, email, assinou, papel, ativo, ultimo_login, created_at)
         VALUES (?, ?, 0, ?, 1, ?, ?)`,
        [String(nome || '').trim() || email.split('@')[0], email, ehAdmin ? 'admin' : 'usuario', agora, agora]);
      return this.buscarPorId(r.insertId);
    }
    await db.query(`UPDATE ${this.tableName} SET papel = ?, ultimo_login = ? WHERE id = ?`, [ehAdmin ? 'admin' : u.papel || 'usuario', agora, u.id]);
    return this.buscarPorId(u.id);
  }

  // Admin cadastra previamente um e-mail com papel; a pessoa entra depois pelo link enviado a ele.
  static async preCadastrar({ nome, email, papel }) {
    email = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) { const e = new Error('E-mail inválido.'); e.status = 400; throw e; }
    if (!PAPEIS.includes(papel)) { const e = new Error('Papel inválido.'); e.status = 400; throw e; }
    if (await this.buscarUsuarioPorEmail(email)) { const e = new Error('Este e-mail já está cadastrado. Altere o papel na tabela.'); e.status = 409; throw e; }
    const [r] = await db.query(
      `INSERT INTO ${this.tableName} (nome, email, assinou, papel, ativo, created_at) VALUES (?, ?, 0, ?, 1, ?)`,
      [String(nome || '').trim().slice(0, 255) || email.split('@')[0], email, papel, agoraBr().datetime]);
    return r.insertId;
  }

  static async atualizar(id, { papel, ativo }) {
    const sets = [], a = [];
    if (papel !== undefined) { if (!PAPEIS.includes(papel)) { const e = new Error('Papel inválido.'); e.status = 400; throw e; } sets.push('papel = ?'); a.push(papel); }
    if (ativo !== undefined) { sets.push('ativo = ?'); a.push(ativo ? 1 : 0); }
    if (!sets.length) return false;
    const [r] = await db.query(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`, [...a, id]);
    return r.affectedRows > 0;
  }

  static async listarComEstatisticas() {
    const [rows] = await db.query(
      `SELECT u.id, u.nome, u.email, u.papel, u.ativo, (u.ultimo_login IS NOT NULL) AS vinculado, u.ultimo_login, u.created_at,
        (SELECT COUNT(*) FROM plantas_registros p WHERE p.user_id = u.id) AS envios,
        (SELECT COUNT(*) FROM plantas_registros p WHERE p.validado_por = u.id) AS validacoes
       FROM ${this.tableName} u ORDER BY FIELD(u.papel, 'admin', 'validador', 'usuario'), u.nome`);
    return rows.map((r) => ({ ...r, ativo: !!r.ativo, vinculado: !!r.vinculado, envios: +r.envios, validacoes: +r.validacoes }));
  }

  static async atualizarAssinatura(id, status) {
    const [r] = await db.query(`UPDATE ${this.tableName} SET assinou = ? WHERE id = ?`, [status, id]);
    if (!r.affectedRows) throw new Error('Usuário não encontrado.');
    return { sucesso: true, id, novoStatus: status };
  }
  static async contarAssinantes() {
    const [rows] = await db.query(`SELECT COUNT(*) AS total FROM ${this.tableName} WHERE assinou = 1`);
    return rows[0].total;
  }
}

module.exports = Users;
