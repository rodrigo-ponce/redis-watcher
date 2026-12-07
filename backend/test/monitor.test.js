// Tests de integración: el Monitor usa el cliente real de node-redis contra Redis falsos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Monitor } = require('../src/monitor');
const { startFakeRedis } = require('./helpers/fake-redis');

const silentLogger = { error: () => {} };

const clientLine = (id, name, idle) =>
  `id=${id} addr=10.0.0.${id}:5000 fd=${id} name=${name} age=100 idle=${idle} flags=N db=0 user=default cmd=get`;

function baseConfig(instances) {
  return {
    pollIntervalMs: 60000, // los tests llaman a poll() a mano
    idleThresholdSeconds: 60,
    groupBy: 'name',
    nameSeparator: ':',
    instances,
  };
}

test('polls a password-protected instance and names its own connection', async t => {
  const redis = await startFakeRedis({
    password: 's3cret',
    clientList: () => [clientLine(1, 'billing:a', 0), clientLine(2, 'billing:b', 500), clientLine(3, 'redis-watcher', 0)].join('\n'),
  });
  const monitor = new Monitor(
    baseConfig([{ name: 'main', url: `redis://127.0.0.1:${redis.port}`, password: 's3cret', cluster: false }]),
    { logger: silentLogger },
  );
  t.after(async () => { await monitor.stop(); await redis.close(); });

  const snapshots = [];
  monitor.subscribe(s => snapshots.push(s));
  await monitor.start();

  const [instance] = monitor.snapshot.instances;
  assert.equal(instance.error, null);
  assert.deepEqual(instance.connections.billing, {
    active: 1, inactive: 1, totalConnections: 2, ageAvg: '100.00', idleAvg: '250.00',
  });
  assert.equal(snapshots.length, 1);
  assert.deepEqual(monitor.snapshot.settings, { pollIntervalMs: 60000, idleThresholdSeconds: 60, groupBy: 'name' });

  assert.ok(redis.commands.some(c => c[0] === 'AUTH' && c.includes('s3cret')), 'sends AUTH');
  assert.ok(
    redis.commands.some(c => c[0] === 'CLIENT' && c[1] === 'SETNAME' && c[2] === 'redis-watcher'),
    'identifies itself as redis-watcher',
  );
});

test('runs one CLIENT LIST per poll, whatever the number of subscribers', async t => {
  const redis = await startFakeRedis({ clientList: () => clientLine(1, 'app:x', 0) });
  const monitor = new Monitor(
    baseConfig([{ name: 'main', url: `redis://127.0.0.1:${redis.port}`, cluster: false }]),
    { logger: silentLogger },
  );
  t.after(async () => { await monitor.stop(); await redis.close(); });

  for (let i = 0; i < 10; i++) monitor.subscribe(() => {});
  await monitor.start();
  await monitor.poll();
  await monitor.poll();

  assert.equal(redis.countOf('CLIENT', 'LIST'), 3);
});

test('aggregates every node of a cluster', async t => {
  const nodeA = await startFakeRedis({ clientList: () => [clientLine(1, 'api:1', 0), clientLine(2, 'api:2', 0)].join('\n') });
  const nodeB = await startFakeRedis({ clientList: () => [clientLine(3, 'api:3', 300), clientLine(4, 'jobs:1', 0)].join('\n') });
  const topology = () => [
    `aaa 127.0.0.1:${nodeA.port}@1 myself,master - 0 0 1 connected 0-8191`,
    `bbb 127.0.0.1:${nodeB.port}@1 master - 0 0 2 connected 8192-16383`,
  ].join('\n');
  // El nodo semilla responde CLUSTER NODES; los clientes se consultan en cada nodo
  const seed = await startFakeRedis({ clientList: () => '', clusterNodes: topology });

  const monitor = new Monitor(
    baseConfig([{ name: 'cluster', url: `redis://127.0.0.1:${seed.port}`, cluster: true }]),
    { logger: silentLogger },
  );
  t.after(async () => {
    await monitor.stop();
    await Promise.all([seed.close(), nodeA.close(), nodeB.close()]);
  });

  await monitor.start();
  const [instance] = monitor.snapshot.instances;

  assert.equal(instance.error, null);
  assert.equal(instance.nodes, 2);
  assert.deepEqual(
    Object.fromEntries(Object.entries(instance.connections).map(([k, v]) => [k, [v.active, v.inactive]])),
    { api: [2, 1], jobs: [1, 0] },
  );
  assert.equal(nodeA.countOf('CLIENT', 'LIST'), 1);
  assert.equal(nodeB.countOf('CLIENT', 'LIST'), 1);
  assert.equal(seed.countOf('CLIENT', 'LIST'), 0);

  // La topología se reutiliza entre sondeos en vez de pedirse cada vez
  await monitor.poll();
  assert.equal(seed.countOf('CLUSTER', 'NODES'), 1);
});

test('reports an error per instance without affecting the others', async t => {
  const healthy = await startFakeRedis({ clientList: () => clientLine(1, 'web:1', 0) });
  const monitor = new Monitor(
    baseConfig([
      { name: 'healthy', url: `redis://127.0.0.1:${healthy.port}`, cluster: false },
      // Puerto 1: nadie escucha
      { name: 'down', url: 'redis://127.0.0.1:1', cluster: false },
    ]),
    { logger: silentLogger },
  );
  t.after(async () => { await monitor.stop(); await healthy.close(); });

  await monitor.start();
  const [ok, down] = monitor.snapshot.instances;

  assert.equal(ok.error, null);
  assert.equal(ok.connections.web.totalConnections, 1);
  assert.equal(down.name, 'down');
  assert.ok(down.error, 'the unreachable instance reports an error');
  assert.deepEqual(down.connections, {});

  // Una vez conocido el fallo, la instancia caída no retrasa los siguientes sondeos
  const started = Date.now();
  await monitor.poll();
  assert.ok(Date.now() - started < 1000, `poll took ${Date.now() - started} ms`);
  assert.equal(monitor.snapshot.instances[0].error, null);
  assert.match(monitor.snapshot.instances[1].error, /Not connected to Redis/);
});
