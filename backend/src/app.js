// Punto de entrada: carga la configuración, arranca el sondeo y el servidor HTTP.
require('dotenv').config();

const { loadConfig } = require('./config');
const { History } = require('./history');
const { Monitor } = require('./monitor');
const { createApp } = require('./server');

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(`Configuration error: ${err.message}`);
  process.exit(1);
}

const history = new History(config.historyPoints);
const monitor = new Monitor(config);
monitor.subscribe(snapshot => history.add(snapshot));

const app = createApp({ monitor, history, config });

console.log(`Watching ${config.instances.map(i => `${i.name}${i.cluster ? ' (cluster)' : ''}`).join(', ')}`);
if (config.basicAuth) {
  console.log('Basic authentication enabled');
}

monitor.start();
const server = app.listen(config.port, () => {
  console.log(`Server running on port ${config.port}`);
});

// Docker envía SIGTERM al parar el contenedor
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);
  server.closeAllConnections?.(); // cierra los streams abiertos
  server.close(() => {
    monitor.stop().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
