// Sondea todas las instancias de Redis configuradas con una sola consulta por nodo
// y reparte el resultado a quien esté suscrito (navegadores, histórico).
const { createClient: defaultCreateClient } = require('redis');
const {
  WATCHER_CLIENT_NAME,
  parseClientList,
  parseClusterNodes,
  summarizeClients,
} = require('./connections');

// Cada cuánto se vuelve a leer la topología de un cluster.
const CLUSTER_REFRESH_MS = 30000;
// Cuánto se espera a que un cliente recién creado o reconectando esté listo.
const READY_TIMEOUT_MS = 3000;

// Último error de conexión de cada cliente, para explicar por qué no está disponible.
const lastErrors = new WeakMap();

function waitUntilReady(client) {
  if (client.isReady) return Promise.resolve();
  // Un cliente que ya ha fallado se da por caído enseguida, para no retrasar
  // el sondeo de las demás instancias; solo se espera en la primera conexión.
  if (lastErrors.has(client)) {
    return Promise.reject(new Error(`Not connected to Redis: ${lastErrors.get(client)}`));
  }
  let onReady;
  return withTimeout(
    new Promise(resolve => {
      onReady = resolve;
      client.once('ready', onReady);
    }),
    READY_TIMEOUT_MS,
    `Not connected to Redis${lastErrors.has(client) ? `: ${lastErrors.get(client)}` : ''}`,
  ).finally(() => client.off('ready', onReady));
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function nodeUrl(seedUrl, host, port) {
  const scheme = seedUrl.startsWith('rediss://') ? 'rediss' : 'redis';
  const formattedHost = host.includes(':') ? `[${host}]` : host;
  return `${scheme}://${formattedHost}:${port}`;
}

class Monitor {
  constructor(config, { createClient = defaultCreateClient, logger = console } = {}) {
    this.config = config;
    this.createClient = createClient;
    this.logger = logger;
    this.listeners = new Set();
    this.timer = null;
    this.polling = false;
    this.instances = config.instances.map(instance => ({
      config: instance,
      seed: null,
      nodes: new Map(), // "host:port" -> cliente, solo en clusters
      nodesRefreshedAt: 0,
    }));
    this.snapshot = {
      timestamp: null,
      settings: this.settings(),
      instances: config.instances.map(instance => ({
        name: instance.name,
        cluster: instance.cluster,
        nodes: 0,
        error: 'Waiting for first poll',
        connections: {},
      })),
    };
  }

  settings() {
    const { pollIntervalMs, idleThresholdSeconds, groupBy } = this.config;
    return { pollIntervalMs, idleThresholdSeconds, groupBy };
  }

  newClient(instanceConfig, url) {
    const client = this.createClient({
      url,
      username: instanceConfig.username,
      password: instanceConfig.password,
      name: WATCHER_CLIENT_NAME,
      // Si Redis no está disponible, fallar en el momento en vez de encolar comandos
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 5000,
        reconnectStrategy: retries => Math.min(retries * 500, 5000),
      },
    });
    client.on('ready', () => lastErrors.delete(client));
    client.on('error', err => {
      lastErrors.set(client, err.message);
      this.logger.error(`[${instanceConfig.name}] Redis error (${url.replace(/\/\/.*@/, '//***@')}): ${err.message}`);
    });
    client.connect().catch(() => {
      // El error ya se registra en el listener; el cliente sigue reintentando.
    });
    return client;
  }

  async start() {
    for (const instance of this.instances) {
      instance.seed = this.newClient(instance.config, instance.config.url);
    }
    await this.poll();
    this.timer = setInterval(() => this.poll(), this.config.pollIntervalMs);
  }

  async stop() {
    clearInterval(this.timer);
    const clients = this.instances.flatMap(instance => [instance.seed, ...instance.nodes.values()]);
    await Promise.allSettled(clients.filter(Boolean).map(client => client.disconnect()));
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async refreshClusterNodes(instance) {
    const now = Date.now();
    if (instance.nodes.size > 0 && now - instance.nodesRefreshedAt < CLUSTER_REFRESH_MS) {
      return;
    }
    await waitUntilReady(instance.seed);
    const raw = await instance.seed.sendCommand(['CLUSTER', 'NODES']);
    const nodes = parseClusterNodes(raw);
    const seen = new Set();
    for (const { host, port } of nodes) {
      const key = `${host}:${port}`;
      seen.add(key);
      if (!instance.nodes.has(key)) {
        instance.nodes.set(key, this.newClient(instance.config, nodeUrl(instance.config.url, host, port)));
      }
    }
    for (const [key, client] of instance.nodes) {
      if (!seen.has(key)) {
        instance.nodes.delete(key);
        client.disconnect().catch(() => {});
      }
    }
    instance.nodesRefreshedAt = now;
  }

  async pollInstance(instance) {
    const { name, cluster } = instance.config;
    try {
      let targets = [instance.seed];
      if (cluster) {
        await this.refreshClusterNodes(instance);
        targets = [...instance.nodes.values()];
      }
      await Promise.all(targets.map(waitUntilReady));
      const timeoutMs = Math.max(this.config.pollIntervalMs, 5000);
      const results = await withTimeout(
        Promise.all(targets.map(client => client.sendCommand(['CLIENT', 'LIST']))),
        timeoutMs,
        `CLIENT LIST timed out after ${timeoutMs} ms`,
      );
      const clients = results.flatMap(parseClientList);
      return {
        name,
        cluster,
        nodes: targets.length,
        error: null,
        connections: summarizeClients(clients, this.config),
      };
    } catch (err) {
      if (cluster) {
        instance.nodesRefreshedAt = 0; // volver a leer la topología en el siguiente sondeo
      }
      return { name, cluster, nodes: 0, error: err.message, connections: {} };
    }
  }

  async poll() {
    if (this.polling) return; // evita solapar consultas si Redis va lento
    this.polling = true;
    try {
      const instances = await Promise.all(this.instances.map(instance => this.pollInstance(instance)));
      this.snapshot = { timestamp: Date.now(), settings: this.settings(), instances };
    } finally {
      this.polling = false;
    }
    for (const listener of this.listeners) {
      try {
        listener(this.snapshot);
      } catch (err) {
        this.logger.error('Snapshot listener failed:', err);
      }
    }
  }
}

module.exports = { Monitor };
