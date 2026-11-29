const { expireWaiting } = require('./service');

function startQueueMaintenance(database) {
  let stopped = false;
  let timer;
  async function run() {
    try {
      await expireWaiting(database);
    } catch (error) {
      console.error('Falha ao encerrar lista de espera:', error.code || error.name);
    } finally {
      if (!stopped) {
        timer = setTimeout(run, 60000);
        timer.unref();
      }
    }
  }
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

module.exports = { startQueueMaintenance };
