const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');

const fileReader = files => path => {
  if (!(path in files)) throw new Error('ENOENT');
  return JSON.stringify(files[path]);
};

test('reads the legacy config file format', () => {
  const config = loadConfig(
    { REDIS_CONFIG_PATH: 'cfg.json' },
    fileReader({ 'cfg.json': { REDIS_HOST: 'redis.local', REDIS_PORT: 6380, REDIS_PASSWORD: 'secret' } }),
  );
  assert.deepEqual(config.instances, [{
    name: 'default', url: 'redis://redis.local:6380', username: undefined, password: 'secret', cluster: false,
  }]);
  assert.equal(config.port, 5000);
  assert.equal(config.pollIntervalMs, 2000);
  assert.equal(config.idleThresholdSeconds, 60);
  assert.equal(config.historyPoints, 1800);
  assert.equal(config.groupBy, 'name');
  assert.equal(config.basicAuth, null);
});

test('REDIS_URL takes precedence and supports TLS and cluster', () => {
  const config = loadConfig({
    REDIS_URL: 'rediss://cache.example.com:6380',
    REDIS_NAME: 'prod',
    REDIS_CLUSTER: 'true',
    REDIS_USERNAME: 'watcher',
    REDIS_PASSWORD: 'pw',
  }, () => { throw new Error('should not read the file'); });

  assert.deepEqual(config.instances, [{
    name: 'prod', url: 'rediss://cache.example.com:6380', username: 'watcher', password: 'pw', cluster: true,
  }]);
});

test('REDIS_TLS turns the legacy host/port into rediss://', () => {
  const config = loadConfig(
    { REDIS_CONFIG_PATH: 'cfg.json', REDIS_TLS: '1' },
    fileReader({ 'cfg.json': { REDIS_HOST: 'h', REDIS_PORT: 1 } }),
  );
  assert.equal(config.instances[0].url, 'rediss://h:1');
});

test('reads several instances from the config file', () => {
  const config = loadConfig(
    { REDIS_CONFIG_PATH: 'cfg.json', REDIS_PASSWORD: 'ignored-with-several' },
    fileReader({
      'cfg.json': {
        instances: [
          { name: 'cache', host: 'cache', port: 6379 },
          { name: 'sessions', url: 'rediss://sessions:6380', password: 'p', cluster: true },
        ],
      },
    }),
  );
  assert.deepEqual(config.instances.map(i => [i.name, i.url, i.password, i.cluster]), [
    ['cache', 'redis://cache:6379', undefined, false],
    ['sessions', 'rediss://sessions:6380', 'p', true],
  ]);
});

test('reads the tuning and auth variables', () => {
  const config = loadConfig({
    REDIS_URL: 'redis://r:6379',
    PORT: '8080',
    POLL_INTERVAL_MS: '5000',
    IDLE_THRESHOLD_SECONDS: '30',
    HISTORY_SECONDS: '600',
    GROUP_BY: 'IP',
    NAME_SEPARATOR: '.',
    BASIC_AUTH_USER: 'admin',
    BASIC_AUTH_PASSWORD: 'pw',
  });
  assert.equal(config.port, 8080);
  assert.equal(config.pollIntervalMs, 5000);
  assert.equal(config.idleThresholdSeconds, 30);
  assert.equal(config.historyPoints, 120);
  assert.equal(config.groupBy, 'ip');
  assert.equal(config.nameSeparator, '.');
  assert.deepEqual(config.basicAuth, { user: 'admin', password: 'pw' });
});

test('rejects invalid configuration with a clear message', () => {
  const base = { REDIS_URL: 'redis://r:6379' };
  assert.throws(() => loadConfig({ ...base, GROUP_BY: 'color' }), /GROUP_BY must be one of/);
  assert.throws(() => loadConfig({ ...base, POLL_INTERVAL_MS: 'soon' }), /POLL_INTERVAL_MS must be a positive integer/);
  assert.throws(() => loadConfig({ ...base, BASIC_AUTH_USER: 'admin' }), /Set both BASIC_AUTH_USER and BASIC_AUTH_PASSWORD/);
  assert.throws(() => loadConfig({ REDIS_URL: 'http://r' }), /invalid url/);
  assert.throws(() => loadConfig({ REDIS_CONFIG_PATH: 'missing.json' }, fileReader({})), /Could not read Redis config from missing.json/);
  assert.throws(
    () => loadConfig({ REDIS_CONFIG_PATH: 'c.json' }, fileReader({ 'c.json': { instances: [{ name: 'a', host: 'x' }, { name: 'a', host: 'y' }] } })),
    /Duplicate Redis instance name "a"/,
  );
});
