const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/server');
const { History } = require('../src/history');

// Monitor simulado: el servidor solo usa snapshot y subscribe
function fakeMonitor(snapshot) {
  const listeners = new Set();
  return {
    snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit(next) { this.snapshot = next; listeners.forEach(fn => fn(next)); },
    listenerCount: () => listeners.size,
  };
}

const SNAPSHOT = {
  timestamp: 1000,
  settings: { pollIntervalMs: 2000, idleThresholdSeconds: 60, groupBy: 'name' },
  instances: [
    { name: 'main', cluster: false, nodes: 1, error: null, connections: { billing: { active: 2, inactive: 1, totalConnections: 3, ageAvg: '1.00', idleAvg: '1.00' } } },
    { name: 'down', cluster: false, nodes: 0, error: 'connect ECONNREFUSED', connections: {} },
  ],
};

async function startServer(t, { basicAuth = null } = {}) {
  const monitor = fakeMonitor(SNAPSHOT);
  const history = new History(100);
  history.add(SNAPSHOT);
  const config = { pollIntervalMs: 2000, historyPoints: 100, basicAuth };
  const app = createApp({ monitor, history, config });
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return { base: `http://127.0.0.1:${server.address().port}`, monitor };
}

test('REST endpoints return aggregated data per instance', async t => {
  const { base } = await startServer(t);

  assert.deepEqual(await (await fetch(`${base}/api/instances`)).json(), [
    { name: 'main', cluster: false },
    { name: 'down', cluster: false },
  ]);

  const main = await fetch(`${base}/api/connections`);
  assert.equal(main.status, 200);
  assert.equal((await main.json()).billing.totalConnections, 3);

  const down = await fetch(`${base}/api/connections?instance=down`);
  assert.equal(down.status, 503);
  assert.match((await down.json()).error, /ECONNREFUSED/);

  assert.equal((await fetch(`${base}/api/connections?instance=nope`)).status, 404);
  assert.equal((await fetch(`${base}/api/unknown`)).status, 404);
});

test('history endpoint returns the series of a group', async t => {
  const { base } = await startServer(t);
  const res = await fetch(`${base}/api/history?instance=main&group=billing`);
  assert.deepEqual(await res.json(), {
    pollIntervalMs: 2000,
    maxPoints: 100,
    points: [{ t: 1000, active: 2, inactive: 1 }],
  });
  assert.equal((await fetch(`${base}/api/history?instance=main`)).status, 400);
});

test('health check is public and reports each instance', async t => {
  const { base } = await startServer(t, { basicAuth: { user: 'admin', password: 'pw' } });
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    status: 'ok',
    lastPoll: 1000,
    instances: [{ name: 'main', ok: true }, { name: 'down', ok: false }],
  });
});

test('basic auth protects the API and the UI when enabled', async t => {
  const { base } = await startServer(t, { basicAuth: { user: 'admin', password: 'pw' } });
  const auth = credentials => ({ headers: { Authorization: `Basic ${Buffer.from(credentials).toString('base64')}` } });

  const anonymous = await fetch(`${base}/api/connections`);
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get('www-authenticate'), 'Basic realm="redis-watcher"');
  assert.equal((await fetch(`${base}/`)).status, 401);
  assert.equal((await fetch(`${base}/api/connections`, auth('admin:wrong'))).status, 401);
  assert.equal((await fetch(`${base}/api/connections`, auth('admi:pw'))).status, 401);
  assert.equal((await fetch(`${base}/api/connections`, auth('admin:pw'))).status, 200);
});

test('stream sends the current snapshot and every new one, then unsubscribes', async t => {
  const { base, monitor } = await startServer(t);
  const controller = new AbortController();
  const res = await fetch(`${base}/api/connections/stream`, { signal: controller.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const readEvents = async count => {
    while ((text.match(/^data: /gm) || []).length < count) {
      const { value } = await reader.read();
      text += decoder.decode(value);
    }
    return text.match(/^data: (.*)$/gm).map(line => JSON.parse(line.slice(6)));
  };

  let events = await readEvents(1);
  assert.equal(events[0].timestamp, 1000);
  assert.equal(monitor.listenerCount(), 1);

  monitor.emit({ ...SNAPSHOT, timestamp: 2000 });
  events = await readEvents(2);
  assert.equal(events[1].timestamp, 2000);

  controller.abort();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(monitor.listenerCount(), 0);
});
