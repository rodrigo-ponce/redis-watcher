// Carga la configuración desde variables de entorno y, opcionalmente, un archivo JSON.
const fs = require('fs');

const GROUP_BY_OPTIONS = ['name', 'ip', 'user'];

function intFrom(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer, got "${value}"`);
  }
  return parsed;
}

function boolFrom(value) {
  return ['1', 'true', 'yes'].includes(String(value).toLowerCase());
}

/**
 * Normaliza una instancia del archivo de configuración. Acepta `url`
 * (redis:// o rediss:// para TLS) o `host` + `port` + `tls`.
 */
function normalizeInstance(raw, index) {
  const name = raw.name || (index === 0 ? 'default' : `instance-${index + 1}`);
  let url = raw.url;
  if (!url) {
    if (!raw.host) {
      throw new Error(`Redis instance "${name}" needs "url" or "host"`);
    }
    const scheme = raw.tls ? 'rediss' : 'redis';
    url = `${scheme}://${raw.host}:${raw.port || 6379}`;
  }
  if (!/^rediss?:\/\//.test(url)) {
    throw new Error(`Redis instance "${name}" has an invalid url: must start with redis:// or rediss://`);
  }
  return {
    name,
    url,
    username: raw.username || undefined,
    password: raw.password || undefined,
    cluster: Boolean(raw.cluster),
  };
}

/**
 * Lee las instancias de Redis. Prioridad:
 * 1. REDIS_URL (una sola instancia).
 * 2. El archivo REDIS_CONFIG_PATH, con el formato antiguo
 *    ({ REDIS_HOST, REDIS_PORT, REDIS_PASSWORD }) o con { instances: [...] }.
 * REDIS_PASSWORD / REDIS_USERNAME sustituyen a las credenciales del archivo
 * cuando solo hay una instancia, para no tener que guardarlas en disco.
 */
function loadInstances(env, readFile) {
  let instances;

  if (env.REDIS_URL) {
    instances = [normalizeInstance({
      name: env.REDIS_NAME,
      url: env.REDIS_URL,
      cluster: boolFrom(env.REDIS_CLUSTER),
    }, 0)];
  } else {
    const configPath = env.REDIS_CONFIG_PATH || './redis-config.json';
    let file;
    try {
      file = JSON.parse(readFile(configPath));
    } catch (err) {
      throw new Error(`Could not read Redis config from ${configPath}: ${err.message}. Set REDIS_URL or REDIS_CONFIG_PATH.`);
    }

    if (Array.isArray(file.instances)) {
      if (file.instances.length === 0) {
        throw new Error(`${configPath} has an empty "instances" list`);
      }
      instances = file.instances.map(normalizeInstance);
    } else {
      instances = [normalizeInstance({
        name: file.REDIS_NAME,
        host: file.REDIS_HOST,
        port: file.REDIS_PORT,
        password: file.REDIS_PASSWORD,
        tls: file.REDIS_TLS || boolFrom(env.REDIS_TLS),
        cluster: file.REDIS_CLUSTER || boolFrom(env.REDIS_CLUSTER),
      }, 0)];
    }
  }

  if (instances.length === 1) {
    if (env.REDIS_PASSWORD) instances[0].password = env.REDIS_PASSWORD;
    if (env.REDIS_USERNAME) instances[0].username = env.REDIS_USERNAME;
  }

  const names = new Set();
  for (const instance of instances) {
    if (names.has(instance.name)) {
      throw new Error(`Duplicate Redis instance name "${instance.name}"`);
    }
    names.add(instance.name);
  }
  return instances;
}

function loadConfig(env = process.env, readFile = path => fs.readFileSync(path, 'utf8')) {
  const groupBy = (env.GROUP_BY || 'name').toLowerCase();
  if (!GROUP_BY_OPTIONS.includes(groupBy)) {
    throw new Error(`GROUP_BY must be one of ${GROUP_BY_OPTIONS.join(', ')}, got "${env.GROUP_BY}"`);
  }

  const pollIntervalMs = intFrom(env.POLL_INTERVAL_MS, 2000, 'POLL_INTERVAL_MS');
  const historySeconds = intFrom(env.HISTORY_SECONDS, 3600, 'HISTORY_SECONDS');

  const basicAuthUser = env.BASIC_AUTH_USER;
  const basicAuthPassword = env.BASIC_AUTH_PASSWORD;
  if (Boolean(basicAuthUser) !== Boolean(basicAuthPassword)) {
    throw new Error('Set both BASIC_AUTH_USER and BASIC_AUTH_PASSWORD, or neither');
  }

  return {
    port: intFrom(env.PORT, 5000, 'PORT'),
    pollIntervalMs,
    idleThresholdSeconds: intFrom(env.IDLE_THRESHOLD_SECONDS, 60, 'IDLE_THRESHOLD_SECONDS'),
    historyPoints: Math.max(1, Math.ceil((historySeconds * 1000) / pollIntervalMs)),
    groupBy,
    nameSeparator: env.NAME_SEPARATOR || ':',
    basicAuth: basicAuthUser ? { user: basicAuthUser, password: basicAuthPassword } : null,
    instances: loadInstances(env, readFile),
  };
}

module.exports = { loadConfig };
