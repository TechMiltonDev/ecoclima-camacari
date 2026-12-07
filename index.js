// Entrada única: na Vercel o Express é exportado como função serverless; localmente sobe um servidor.
const app = require('./src/app');

if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`🚀 EcoClima em http://localhost:${PORT}`));
}

module.exports = app;
