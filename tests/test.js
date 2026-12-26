// node --test tests/test.js
import test from 'node:test'; import assert from 'node:assert';
import { hungarian, Tracker, inv3 } from '../tracker.js';
import { Radar, RADARS, seeded, ospa, RecordedTruth } from '../sim.js';
import { run } from '../bench.mjs';
test('assignment is the best of all orders', () => {
  const r = seeded(3), perms = a => a.length ? a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])) : [[]];
  for (let k = 0; k < 40; k++) { const c = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => r() * 100)), h = hungarian(c).reduce((s, j, i) => s + c[i][j], 0); assert.ok(Math.abs(h - Math.min(...perms([0, 1, 2, 3, 4]).map(p => p.reduce((s, j, i) => s + c[i][j], 0)))) < 1e-9); }
});
test('3x3 inverse', () => { const m = [[4, 1, 2], [1, 3, 0], [2, 0, 5]], { inv } = inv3(m); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(m[i].reduce((s, v, k) => s + v * inv[k][j], 0) - (i === j)) < 1e-12); });
test('radar errors have the spread the tracker is told', () => {
  const R = new Radar(RADARS[1], seeded(5)), p = [40000, 60000, 8000]; let d = 0, n = 0;
  for (let i = 0; i < 6000; i++) for (const m of R.scan([{ id: 'a', p }], 0, 4.8, { clutter: 0 }).meas) { const e = p.map((v, k) => m.z[k] - v), I = inv3(m.R).inv; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) d += e[a] * I[a][b] * e[b]; n++; }
  assert.ok(Math.abs(d / n - 3) < 0.15, `${d / n}`);
});
test('one straight flight: one track, honest uncertainty', () => {
  const R = new Radar(RADARS[2], seeded(9)), T = new Tracker(); let q = 0, n = 0;
  for (let i = 1; i < 4000; i++) { const t = i * 0.1, p = [-20000 + 120 * t, 5000, 3000], { meas, passed } = R.scan([{ id: 'a', p }], t, 0.1, { clutter: 0 }); T.process({ t, meas, passed, sensor: R.name, period: R.period });
    if (t > 60 && i % 25 === 0) { const c = T.confirmed(); assert.equal(c.length, 1); const e = c[0].at(t), I = inv3(e.P.slice(0, 3).map(r => r.slice(0, 3))).inv, d = p.map((v, k) => e.x[k] - v); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) q += d[a] * I[a][b] * d[b]; n++; } }
  assert.ok(q / n < 3.6, `${q / n}`); // below 3 is cautious, above is overconfident
});
test('a missing aircraft is dropped', () => { const R = new Radar(RADARS[2], seeded(2)), T = new Tracker(); for (let i = 1; i < 1200; i++) { const t = i * 0.1, { meas, passed } = R.scan(t < 60 ? [{ id: 'a', p: [30000 + 100 * t, 0, 3000] }] : [], t, 0.1, { clutter: 0 }); T.process({ t, meas, passed, sensor: R.name, period: R.period }); if (i === 590) assert.equal(T.confirmed().length, 1); } assert.equal(T.tracks.length, 0); });
test('recorded paths pass through the reports', () => { const T = new RecordedTruth({ seconds: 20, center: [0, 0], aircraft: [{ id: 'a', k: [[0, 0, 0, 1000, 200, 90], [10, 0, 0.01, 1000, 200, 90]] }] }); assert.ok(Math.abs(T.states(10)[0].p[0] - 1113.2) < 0.01); assert.equal(T.states(11).length, 0); });
test('OSPA', () => { assert.equal(ospa([[0, 0, 0]], [[3, 4, 0]]), 5); assert.equal(ospa([], [[0, 0, 0]]), 2000); });
test('beats a single radar reading, same seed gives same answer', () => { const a = run({}, 7, {}, 120, 40), b = run({}, 7, {}, 120, 40); assert.deepEqual(a, b); assert.ok(a.track < 0.8 * a.plot && a.held > 90); });
