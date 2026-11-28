const config = require('./config');
const database = require('./db');
const { createApp } = require('./app');
const { startQueueMaintenance } = require('./microservices/inscricoes/maintenance');

const app = createApp({ database, config });

if (require.main === module) {
  const server = app.listen(config.port, () => {
    console.log(`Servidor disponível na porta ${config.port}.`);
  });
  const stopMaintenance = startQueueMaintenance(database);
  server.on('close', stopMaintenance);
}

module.exports = app;
