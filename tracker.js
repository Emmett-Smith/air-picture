// Multi-target tracker. No page code, runs in the browser and in Node.
// Each track runs two constant-velocity Kalman filters, one that expects steady flight and one that
// expects turns, blended by how well each explains the radar (an interacting multiple model filter).
// Units: metres and seconds.
export const GATE99 = 11.345; // 99% of true detections of a 3D position fall inside this

const zeros = (r, c) => Array.from({ length: r }, () => new Array(c).fill(0));
export function inv3(m) {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C, s = 1 / det;
  return { det, inv: [[A * s, (c * h - b * i) * s, (b * f - c * e) * s], [B * s, (a * i - c * g) * s, (c * d - a * f) * s], [C * s, (b * g - a * h) * s, (a * e - b * d) * s]] };
}

// Lowest-cost one-to-one assignment (Hungarian algorithm). Returns the column for each row, or -1.
export function hungarian(cost) {
  const n = cost.length; if (!n) return [];
  const m = cost[0].length; if (!m) return new Array(n).fill(-1);
  const N = Math.max(n, m), a = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i < n && j < m ? cost[i][j] : 1e9)));
  const u = new Array(N + 1).fill(0), v = new Array(N + 1).fill(0), p = new Array(N + 1).fill(0), way = new Array(N + 1).fill(0);
  for (let i = 1; i <= N; i++) {
    p[0] = i; let j0 = 0; const minv = new Array(N + 1).fill(Infinity), used = new Array(N + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= N; j++) if (!used[j]) {
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= N; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const res = new Array(n).fill(-1);
  for (let j = 1; j <= N; j++) if (p[j] - 1 < n && j - 1 < m) res[p[j] - 1] = j - 1;
  return res;
}

export const DEFAULTS = {
  filter: 'imm',        // imm | cv (one filter, for comparison)
  qCv: 32,              // cv: how much acceleration to expect, m^2/s^3
  qSteady: 1, qTurn: 300, // imm: the same for each of its two filters
  steadyFor: 60, turnFor: 20, // imm: typical seconds before switching mode
  vertical: 0.003,      // climb changes are this fraction of sideways ones
  assoc: 'gnn',         // gnn (best overall assignment) | greedy (nearest first)
  gate: GATE99, confirmHits: 4, tentativeMisses: 2, confirmedMisses: 8, maxCoast: 35, initSpeed: 250,
};

// x: state [px py pz vx vy vz], P: 6x6 covariance
function predictCV(x, P, dt, q, qz) {
  const nx = [x[0] + dt * x[3], x[1] + dt * x[4], x[2] + dt * x[5], x[3], x[4], x[5]], n = zeros(6, 6);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    let s = P[i][j]; if (i < 3) s += dt * P[i + 3][j]; if (j < 3) s += dt * P[i][j + 3]; if (i < 3 && j < 3) s += dt * dt * P[i + 3][j + 3]; n[i][j] = s;
  }
  for (let i = 0; i < 3; i++) { const s = i < 2 ? q : qz; n[i][i] += s * dt ** 3 / 3; n[i][i + 3] += s * dt * dt / 2; n[i + 3][i] += s * dt * dt / 2; n[i + 3][i + 3] += s * dt; }
  return { x: nx, P: n };
}
function innovate(x, P, z, R) {
  const y = [z[0] - x[0], z[1] - x[1], z[2] - x[2]], S = [0, 1, 2].map(i => [0, 1, 2].map(j => P[i][j] + R[i][j])), { inv, det } = inv3(S);
  let d2 = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) d2 += y[i] * inv[i][j] * y[j];
  return { y, inv, det, d2 };
}
function updateKF(x, P, z, R) {
  const { y, inv, det, d2 } = innovate(x, P, z, R), K = zeros(6, 3), A = zeros(6, 6);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) K[i][j] = P[i][0] * inv[0][j] + P[i][1] * inv[1][j] + P[i][2] * inv[2][j];
  const nx = x.map((v, i) => v + K[i][0] * y[0] + K[i][1] * y[1] + K[i][2] * y[2]);
  // Joseph form: (I-KH) P (I-KH)' + K R K'
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) A[i][j] = P[i][j] - K[i][0] * P[0][j] - K[i][1] * P[1][j] - K[i][2] * P[2][j];
  const N = zeros(6, 6);
  for (let i = 0; i < 6; i++) for (let j = i; j < 6; j++) {
    let s = A[i][j] - A[i][0] * K[j][0] - A[i][1] * K[j][1] - A[i][2] * K[j][2];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s += K[i][a] * R[a][b] * K[j][b];
    N[i][j] = N[j][i] = s;
  }
  return { x: nx, P: N, like: Math.exp(-0.5 * d2) / Math.sqrt(det) };
}
function blend(modes, w) { // one mean and covariance for a weighted mix
  const x = new Array(6).fill(0), P = zeros(6, 6);
  modes.forEach((m, k) => m.x.forEach((v, i) => { x[i] += w[k] * v; }));
  modes.forEach((m, k) => { for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) P[i][j] += w[k] * (m.P[i][j] + (m.x[i] - x[i]) * (m.x[j] - x[j])); });
  return { x, P };
}

let NEXT = 1;
export class Track {
  constructor(m, t, cfg) {
    this.id = NEXT++; this.cfg = cfg; this.t = t; this.born = t; this.lastUpdate = t; this.hits = 1; this.misses = 0; this.status = 'tentative'; this.lastFrom = { [m.sensor]: t };
    const P = zeros(6, 6); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) P[i][j] = m.R[i][j];
    P[3][3] = P[4][4] = (cfg.initSpeed / Math.SQRT2) ** 2; P[5][5] = 8 ** 2;
    const x = [...m.z, 0, 0, 0];
    this.modes = cfg.filter === 'imm' ? [{ x, P }, { x: x.slice(), P: P.map(r => r.slice()) }] : [{ x, P }];
    this.mu = this.modes.length === 2 ? [0.7, 0.3] : [1];
    this.cache = null; this.history = []; this.truthId = null;
  }
  // Every filter's prediction for time t. Does not change the track, so it is cheap to ask for any time.
  at(t) {
    if (this.cache && this.cache.t === t) return this.cache;
    const c = this.cfg, dt = Math.max(0, t - this.t); let modes = this.modes, mu = this.mu;
    if (modes.length === 2) {
      const k = 1 / c.steadyFor + 1 / c.turnFor, s = c.turnFor === 0 ? 1 : (1 / c.turnFor) / k, e = Math.exp(-k * dt); // two-state switching over dt
      const T = [[s + (1 - s) * e, (1 - s) * (1 - e)], [s * (1 - e), (1 - s) + s * e]];
      const next = [0, 1].map(j => mu[0] * T[0][j] + mu[1] * T[1][j]);
      const mixed = [0, 1].map(j => blend(modes, [0, 1].map(i => T[i][j] * mu[i] / next[j])));
      modes = mixed.map((m, j) => { const q = j ? c.qTurn : c.qSteady; return predictCV(m.x, m.P, dt, q, q * c.vertical); }); mu = next;
    } else modes = [predictCV(modes[0].x, modes[0].P, dt, c.qCv, c.qCv * c.vertical)];
    const all = modes.length === 2 ? blend(modes, mu) : modes[0];
    return (this.cache = { t, modes, mu, x: all.x, P: all.P });
  }
  // Rough reach, to skip most pairs before any matrix work.
  near(m, t) {
    const x = this.modes[0].x, y = this.modes[this.modes.length - 1].x, dt = t - this.t, P = this.modes[this.modes.length - 1].P;
    const d = Math.min(Math.hypot(m.z[0] - x[0] - dt * x[3], m.z[1] - x[1] - dt * x[4], m.z[2] - x[2] - dt * x[5]), Math.hypot(m.z[0] - y[0] - dt * y[3], m.z[1] - y[1] - dt * y[4], m.z[2] - y[2] - dt * y[5]));
    const v = P[0][0] + P[1][1] + P[2][2] + dt * dt * (P[3][3] + P[4][4] + P[5][5]) + 2 * dt * Math.abs(P[0][3] + P[1][4] + P[2][5]) + 40 * dt ** 3 + m.R[0][0] + m.R[1][1] + m.R[2][2];
    return d < 4 * Math.sqrt(v) + 300;
  }
  update(m, t) {
    const p = this.at(t), up = p.modes.map(k => updateKF(k.x, k.P, m.z, m.R));
    this.modes = up; let w = up.map((u, i) => u.like * p.mu[i]); const s = w.reduce((a, b) => a + b, 0);
    this.mu = s > 1e-300 ? w.map(v => Math.max(1e-4, v / s)) : p.mu; const n = this.mu.reduce((a, b) => a + b, 0); this.mu = this.mu.map(v => v / n);
    this.t = this.lastUpdate = t; this.hits++; this.misses = 0; this.lastFrom[m.sensor] = t; this.cache = null;
  }
  turning() { return this.modes.length === 2 ? this.mu[1] : 0; }
}

export class Tracker {
  constructor(cfg = {}) { this.cfg = { ...DEFAULTS, ...cfg }; this.tracks = []; }
  // batch: { t, meas: [{ z, R, sensor }], passed(pos): did this radar's beam just finish passing pos, sensor, period }
  process({ t, meas, passed, sensor, period }) {
    const cfg = this.cfg, tr = this.tracks, pairs = [];
    if (meas.length) tr.forEach((k, i) => meas.forEach((m, j) => {
      if (k.lastFrom[sensor] > t - period / 2 || !k.near(m, t)) return; // one detection per aircraft per sweep
      const p = k.at(t), n = innovate(p.x, p.P, m.z, m.R); if (n.d2 < cfg.gate) pairs.push([i, j, n.d2, n.d2 + Math.log(n.det)]);
    }));
    const taken = new Set(), got = new Map();
    if (cfg.assoc === 'greedy') { pairs.sort((a, b) => a[2] - b[2]); for (const [i, j] of pairs) if (!got.has(i) && !taken.has(j)) { got.set(i, j); taken.add(j); } }
    else if (pairs.length) {
      const rows = [...new Set(pairs.map(p => p[0]))], cols = [...new Set(pairs.map(p => p[1]))], cost = rows.map(() => cols.map(() => 1e6));
      for (const [i, j, , c] of pairs) cost[rows.indexOf(i)][cols.indexOf(j)] = c - (tr[i].status === 'confirmed' ? 20 : 0); // established tracks choose first
      hungarian(cost).forEach((c, r) => { if (c >= 0 && cost[r][c] < 1e5) { got.set(rows[r], cols[c]); taken.add(cols[c]); } });
    }
    for (const [i, j] of got) { tr[i].update(meas[j], t); if (tr[i].hits >= cfg.confirmHits) tr[i].status = 'confirmed'; }
    this.tracks = tr.filter((k, i) => {
      if (!got.has(i) && !(k.lastFrom[sensor] > t - period / 2)) { const x = k.modes[0].x, dt = t - k.t; if (passed([x[0] + dt * x[3], x[1] + dt * x[4], x[2] + dt * x[5]])) k.misses++; }
      return k.misses <= (k.status === 'confirmed' ? cfg.confirmedMisses : cfg.tentativeMisses) && t - k.lastUpdate <= cfg.maxCoast;
    });
    meas.forEach((m, j) => { if (!taken.has(j)) this.tracks.push(new Track(m, t, cfg)); });
  }
  confirmed() { return this.tracks.filter(k => k.status === 'confirmed'); }
}
