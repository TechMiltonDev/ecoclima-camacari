// models/index.js
const PrevisaoHistorica = require('./PrevisaoHistorica');
const Users = require('./Users');
const PlantaRegistro = require('./PlantaRegistro');

let pronto = null;

// Cria as tabelas uma única vez por instância (cold start). Desligue com DB_AUTO_MIGRATE=false após o 1º deploy.
function initializeModels() {
  if (process.env.DB_AUTO_MIGRATE === 'false') return Promise.resolve();
  if (!pronto) {
    pronto = (async () => {
      await Users.createTable();
      await PrevisaoHistorica.createTable();
      await PlantaRegistro.createTable();
    })().catch((e) => { pronto = null; throw e; }); // permite nova tentativa na próxima requisição
  }
  return pronto;
}

module.exports = { PrevisaoHistorica, Users, PlantaRegistro, initializeModels };
