// Aplicación HTTP: interfaz estática, API REST, stream de eventos y health check.
const express = require('express');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_DIR = path.join(__dirname, '../public');

function safeEqual(a, b) {
  // Comparar resúmenes de igual longitud evita filtrar la longitud del secreto
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function basicAuth({ user, password }) {
  return (req, res, next) => {
    const [scheme, encoded] = (req.headers.authorization || '').split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString();
      const index = decoded.indexOf(':');
      if (index >= 0) {
        const userOk = safeEqual(decoded.slice(0, index), user);
        const passwordOk = safeEqual(decoded.slice(index + 1), password);
        if (userOk && passwordOk) return next();
      }
    }
    res.set('WWW-Authenticate', 'Basic realm="redis-watcher"');
    res.status(401).send('Authentication required');
  };
}

function createApp({ monitor, history, config }) {
  const app = express();
  app.disable('x-powered-by');

  const findInstance = (req, res) => {
    const { instances } = monitor.snapshot;
    const name = req.query.instance;
    const instance = name ? instances.find(i => i.name === name) : instances[0];
    if (!instance) {
      res.status(404).json({ error: `Unknown instance "${name}"` });
      return null;
    }
    return instance;
  };

  // Sin autenticación: lo usa el HEALTHCHECK de Docker y no expone datos de Redis.
  // Responde 200 mientras el proceso funciona; el estado de cada instancia va en el cuerpo.
  app.get('/health', (req, res) => {
    const { timestamp, instances } = monitor.snapshot;
    res.json({
      status: 'ok',
      lastPoll: timestamp,
      instances: instances.map(({ name, error }) => ({ name, ok: !error })),
    });
  });

  if (config.basicAuth) {
    app.use(basicAuth(config.basicAuth));
  }

  app.use(express.static(PUBLIC_DIR));

  app.get('/api/instances', (req, res) => {
    res.json(monitor.snapshot.instances.map(({ name, cluster }) => ({ name, cluster })));
  });

  app.get('/api/connections', (req, res) => {
    const instance = findInstance(req, res);
    if (!instance) return;
    if (instance.error) {
      return res.status(503).json({ error: instance.error });
    }
    res.json(instance.connections);
  });

  app.get('/api/history', (req, res) => {
    const instance = findInstance(req, res);
    if (!instance) return;
    const key = req.query.group;
    if (!key) {
      return res.status(400).json({ error: 'Missing "group" query parameter' });
    }
    res.json({
      pollIntervalMs: config.pollIntervalMs,
      maxPoints: config.historyPoints,
      points: history.series(instance.name, key),
    });
  });

  // Server-Sent Events: todos los navegadores reciben el mismo resultado del sondeo.
  app.get('/api/connections/stream', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // evita que nginx acumule los eventos
    });
    res.flushHeaders();
    res.write(`retry: ${config.pollIntervalMs}\n`);
    res.write(`data: ${JSON.stringify(monitor.snapshot)}\n\n`);

    const unsubscribe = monitor.subscribe(snapshot => {
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    });
    req.on('close', unsubscribe);
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Cualquier otra ruta sirve la interfaz
  app.get('*', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'), err => {
      if (err) res.status(404).send('Frontend not built');
    });
  });

  return app;
}

module.exports = { createApp };
