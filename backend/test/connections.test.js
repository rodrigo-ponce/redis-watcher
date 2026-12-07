const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseClientList,
  summarizeClients,
  groupKeyOf,
  parseClusterNodes,
} = require('../src/connections');

const RAW = [
  'id=1 addr=10.0.0.1:5000 laddr=10.0.0.9:6379 fd=8 name=billing:worker-1 age=100 idle=0 flags=N db=0 user=default cmd=get',
  'id=2 addr=10.0.0.2:5001 laddr=10.0.0.9:6379 fd=9 name=billing:worker-2 age=300 idle=120 flags=N db=0 user=billing cmd=get',
  'id=3 addr=10.0.0.3:5002 laddr=10.0.0.9:6379 fd=10 name= age=50 idle=5 flags=S db=0 user=default cmd=replconf',
  'id=4 addr=10.0.0.4:5003 laddr=10.0.0.9:6379 fd=11 name=redis-watcher age=10 idle=0 flags=N db=0 user=default cmd=client|list',
  '',
].join('\n');

const OPTIONS = { idleThresholdSeconds: 60, groupBy: 'name', nameSeparator: ':' };

test('parseClientList reads every field, including empty values', () => {
  const clients = parseClientList(RAW);
  assert.equal(clients.length, 4);
  assert.equal(clients[0].name, 'billing:worker-1');
  assert.equal(clients[2].name, '');
  assert.equal(clients[1].idle, '120');
});

test('summarizeClients classifies by idle time, not by flags', () => {
  const summary = summarizeClients(parseClientList(RAW), OPTIONS);

  assert.deepEqual(Object.keys(summary), ['billing', 'unknown']);
  assert.deepEqual(summary.billing, {
    active: 1,
    inactive: 1,
    totalConnections: 2,
    ageAvg: '200.00',
    idleAvg: '60.00',
  });
  assert.equal(summary.unknown.active, 1);
});

test('summarizeClients ignores the watcher own connections', () => {
  const summary = summarizeClients(parseClientList(RAW), OPTIONS);
  assert.ok(!('redis-watcher' in summary));
  const total = Object.values(summary).reduce((sum, g) => sum + g.totalConnections, 0);
  assert.equal(total, 3);
});

test('summarizeClients never exposes per-client details', () => {
  const summary = summarizeClients(parseClientList(RAW), OPTIONS);
  const json = JSON.stringify(summary);
  assert.ok(!json.includes('10.0.0.1'));
  assert.ok(!json.includes('cmd'));
  assert.ok(!('clients' in summary.billing));
});

test('summarizeClients can group by ip and by ACL user', () => {
  const clients = parseClientList(RAW);
  assert.deepEqual(
    Object.keys(summarizeClients(clients, { ...OPTIONS, groupBy: 'ip' })),
    ['10.0.0.1', '10.0.0.2', '10.0.0.3'],
  );
  const byUser = summarizeClients(clients, { ...OPTIONS, groupBy: 'user' });
  assert.deepEqual(Object.keys(byUser), ['billing', 'default']);
  assert.equal(byUser.default.totalConnections, 2);
});

test('groupKeyOf handles custom separators, IPv6 and missing values', () => {
  assert.equal(groupKeyOf({ name: 'shop.api.1' }, { groupBy: 'name', nameSeparator: '.' }), 'shop');
  assert.equal(groupKeyOf({ addr: '[::1]:5000' }, { groupBy: 'ip' }), '[::1]');
  assert.equal(groupKeyOf({ addr: '2001:db8::1:6000' }, { groupBy: 'ip' }), '2001:db8::1');
  assert.equal(groupKeyOf({}, { groupBy: 'user' }), 'unknown');
  assert.equal(groupKeyOf({ name: '' }, { groupBy: 'name' }), 'unknown');
});

test('parseClusterNodes returns reachable nodes and skips failed ones', () => {
  const raw = [
    'a1 10.0.0.1:7000@17000 myself,master - 0 0 1 connected 0-5460',
    'b2 10.0.0.2:7001@17001,node-b master - 0 0 2 connected 5461-10922',
    'c3 10.0.0.3:7002@17002 slave a1 0 0 1 connected',
    'd4 10.0.0.4:7003@17003 master,fail - 0 0 3 disconnected',
    'e5 :0@0 master,noaddr - 0 0 4 disconnected',
  ].join('\n');

  assert.deepEqual(
    parseClusterNodes(raw).map(({ host, port }) => `${host}:${port}`),
    ['10.0.0.1:7000', '10.0.0.2:7001', '10.0.0.3:7002'],
  );
});
