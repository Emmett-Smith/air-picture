// node bench.mjs [runs] [firstSeed]   Same recording, same random numbers for every tracker.
import fs from 'fs';
import { Tracker } from './tracker.js';
import { RecordedTruth, Radar, RADARS, score, seeded } from './sim.js';
const rec = JSON.parse(fs.readFileSync(new URL('./recorded.json', import.meta.url)));
export function run(cfg, seed, opts, seconds = rec.seconds, warm = 60) {
  const truth = new RecordedTruth(rec), rand = seeded(seed), radars = RADARS.map(r => new Radar(r, rand)), tk = new Tracker(cfg), dt = 0.1;
  const a = { n: 0, se: 0, ve: 0, nees: 0, extra: 0, truths: 0, ospa: 0, switches: 0, mse: 0, mn: 0, ticks: 0 };
  for (let i = 1; i * dt < seconds; i++) {
    const t = i * dt, g = truth.states(t);
    for (const r of radars) { const { meas, passed } = r.scan(g, t, dt, opts); if (t > warm) for (const m of meas) if (m.truth) { const q = g.find(x => x.id === m.truth).p; a.mse += (m.z[0] - q[0]) ** 2 + (m.z[1] - q[1]) ** 2 + (m.z[2] - q[2]) ** 2; a.mn++; } tk.process({ t, meas, passed, sensor: r.name, period: r.period }); }
    if (i % 10 === 0) { const s = score(tk.confirmed(), g.filter(x => radars.some(r => r.sees(x.p))), t); if (t > warm) { for (const k of ['n', 'se', 've', 'nees', 'extra', 'truths', 'ospa', 'switches']) a[k] += s[k]; a.ticks++; } }
  }
  return { track: Math.sqrt(a.se / a.n), plot: Math.sqrt(a.mse / a.mn), speed: Math.sqrt(a.ve / a.n), nees: a.nees / a.n, held: 100 * a.n / a.truths, extra: a.extra / a.ticks, ospa: a.ospa / a.ticks, switches: a.switches };
}
if (process.argv[1].endsWith('bench.mjs')) {
  const runs = +process.argv[2] || 5, first = +process.argv[3] || 1, configs = { 'one filter': { filter: 'cv' }, 'two filters': {}, 'two, greedy': { assoc: 'greedy' } }, out = {};
  for (const [cn, o] of Object.entries({ normal: {}, 'clutter x10': { clutter: 10 }, 'half detected': { detect: 0.5 } })) for (const [name, cfg] of Object.entries(configs)) {
    const t0 = Date.now(), R = []; for (let s = 0; s < runs; s++) R.push(run(cfg, first + s, o));
    const m = Object.fromEntries(Object.keys(R[0]).map(k => [k, +(R.reduce((a, r) => a + r[k], 0) / runs).toFixed(2)])); out[cn + ' | ' + name] = m; console.log(cn.padEnd(14), name.padEnd(12), JSON.stringify(m), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ runs, firstSeed: first, seconds: rec.seconds, results: out }, null, 1));
}
