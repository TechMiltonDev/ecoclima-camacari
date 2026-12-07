// models/PrevisaoHistorica.js
const db = require('../config/database');
const { agoraBr } = require('../utils/helpers');
const { garantirColunas } = require('./schema');

class PrevisaoHistorica {
  static tableName = 'previsoes_historicas';

  // 🗄️ Cria a tabela própria do histórico
  static async createTable() {
    // models/PrevisaoHistorica.js - Dentro de createTable()
    const sql = `
  CREATE TABLE IF NOT EXISTS ${this.tableName} (
    id INT AUTO_INCREMENT PRIMARY KEY,
    cidade VARCHAR(255) NOT NULL,
    horario_registro TIME NOT NULL,
    temperatura VARCHAR(10),
    clima TEXT,
    link_clima VARCHAR(500),
    umidade_valor VARCHAR(10),
    raio_uv_valor VARCHAR(10),
    ventos_valor VARCHAR(10),
    created_at DATETIME NOT NULL,
    INDEX idx_cidade_created (cidade, created_at),
    INDEX idx_cidade_horario (cidade, horario_registro)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 AUTO_ID_CACHE=1;
`;

    await db.query(sql);
    // Bancos criados antes da coleta pelo Climatempo não têm esta coluna (só adiciona, nunca altera dados).
    await garantirColunas(this.tableName, { sensacao_termica_valor: 'VARCHAR(10) NULL' });
    console.log(`✅ Tabela '${this.tableName}' verificada/criada.`);
  }

  // 📥 Método independente para salvar histórico (recebe dados brutos)
  static async registrar(cidade, dados) {
    const { horario, temperatura, clima, linkClima, vento, umidade, sensacaoTermica, infoDia = [] } = dados;
    const doInfo = (t) => infoDia.find((item) => item.nome?.includes(t))?.valor;
    const createdAtBrasilia = agoraBr().datetime; // horário de Brasília, independente do fuso do servidor

    const sql = `
    INSERT INTO ${this.tableName} (
      cidade, horario_registro, temperatura, clima, link_clima,
      umidade_valor, raio_uv_valor, sensacao_termica_valor, ventos_valor, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

    const [result] = await db.query(sql, [
      cidade,
      horario,
      temperatura,
      clima,
      linkClima,
      umidade || doInfo('Umidade') || null,
      doInfo('RaioUV') || null,
      sensacaoTermica || null,
      vento || doInfo('Ventos') || null,
      createdAtBrasilia, // Enviando a data correta aqui
    ]);

    console.log(
      `📦 Histórico salvo: ${cidade} às ${horario} (ID: ${result.insertId})`,
    );
    return { id: result.insertId, cidade, horario };
  }

  // 📈 Leituras (colunas essenciais) de todas as cidades em um intervalo — base das análises
  static async listarAmostras(inicio, fim) {
    const [rows] = await db.query(
      `SELECT cidade, created_at, temperatura, clima, umidade_valor, raio_uv_valor, ventos_valor
       FROM ${this.tableName}
       WHERE created_at >= ? AND created_at <= ?
       ORDER BY created_at ASC`,
      [inicio, fim],
    );
    return rows;
  }

  // 🔍 Busca histórico de uma cidade (todos os registros)
  static async buscarPorCidade(cidade, limite = 100) {
    limite = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 5000);
    const sql = `
      SELECT * FROM ${this.tableName} 
      WHERE cidade = ? 
      ORDER BY created_at DESC 
      LIMIT ?
    `;
    const [rows] = await db.query(sql, [cidade, limite]);
    return rows;
  }

  // 🔍 Busca por período específico
  static async buscarPorPeriodo(cidade, dataInicio, dataFim) {
    const sql = `
      SELECT * FROM ${this.tableName} 
      WHERE cidade = ? 
      AND created_at BETWEEN ? AND ?
      ORDER BY created_at ASC
    `;
    const [rows] = await db.query(sql, [cidade, dataInicio, dataFim]);
    return rows;
  }

  // 📊 Conta quantos registros existem para uma cidade
  static async contarPorCidade(cidade) {
    const [rows] = await db.query(
      `SELECT COUNT(*) as total FROM ${this.tableName} WHERE cidade = ?`,
      [cidade],
    );
    return rows[0].total;
  }
}

module.exports = PrevisaoHistorica;
