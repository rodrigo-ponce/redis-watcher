const test = require('node:test');
const assert = require('node:assert/strict');
const { History } = require('../src/history');

const snapshot = (t, groups, error = null) => ({
  timestamp: t,
  instances: [{ name: 'main', error, connections: groups }],
});

test('returns the series of a group, counting absent groups as zero', () => {
  const history = new History(10);
  history.add(snapshot(1, { billing: { active: 2, inactive: 1 } }));
  history.add(snapshot(2, {}));
  history.add(snapshot(3, { billing: { active: 4, inactive: 0 } }));

  assert.deepEqual(history.series('main', 'billing'), [
    { t: 1, active: 2, inactive: 1 },
    { t: 2, active: 0, inactive: 0 },
    { t: 3, active: 4, inactive: 0 },
  ]);
});

test('skips polls where the instance failed', () => {
  const history = new History(10);
  history.add(snapshot(1, { billing: { active: 1, inactive: 0 } }));
  history.add(snapshot(2, {}, 'connection refused'));
  assert.deepEqual(history.series('main', 'billing').map(p => p.t), [1]);
});

test('keeps at most maxPoints, dropping the oldest', () => {
  const history = new History(3);
  for (let t = 1; t <= 5; t++) {
    history.add(snapshot(t, { a: { active: t, inactive: 0 } }));
  }
  assert.deepEqual(history.series('main', 'a').map(p => p.t), [3, 4, 5]);
  assert.deepEqual(history.series('other', 'a'), []);
});
