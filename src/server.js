const app = require('./app');
const config = require('./config');
const logger = require('./logger');
const { pool } = require('./db');

const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'API listening');
});

let shuttingDown = false;

// Docker sends SIGTERM on stop: finish in-flight requests, then release db connections.
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');

  server.close(async () => {
    try {
      await pool.end();
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
