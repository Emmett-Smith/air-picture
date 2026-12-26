// Real aircraft positions, simulated radars looking at them, and scoring. No page code.
import { hungarian, inv3 } from './tracker.js';
const KT = 0.514444, FT = 0.3048, D2R = Math.PI / 180, TAU = 2 * Math.PI;
export function seeded(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const toENU = (c, lat, lon) => [(lon - c[1]) * Math.cos(c[0] * D2R) * 111320, (lat - c[0]) * 110540];

// A recording: smooth curves through each aircraft's reports, using its reported speed and heading at both ends.
export class RecordedTruth {
  constructor(rec) {
    this.seconds = rec.seconds; this.ac = rec.aircraft.map(a => ({ id: a.id, cs: a.cs, type: a.type,
      k: a.k.map(([t, lat, lon, alt, gs, trk]) => { const [x, y] = toENU(rec.center, lat, lon); return { t, x, y, z: alt * FT, vx: gs * KT * Math.sin(trk * D2R), vy: gs * KT * Math.cos(trk * D2R) }; }) }));
  }
  states(t) {
    const out = [];
    for (const a of this.ac) {
      const k = a.k; if (t < k[0].t || t > k[k.length - 1].t) continue;
      let lo = 0, hi = k.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (k[m].t <= t) lo = m; else hi = m; }
      const p = k[lo], q = k[hi], h = q.t - p.t; if (h > 40) continue;
      const s = (t - p.t) / h, s2 = s * s, s3 = s2 * s, H = [2 * s3 - 3 * s2 + 1, s3 - 2 * s2 + s, 3 * s2 - 2 * s3, s3 - s2], G = [6 * s2 - 6 * s, 3 * s2 - 4 * s + 1, 6 * s - 6 * s2, 3 * s2 - 2 * s];
      const pos = (u, v) => H[0] * p[u] + H[1] * h * p[v] + H[2] * q[u] + H[3] * h * q[v], vel = (u, v) => (G[0] * p[u] + G[2] * q[u]) / h + G[1] * p[v] + G[3] * q[v];
      out.push({ id: a.id, cs: a.cs, type: a.type, p: [pos('x', 'vx'), pos('y', 'vy'), p.z + (q.z - p.z) * s], v: [vel('x', 'vx'), vel('y', 'vy'), (q.z - p.z) / h] });
    }
    return out;
  }
}
// A live feed, meant to be watched LATE seconds behind, so both ends of every curve are already known.
export const LATE = 15;
export class LiveTruth extends RecordedTruth {
  constructor(center) { super({ seconds: Infinity, center, aircraft: [] }); this.center = center; this.start = null; }
  ingest(snap) {
    const now = snap.now / 1000; this.start ??= now;
    for (const a of snap.ac || []) {
      const alt = typeof a.alt_geom === 'number' ? a.alt_geom : a.alt_baro;
      if (a.lat == null || a.gs == null || a.track == null || a.alt_baro === 'ground' || typeof alt !== 'number' || alt < 300) continue;
      const t = now - this.start - (a.seen_pos || 0), [x, y] = toENU(this.center, a.lat, a.lon), v = a.gs * KT, trk = a.track * D2R;
      let r = this.ac.find(q => q.id === a.hex); if (!r) this.ac.push(r = { id: a.hex, cs: (a.flight || a.t || '').trim(), type: a.t || '?', k: [] });
      if (!r.k.length || t > r.k[r.k.length - 1].t + 0.5) r.k.push({ t, x, y, z: alt * FT, vx: v * Math.sin(trk), vy: v * Math.cos(trk) });
    }
    for (const r of this.ac) while (r.k.length > 12) r.k.shift();
    this.ac = this.ac.filter(r => r.k[r.k.length - 1].t > now - this.start - 60); return now - this.start;
  }
}

const wrap = a => ((a % TAU) + TAU) % TAU;
export const RADARS = [
  { name: 'North, long range', x: -20000, y: 45000, z: 300, period: 10, sigR: 120, sigAz: 0.2 * D2R, maxR: 180000, Pd: 0.92, clutter: 10, color: 0xf2c14e },
  { name: 'South, airport', x: 15000, y: -35000, z: 50, period: 4.8, sigR: 50, sigAz: 0.12 * D2R, maxR: 110000, Pd: 0.88, clutter: 8, color: 0xe57ac0 },
  { name: 'East, gap filler', x: 45000, y: 10000, z: 900, period: 2.5, sigR: 30, sigAz: 0.35 * D2R, maxR: 70000, Pd: 0.8, clutter: 5, color: 0x9d86ff },
];
export class Radar {
  constructor(o, rand = Math.random) { Object.assign(this, { on: true, sigEl: 0.3 * D2R }, o); this.rand = rand; this.az = rand() * TAU; }
  randn() { return Math.sqrt(-2 * Math.log(1 - this.rand())) * Math.cos(TAU * this.rand()); }
  polar(p) { const dx = p[0] - this.x, dy = p[1] - this.y, dz = p[2] - this.z, h = Math.hypot(dx, dy); return [Math.hypot(h, dz), wrap(Math.atan2(dx, dy)), Math.atan2(dz, h)]; }
  sees(p) { const [r, , el] = this.polar(p); return this.on && r <= this.maxR && el > -0.01; }
  measure(r, az, el, k) { // position and its covariance, from range, bearing and elevation
    const ce = Math.cos(el), se = Math.sin(el), sa = Math.sin(az), ca = Math.cos(az), J = [[ce * sa, r * ce * ca, -r * se * sa], [ce * ca, -r * ce * sa, -r * se * ca], [se, 0, r * ce]];
    const s = [(this.sigR * k) ** 2, (this.sigAz * k) ** 2, (this.sigEl * k) ** 2];
    return { z: [this.x + r * ce * sa, this.y + r * ce * ca, this.z + r * se], R: J.map(a => J.map(b => a[0] * b[0] * s[0] + a[1] * b[1] * s[1] + a[2] * b[2] * s[2])), sensor: this.name };
  }
  // Turn the antenna for dt seconds and return what it saw.
  scan(truths, t, dt, { noise = 1, detect = 1, clutter = 1 } = {}) {
    const sweep = Math.min(TAU, TAU * dt / this.period), a0 = this.az, inBeam = az => wrap(az - a0) < sweep, meas = []; this.az = wrap(a0 + sweep);
    if (!this.on) return { meas, passed: () => false };
    const Pd = Math.min(1, this.Pd * detect);
    for (const g of truths) {
      if (!this.sees(g.p)) continue; const [r, az, el] = this.polar(g.p); if (!inBeam(az) || this.rand() > Pd) continue;
      meas.push({ ...this.measure(r + this.randn() * this.sigR * noise, az + this.randn() * this.sigAz * noise, el + this.randn() * this.sigEl * noise, noise), truth: g.id });
    }
    let n = 0; for (let L = Math.exp(-this.clutter * clutter * sweep / TAU), p = this.rand(); p > L; p *= this.rand()) n++;
    for (; n > 0; n--) meas.push({ ...this.measure(3000 + this.rand() * (this.maxR - 3000), a0 + this.rand() * sweep, this.rand() * 0.12, noise), truth: null });
    const late = 4 * this.sigAz * noise + 0.03; // wait until the beam is clearly past before calling it a miss
    return { meas, passed: p => this.sees(p) && inBeam(wrap(this.polar(p)[1] + late)) };
  }
}

// OSPA distance (Schuhmacher and others, 2008): position error and wrong counts in one number.
export function ospa(X, Y, c = 2000) {
  const [A, B] = X.length <= Y.length ? [X, Y] : [Y, X]; if (!B.length) return 0; if (!A.length) return c;
  const cost = A.map(a => B.map(b => Math.min(c, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])) ** 2));
  let s = c * c * (B.length - A.length); hungarian(cost).forEach((j, i) => { s += cost[i][j]; }); return Math.sqrt(s / B.length);
}
// Compare confirmed tracks with the real positions at time t.
export function score(tracks, truths, t) {
  const est = tracks.map(k => k.at(t)), cost = est.map(e => truths.map(g => Math.hypot(e.x[0] - g.p[0], e.x[1] - g.p[1], e.x[2] - g.p[2])));
  const pick = tracks.length && truths.length ? hungarian(cost.map(r => r.map(d => Math.min(d, 3000)))) : tracks.map(() => -1);
  const s = { n: 0, se: 0, ve: 0, nees: 0, extra: 0, truths: truths.length, tracks: tracks.length, switches: 0, matched: new Map() };
  tracks.forEach((k, i) => {
    const j = pick[i]; if (j < 0 || cost[i][j] >= 3000) { s.extra++; return; }
    const g = truths[j], e = [0, 1, 2].map(a => est[i].x[a] - g.p[a]), Pi = inv3(est[i].P.slice(0, 3).map(r => r.slice(0, 3))).inv;
    s.n++; s.se += cost[i][j] ** 2; s.ve += [0, 1, 2].reduce((q, a) => q + (est[i].x[a + 3] - g.v[a]) ** 2, 0);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s.nees += e[a] * Pi[a][b] * e[b];
    if (k.truthId && k.truthId !== g.id) s.switches++; k.truthId = g.id; s.matched.set(k.id, g);
  });
  s.ospa = ospa(est.map(e => e.x), truths.map(g => g.p)); return s;
}
