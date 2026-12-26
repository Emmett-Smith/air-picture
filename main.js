import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { Tracker } from './tracker.js';
import { RecordedTruth, LiveTruth, LATE, Radar, RADARS, score } from './sim.js';
const $ = id => document.getElementById(id), KM = 1e-3, UP = 3; // scene in km, height drawn 3 times taller
const ren = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true }); ren.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x081014);
const cam = new THREE.PerspectiveCamera(45, 1, 1, 3000); cam.up.set(0, 0, 1); cam.position.set(-30, -190, 130);
const ctl = new OrbitControls(cam, ren.domElement); ctl.target.set(0, -8, 0); ctl.maxPolarAngle = 1.5; ctl.minDistance = 20; ctl.maxDistance = 600;
const fit = () => { ren.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', fit); fit();
const V = (p, o = new THREE.Vector3()) => o.set(p[0] * KM, p[1] * KM, p[2] * KM * UP);

// Fixed-size buffers, refilled each frame, so memory does not grow.
class Dots {
  constructor(geo, max, mat) { this.m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(mat || {}), max); this.m.frustumCulled = false; this.max = max; this.n = 0; scene.add(this.m); this.o = new THREE.Object3D(); this.c = new THREE.Color(); this.m.setColorAt(0, this.c); }
  start() { this.n = 0; } add(p, size, color) { if (this.n >= this.max) return; V(p, this.o.position); Array.isArray(size) ? this.o.scale.set(...size) : this.o.scale.setScalar(size); this.o.updateMatrix(); this.m.setMatrixAt(this.n, this.o.matrix); this.m.setColorAt(this.n++, this.c.set(color)); }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; this.m.instanceColor.needsUpdate = true; }
}
class Lines {
  constructor(max, opacity) { const g = new THREE.BufferGeometry(); this.p = new Float32Array(max * 6); this.c = new Float32Array(max * 6); this.max = max; g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c, 3)); this.l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity })); this.l.frustumCulled = false; scene.add(this.l); this.k = new THREE.Color(); }
  start() { this.n = 0; } add(a, b, color) { if (this.n >= this.max) return; const i = this.n++ * 6; this.k.set(color); [a, b].forEach((q, j) => { this.p[i + j * 3] = q[0] * KM; this.p[i + j * 3 + 1] = q[1] * KM; this.p[i + j * 3 + 2] = q[2] * KM * UP; this.c.set([this.k.r, this.k.g, this.k.b], i + j * 3); }); }
  end() { const g = this.l.geometry; g.setDrawRange(0, this.n * 2); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true; }
}
const ball = new THREE.SphereGeometry(1, 10, 8), dReal = new Dots(ball, 400), dRead = new Dots(ball, 3000), dTrack = new Dots(new THREE.OctahedronGeometry(1), 800), dUnsure = new Dots(new THREE.SphereGeometry(1, 14, 10), 300, { transparent: true, opacity: 0.16, depthWrite: false }), trails = new Lines(24000, 0.6), stems = new Lines(1500, 0.28);
{ // sea, coast, distance rings, radar sites
  const line = (pts, color, opacity = 1) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity })); scene.add(l); return l; };
  fetch('coast.json').then(r => r.json()).then(c => c.forEach(s => line(s.map(([x, y]) => new THREE.Vector3(x, y, 0)), 0x4b7f86)));
  for (const r of [50, 100, 150]) line(Array.from({ length: 129 }, (_, i) => new THREE.Vector3(r * Math.cos(i / 64 * Math.PI), r * Math.sin(i / 64 * Math.PI), 0)), 0x25404a, 0.8);
  const text = (s, x, y, size = 5) => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.font = '600 34px system-ui'; g.fillStyle = '#86a3a8'; g.textAlign = 'center'; g.fillText(s, 128, 44); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); sp.scale.set(size * 4, size, 1); sp.position.set(x, y, 1); scene.add(sp); };
  [['50 km', 0, -50], ['100 km', 0, -100], ['San Francisco', -14, 18], ['San Jose', 43, -32], ['Sacramento', 78, 106], ['Monterey', 43, -113]].forEach(a => text(...a));
}
let radars, sites = []; const make = () => { sites.forEach(s => scene.remove(s)); sites = []; const was = radars; radars = RADARS.map((r, i) => { const k = new Radar(r); if (was) k.on = was[i].on; return k; });
  for (const r of radars) { const c = new THREE.Mesh(new THREE.ConeGeometry(2, 6, 4), new THREE.MeshBasicMaterial({ color: r.color })); c.rotation.x = Math.PI / 2; V([r.x, r.y, 1000], c.position); r.beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, r.maxR * KM, 0)]), new THREE.LineBasicMaterial({ color: r.color, transparent: true, opacity: 0.7 })); r.beam.position.copy(c.position); r.cone = c; scene.add(c, r.beam); sites.push(c, r.beam); } };
make();
$('radars').append(...radars.map((r, i) => { const l = document.createElement('label'); l.className = 'c'; l.innerHTML = `<input type="checkbox" checked><i style="background:#${r.color.toString(16)}"></i>${r.name}, every ${r.period} s`; l.firstChild.onchange = e => { radars[i].on = e.target.checked; }; return l; }));

let truth, tracker, simT, reads, win, series, switches, selected = null, last, live = false, rec, trailsReal;
const cfg = () => ({ filter: $('filter').value });
function reset() { tracker = new Tracker(cfg()); reads = []; win = []; series = []; switches = 0; selected = null; trailsReal = new Map(); }
function startRecording() { truth = new RecordedTruth(rec); simT = 0; reset(); }
const opts = () => ({ noise: +$('noise').value, detect: +$('detect').value, clutter: +$('clutter').value });
let nextScore = 0;
function step(dt) {
  simT += dt; if (!live && simT > truth.seconds) { startRecording(); return; }
  const g = truth.states(simT), o = opts();
  for (const r of radars) { const { meas, passed } = r.scan(g, simT, dt, o); for (const m of meas) { const q = m.truth && g.find(x => x.id === m.truth); reads.push({ z: m.z, real: !!q, t: simT, e: q ? Math.hypot(m.z[0] - q.p[0], m.z[1] - q.p[1], m.z[2] - q.p[2]) : 0 }); } tracker.process({ t: simT, meas, passed, sensor: r.name, period: r.period }); }
  if (simT >= nextScore || nextScore > simT + 2) { nextScore = simT + 1; tick(g); }
}
function tick(g) {
  const conf = tracker.confirmed(), s = score(conf, g.filter(x => radars.some(r => r.sees(x.p))), simT); switches += s.switches; s.t = simT; win.push(s); last = s;
  while (win[0].t < simT - 30) win.shift(); reads = reads.filter(m => m.t > simT - 30);
  for (const k of conf) { k.history.push(k.at(simT).x.slice(0, 3)); if (k.history.length > 100) k.history.shift(); }
  const here = new Set(); for (const a of g) { here.add(a.id); const h = trailsReal.get(a.id) || []; h.push(a.p); if (h.length > 100) h.shift(); trailsReal.set(a.id, h); } for (const k of trailsReal.keys()) if (!here.has(k)) trailsReal.delete(k);
  const n = win.reduce((a, w) => a + w.n, 0), eT = Math.sqrt(win.reduce((a, w) => a + w.se, 0) / n), R = reads.filter(m => m.real), eP = Math.sqrt(R.reduce((a, m) => a + m.e ** 2, 0) / R.length), f = x => Number.isFinite(x) ? Math.round(x) + ' m' : '–';
  series.push([eT, eP]); if (series.length > 150) series.shift(); $('eT').textContent = f(eT); $('eP').textContent = f(eP);
  $('rows').innerHTML = [['Aircraft in radar range', s.truths], ['Being tracked', s.n], ['Tracks with no aircraft', s.extra], ['Speed error', n ? Math.sqrt(win.reduce((a, w) => a + w.ve, 0) / n).toFixed(0) + ' m/s' : '–'], ['Honesty of uncertainty (3 is ideal)', n ? (win.reduce((a, w) => a + w.nees, 0) / n).toFixed(1) : '–'], ['Tracks that swapped aircraft', switches]].map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
  const c = $('chart'), W = c.width = c.clientWidth * 2, H = c.height = 128, x = c.getContext('2d'), top = Math.max(200, ...series.flat().filter(Number.isFinite)) * 1.15; x.font = '20px system-ui'; x.fillStyle = '#8ea5a8'; x.fillText(Math.round(top) + ' m', 0, 18);
  ['#5fd1a5', '#6fa8dc'].forEach((col, i) => { x.strokeStyle = col; x.lineWidth = 3; x.beginPath(); series.forEach((q, j) => { if (Number.isFinite(q[i])) x.lineTo(j / 150 * W, H - q[i] / top * H); }); x.stroke(); });
  const k = conf.find(t => t.id === selected); if (selected && !k) $('sel').textContent = 'That track was lost.';
  if (k) { const e = k.at(simT), v = Math.hypot(e.x[3], e.x[4]), g2 = s.matched.get(k.id), pc = q => `${(Math.hypot(q[0], q[1]) * 1.94384).toFixed(0)} kt`;
    $('sel').innerHTML = `<table><tr><td></td><td>Tracker thinks</td><td>&nbsp; Really</td></tr><tr><td>Aircraft</td><td>track ${k.id}</td><td>${g2 ? g2.cs.replace(/[<&]/g, '') : 'nothing there'}</td></tr><tr><td>Speed</td><td>${(v * 1.94384).toFixed(0)} kt</td><td>${g2 ? pc(g2.v) : ''}</td></tr><tr><td>Height</td><td>${(e.x[2] / 0.3048 / 1000).toFixed(1)}k ft</td><td>${g2 ? (g2.p[2] / 0.3048 / 1000).toFixed(1) + 'k ft' : ''}</td></tr><tr><td>Off by</td><td>${g2 ? Math.hypot(...[0, 1, 2].map(i => e.x[i] - g2.p[i])).toFixed(0) + ' m' : ''}</td><td></td></tr><tr><td>Chance it is turning</td><td>${(k.turning() * 100).toFixed(0)}%</td><td></td></tr></table>`; }
}
function draw() {
  const g = truth.states(simT), zoom = cam.position.distanceTo(ctl.target) / 230; [dReal, dRead, dTrack, dUnsure, trails, stems].forEach(d => d.start());
  if ($('sT').checked) for (const a of g) { dReal.add(a.p, 0.55 * zoom, 0xffffff); stems.add([a.p[0], a.p[1], 0], a.p, 0x9fb8bb); const h = trailsReal.get(a.id); if (h) for (let i = 1; i < h.length; i++) trails.add(h[i - 1], h[i], 0x53666a); }
  if ($('sM').checked) for (const m of reads) { const age = (simT - m.t) / 10; if (age < 1) dRead.add(m.z, 0.5 * zoom * (1 - age), m.real ? 0x6fa8dc : 0xe9705b); }
  if ($('sK').checked) for (const k of tracker.tracks) { const e = k.at(simT), sure = k.status === 'confirmed'; if (!sure) { dTrack.add(e.x, 0.5 * zoom, 0x2f5a4c); continue; }
    const col = new THREE.Color(0x5fd1a5).lerp(new THREE.Color(0xe9a15b), Math.min(1, k.turning() * 1.6)); dTrack.add(e.x, (k.id === selected ? 2 : 1.15) * zoom, k.id === selected ? 0xffffff : col); for (let i = 1; i < k.history.length; i++) trails.add(k.history[i - 1], k.history[i], 0x3d9b78);
    trails.add(e.x, [0, 1, 2].map(i => e.x[i] + 45 * e.x[i + 3]), col); if ($('sC').checked) dUnsure.add(e.x, [0, 1, 2].map(i => 3.37 * Math.sqrt(e.P[i][i]) * KM * (i === 2 ? UP : 1)), 0x5fd1a5); }
  [dReal, dRead, dTrack, dUnsure, trails, stems].forEach(d => d.end()); for (const r of radars) { r.beam.rotation.z = -r.az; r.beam.visible = r.on; r.cone.material.opacity = 1; r.cone.visible = r.on; }
  ctl.update(); ren.render(scene, cam);
}
let prev = performance.now();
function frame(now) { requestAnimationFrame(frame); if (now - prev < 30) return; let dt = Math.min(0.1, (now - prev) / 1000) * +$('speed').value; prev = now;
  if (live) { dt = edge + (now - edgeAt) / 1000 - LATE - simT; if (dt > 20) { simT += dt; reset(); dt = 0; } if (dt < 0.03) return draw(); dt = Math.min(dt, 1); } // catch up in small steps; start over after a long sleep
  const n = Math.ceil(dt / 0.1); for (let i = 0; i < n; i++) step(dt / n); draw(); }
let down; ren.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
ren.domElement.addEventListener('pointerup', e => { if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; let best = 22, v = new THREE.Vector3(); for (const k of tracker.confirmed()) { V(k.at(simT).x, v).project(cam); const d = Math.hypot((v.x + 1) / 2 * innerWidth - e.clientX, (1 - v.y) / 2 * innerHeight - e.clientY); if (d < best) { best = d; selected = k.id; } } });
const units = { noise: v => v + '×', detect: v => Math.round(v * 100) + '% of normal', clutter: v => v + '×', speed: v => v + '×' }, show = id => { $(id + 'V').textContent = units[id]($(id).value); }; for (const id in units) { $(id).oninput = () => show(id); show(id); }
$('filter').onchange = reset;
const presets = { normal: [1, 1, 1, [1, 1, 1]], storm: [1, 1, 20, [1, 1, 1]], blind: [1, 0.5, 1, [1, 1, 1]], one: [1, 1, 1, [1, 0, 0]] };
document.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { const [n, d, c, on] = presets[b.dataset.p]; $('noise').value = n; $('detect').value = d; $('clutter').value = c; Object.keys(units).forEach(show); [...$('radars').querySelectorAll('input')].forEach((x, i) => { x.checked = !!on[i]; radars[i].on = !!on[i]; }); }; });
fetch('results.json').then(r => r.json()).then(({ runs, results: r }) => { const q = k => r[k + ' | two filters'], p = q('normal'), s = q('clutter x10'), h = q('half detected'); $('bench').innerHTML = `${runs} runs each, on random numbers not used for tuning. Tracker error / one reading:<table><tr><td>Normal</td><td>${p.track.toFixed(0)} / ${p.plot.toFixed(0)} m</td></tr><tr><td>10× false alarms</td><td>${s.track.toFixed(0)} / ${s.plot.toFixed(0)} m</td></tr><tr><td>Half the detections</td><td>${h.track.toFixed(0)} / ${h.plot.toFixed(0)} m</td></tr></table>`; });

// Live aircraft only work through the small local server (serve.mjs), because the feed does not allow web pages to read it directly.
const here = ['localhost', '127.0.0.1'].includes(location.hostname);
let edge = 0, edgeAt = 0; // newest feed time, and when we got it
async function poll(t) { const r = await fetch('api/adsb'); if (!r.ok) throw new Error(r.status); const d = await r.json(); edge = t.ingest(d); edgeAt = performance.now(); $('src').firstChild.textContent = `Live from adsb.lol, shown ${LATE} s late. ${d.ac.length} aircraft in the feed. The first tracks take about half a minute. `; }
async function goLive(b) { b.disabled = true; try { const t = new LiveTruth([37.62, -122.38]); await poll(t); truth = t; live = true; simT = -LATE; reset(); b.remove(); $('speed').value = 1; $('speed').disabled = true; show('speed'); setInterval(() => poll(t).catch(() => {}), 10000); } catch { b.textContent = 'Live feed not available. Run node serve.mjs'; } }
rec = await (await fetch('recorded.json')).json(); startRecording();
$('src').textContent = `Playing ${Math.round(rec.seconds / 60)} minutes recorded from adsb.lol on ${new Date(rec.recorded).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}. `;
if (here) { const b = document.createElement('button'); b.textContent = 'Use live aircraft'; b.onclick = () => goLive(b); $('src').append(b); } else $('src').append('Live aircraft need the local version.');
requestAnimationFrame(frame);
