import { WebGLRenderer, Scene, PerspectiveCamera, Color, Vector3, HemisphereLight, DirectionalLight, PCFShadowMap, Group } from '../vendor/three.min.js';
import { World, EDGE, seasonAt } from './world.js';
import { Lights, isLit } from './lights.js';
import { Player } from './player.js';
import { Fx } from './fx.js';
import { Sound } from './audio.js';
import { voxMesh } from './vox.js';
import { OUTFITS, parlour, shirtSign } from './outfits.js';
import { heli as heliModel, note, bang } from './models.js';
import { clamp, lerp, damp, rand, pick, liters } from './util.js';

// ---------- tuning ----------
const HOP = 0.13;
const FILL = 1 / 44; // bladder per second
const DRAIN = 1 / 5.6;
const LITERS = 0.5; // in a full bladder
const TIER = 1.1; // seconds of uninterrupted stream per multiplier step
const MAX_MULT = 5;
const REACT = 0.4; // seconds in the light before you are caught
const PATIENCE = 13; // seconds without progress until the helicopter comes
const DIRS = { up: [0, 1, 0], down: [0, -1, Math.PI], left: [-1, 0, Math.PI / 2], right: [1, 0, -Math.PI / 2] };
const GOLD = ['#ffd21f', '#ffc61a', '#ffe15c'];

// ---------- scene ----------
const $ = (s) => document.querySelector(s);
const canvas = $('#c'), body = document.body.classList;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
const scene = new Scene();
const sky = new Color('#16224f');
const ambient = new HemisphereLight('#a3b2ff', '#5a5f92', 1.05);
scene.add(ambient);
const moon = new DirectionalLight('#cdd4ff', 1.0);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 50 });
moon.shadow.bias = -0.0006;
moon.shadow.normalBias = 0.03;
scene.add(moon, moon.target);
const camera = new PerspectiveCamera(28, 1, 1, 120);
const lights = new Lights(renderer, scene);
const world = new World(scene);
const fx = new Fx(scene);
const man = new Player(scene);
const sound = new Sound();
if (sound.muted) body.add('muted');

const alertMark = voxMesh(bang, false);
const notes = Array.from({ length: 5 }, () => { const n = voxMesh(note, false); n.visible = false; n.life = 0; return n; });
const chopper = new Group(), rotor = voxMesh(heliModel.rotor);
rotor.position.y = 0.86;
chopper.add(voxMesh(heliModel.body), rotor);
chopper.visible = false;
scene.add(alertMark, chopper, ...notes);

// the pub's back room, parked far away from the road
const ROOM = { x: 0, y: 0.38, z: 70 };
const room = voxMesh(parlour()), sign = voxMesh(shirtSign, false);
room.position.set(ROOM.x, 0, ROOM.z);
room.visible = false;
sign.scale.setScalar(1.05);
scene.add(room, sign);

// ---------- state ----------
const G = { state: 'title', t: 0, best: 0, zoom: 0.6, fov: 1 };
try { G.best = +localStorage.getItem('stoert.best') || 0; } catch { /* private mode */ }
const START = -2; // one stagger from the pub door
let worn = 0;
try { worn = Math.max(0, OUTFITS.findIndex((o) => o.id === localStorage.getItem('stoert.outfit'))); } catch { /* private mode */ }
man.dress(OUTFITS[worn]);
const cam = new Vector3(), v3 = new Vector3();

function reset() {
  world.reset();
  fx.clear();
  man.reset();
  Object.assign(G, {
    state: 'title', x: START, r: 0, px: START, pz: 0, py: 0.1, fromX: START, fromR: 0, fromY: 0.1, hopT: 1, queue: null, hops: 0, max: 0, face: 'up',
    tank: 0.55, full: 0, score: 0, shown: -1, hold: false, spent: false, pee: 0, run: 0, startTank: 0, mult: 1, expo: 0, lit: false, stun: 0,
    still: 0, heli: null, emit: 0, flowerT: 0, noteT: 0, noteN: 0, cause: null, dieT: 0, shake: 0, house: null, peeing: false, pub: null, route: [], tip: null,
  });
  cam.set(START, 0, 0);
  chopper.visible = false;
  notes.forEach((n) => (n.visible = false));
  document.body.className = `title${sound.muted ? ' muted' : ''}`;
  $('#hint').style.opacity = '';
}

// ---------- actions ----------
function move(dir, auto) {
  if (G.state === 'pub') { if (dir === 'left') wear(-1); else if (dir === 'right') wear(1); else leavePub(); return; }
  if (!auto) G.route.length = 0;
  if (G.state === 'title') { G.state = 'play'; body.remove('title'); }
  if (G.state !== 'play' || G.stun > 0) return;
  if (G.hopT < 1) { G.queue = dir; return; }
  const [dx, dr, rot] = DIRS[dir], x = G.x + dx, r = G.r + dr, tile = world.tile(x, r);
  G.face = dir;
  man.rot = rot;
  endPee();
  if (Math.abs(x) > EDGE || r < -1 || tile?.solid || world.hit(x, r)?.v < 0.3) {
    sound.play('bump');
    man.sq = 0.5;
    if (tile) tile.wob = 0.7;
    return;
  }
  if (G.house) { G.house.open = 1; const h = G.house; setTimeout(() => (h.open = 0), 260); G.house = null; man.root.visible = true; }
  G.fromX = G.px; G.fromR = -G.pz; G.fromY = G.py;
  G.x = x; G.r = r; G.hopT = 0;
  if (++G.hops === 3) body.add('moved');
  if (r > G.max) { G.max = r; G.still = 0; }
  if (tile?.kind === 'house' || tile?.kind === 'pub') { tile.open = 1; sound.play('door'); }
  sound.play('hop');
  world.ensure(r + 26);
  world.trim(r - 9);
}

function landed() {
  man.sq = 0.55;
  const tile = world.tile(G.x, G.r);
  if (world.row(G.r)?.type === 'grass') fx.burst(G.x, G.py + 0.05, -G.r, 4, seasonAt(G.r) === 2 ? ['#fff'] : ['#7cc95f', '#56a746'], { speed: 1, size: 0.07 });
  if (tile?.kind === 'beer') {
    tile.mesh.visible = false;
    world.row(G.r).tiles.delete(G.x);
    G.tank = Math.min(1, G.tank + 0.3);
    sound.play('beer');
    man.sq = 1;
    fx.burst(G.x, 0.6, -G.r, 18, ['#fffbe8', '#ffb21a', '#fff'], { speed: 2 });
  }
  if (tile?.kind === 'house') { tile.open = 0; G.house = tile; man.root.visible = false; sound.play('door'); }
  if (tile?.kind === 'pub') return enterPub(tile);
  if (G.route.length && !G.queue) return move(G.route.shift(), true);
  if (G.queue) { const q = G.queue; G.queue = null; move(q); }
}

// ---------- the pub ----------
function enterPub(tile) {
  Object.assign(G, { state: 'pub', pub: { tile, phase: 'in', t: 0 }, queue: null, hold: false });
  G.route.length = 0;
  man.root.visible = false;
  tile.open = 0;
  body.add('fade');
}

function leavePub() {
  if (G.pub?.phase !== 'room') return;
  G.pub.phase = 'out'; G.pub.t = 0;
  sound.play('door');
  body.add('fade');
}

function wear(step) {
  if (G.pub?.phase !== 'room') return;
  worn = (worn + step + OUTFITS.length) % OUTFITS.length;
  const o = OUTFITS[worn];
  man.dress(o);
  man.spin = -step * Math.PI * 2;
  man.sq = 0.9;
  try { localStorage.setItem('stoert.outfit', o.id); } catch { /* private mode */ }
  sound.play('outfit', worn);
  fx.burst(ROOM.x, ROOM.y + 0.5, ROOM.z, 30, [...o.colors, '#fff'], { speed: 2.3, floor: 0.03 });
  label();
}

function label() {
  const el = $('#outfit');
  el.innerHTML = `<b>${OUTFITS[worn].name}</b>`;
}

/** Inside or outside: swaps light, camera and the man himself. */
function indoors(on) {
  room.visible = on;
  ambient.color.set(on ? '#ffe2b8' : '#a3b2ff');
  ambient.groundColor.set(on ? '#8a5a3a' : '#5a5f92');
  moon.color.set(on ? '#ffdca8' : '#cdd4ff');
  body.toggle('pub', on);
  man.root.visible = true;
  man.rot = man.yaw = Math.PI;
}

function pubStep(dt) {
  const p = G.pub;
  p.t += dt;
  if (p.phase === 'in' && p.t > 0.3) { p.phase = 'room'; indoors(true); label(); body.remove('fade'); man.sq = 0.6; }
  if (p.phase === 'out' && p.t > 0.3) {
    indoors(false);
    const x = -EDGE;
    Object.assign(G, { state: 'play', pub: null, x, r: 0, px: x, pz: 0, py: world.row(0).y, fromX: x, fromR: 0, hopT: 1, face: 'down', still: 0, hold: false, spent: false });
    cam.set(x * 0.55, 0, 0);
    p.tile.open = 1;
    setTimeout(() => (p.tile.open = 0), 450);
    body.remove('fade');
  }
}

/** Shortest way from the man to a tile where goal(x, r) holds, as a list of directions. */
function findWay(goal, rMin, rMax, solid = (x, r) => world.tile(x, r)?.solid) {
  const seen = new Set([`${G.x},${G.r}`]), todo = [[G.x, G.r, []]];
  while (todo.length) {
    const [x, r, way] = todo.shift();
    if (goal(x, r)) return way;
    for (const d in DIRS) {
      const nx = x + DIRS[d][0], nr = r + DIRS[d][1], k = `${nx},${nr}`;
      if (seen.has(k) || Math.abs(nx) > EDGE || nr < rMin || nr > rMax || solid(nx, nr)) continue;
      seen.add(k);
      todo.push([nx, nr, [...way, d]]);
    }
  }
  return null;
}

/** Tapping the pub walks him there. */
function walkToPub() {
  if (G.r > 2 || G.r < -1 || world.tile(-EDGE, 1)?.kind !== 'pub') return false;
  const way = findWay((x, r) => x === -EDGE && r === 1, -1, 3);
  if (!way?.length) return false;
  G.route = way;
  if (G.hopT >= 1) move(G.route.shift(), true);
  return true;
}

// ---------- cows ----------
function tipCow() {
  const { cow, dx, dr } = G.tip;
  if (!world.row(cow.r)) { G.tip = null; return; }
  cow.wob = 1.4; // swaying, waiting for a gap in the traffic
  const fromX = cow.x, fromR = cow.r;
  // never let a cow wall him in
  const passable = (x, r) => !!findWay((a, b) => b === Math.max(r, G.r) + 3, Math.max(-1, G.r - 7), r + 4, (a, b) => (a === x && b === r) || (!(a === fromX && b === fromR) && world.tile(a, b)?.solid));
  const where = world.tip(cow, dx, dr, G, passable);
  if (!where) return;
  G.tip = null;
  cow.wet = 0; cow.wob = 0;
  if (G.peeing) G.target = { d: G.face, tile: null };
  const prize = (cow.done ? 0 : 0.2) + (where === 'grass' ? 0 : 0.3);
  cow.done = true;
  if (G.peeing) G.run += prize; else G.score += prize;
  sound.play('moo');
  floatText('Muh!', where !== 'grass');
}

function cowLanded(cow) {
  cow.landed = false;
  const y = world.row(cow.r).y;
  sound.play('thud');
  G.shake = Math.max(G.shake, calm ? 0 : 0.16);
  fx.burst(cow.x, y + 0.1, -cow.r, 20, world.row(cow.r).type === 'grass' ? ['#7cc95f', '#56a746', '#fff'] : ['#c9cedb', '#8d93a6', '#fff'], { speed: 2.2 });
}

function aim() {
  for (const d of [G.face, 'up', 'left', 'right', 'down']) {
    const tile = world.tile(G.x + DIRS[d][0], G.r + DIRS[d][1]);
    if (tile?.solid) return { d, tile };
  }
  return { d: G.face, tile: null };
}

function startPee() {
  G.peeing = true; G.pee = 0; G.run = 0; G.mult = 1; G.startTank = G.tank; G.flowerT = 0;
  G.target = G.house ? { d: 'up', tile: null } : aim();
  G.face = G.target.d;
  man.rot = DIRS[G.face][2];
  body.add('peed', 'peeing');
}

function endPee(empty) {
  if (!G.peeing) return;
  G.peeing = false;
  body.remove('peeing');
  if (empty && G.startTank > 0.45) G.run += 0.5;
  G.score += G.run;
  if (G.run > 0.04) floatText(`+${liters(Math.max(G.run, 0.1))} L`, empty);
  if (G.run > 0.04) { const s = $('#score'); s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump'); }
  G.run = 0;
  $('#mult').className = '';
}

function bonus(tile) {
  tile.done = true;
  G.run += 0.2;
  const x = tile.x, z = -tile.r, y = world.row(tile.r).y;
  sound.play('done');
  for (let i = 0; i < 9; i++) fx.bloom(x + rand(-0.62, 0.62), y, z + rand(0.3, 0.68) * pick([-1, 1]), 1.1);
  const puff = (c, h = 0.8) => fx.burst(x, h, z, 22, c, { speed: 2.4 });
  switch (tile.kind) {
    case 'tree': case 'bush': case 'fir': tile.grow = 1.28; puff([['#57c46a', '#ff9ecb'], ['#f6b73c', '#e2542f'], ['#fff', '#cfe0fb']][seasonAt(tile.r)], 1); break;
    case 'snowman': { // congratulations, you melted your own cover
      tile.solid = false;
      const occ = world.row(tile.r).occ;
      occ.splice(occ.indexOf(tile.occ), 1);
      puff(['#fff', '#cfe0fb', '#ffe15c'], 0.3);
      break;
    }
    case 'radar': flash(); puff(['#fff', '#ffd21f', '#ff3b3b']); G.run += 0.3; break;
    default: tile.grow = 1.15; puff(['#ffe15c', '#fff', '#ff9ecb']);
  }
}

function zap(tile) {
  endPee();
  G.stun = 1; G.spent = true;
  man.zap = 1;
  tile.wob = 2;
  sound.play('zap');
  flash();
  navigator.vibrate?.([40, 30, 40, 30, 80]);
  fx.burst(tile.x, 0.5, -tile.r, 40, ['#fff', '#9ad7ff', '#ffe45c'], { speed: 4, glow: true });
}

function die(cause) {
  if (G.state !== 'play') return;
  endPee();
  G.state = 'dying'; G.cause = cause; G.dieT = 0; G.queue = null;
  G.shake = calm ? 0 : cause === 'squash' ? 0.5 : 0.2;
  navigator.vibrate?.(cause === 'squash' ? 200 : [60, 50, 60]);
  if (cause === 'squash') { man.flat = 1; sound.play('squash'); fx.burst(G.px, 0.2, G.pz, 26, ['#ffd21f', ...man.outfit.colors], { speed: 3 }); }
  if (cause === 'caught') { sound.play('caught'); man.sq = 1; man.rot = Math.PI; }
  if (cause === 'burst') { sound.play('burst'); man.rot = Math.PI; }
}

function gameOver() {
  G.state = 'over'; G.overT = G.t;
  const record = G.score > G.best + 0.049;
  if (record) { G.best = G.score; try { localStorage.setItem('stoert.best', G.best); } catch { /* private mode */ } }
  $('#result b').textContent = liters(G.score);
  $('#best').textContent = record ? 'Rekord!' : G.best ? `Rekord ${liters(G.best)} L` : '';
  $('#best').className = record ? 'new' : '';
  const colors = ['#ff4438', '#2f9bff', '#ffab00', '#26b36a', '#ff6fb1', '#ff4438'];
  $('#autos').innerHTML = [...'AUTOS!'].map((c, i) => `<div class="lc${c === '!' ? ' bang' : ''}" style="--c:${colors[i]};--d:${(5 - i) * 0.1}s"><span>${c}</span><i></i></div>`).join('');
  for (let i = 0; i < 6; i++) setTimeout(() => G.state === 'over' && sound.play('letter', i), i * 100 + 180);
  body.add('over');
  body.toggle('anyway', G.cause === 'burst');
}

function restart() {
  if (G.state !== 'over' || G.t - G.overT < 0.9) return;
  G.state = 'wipe';
  sound.play('beer');
  const w = $('#wipe');
  w.className = 'in';
  setTimeout(() => {
    reset();
    G.state = 'play'; // straight back in
    body.remove('title');
    w.className = 'out';
    setTimeout(() => (w.className = ''), 520);
  }, 440);
}

// ---------- input ----------
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
const press = () => { sound.unlock(); if (G.state === 'pub') return; G.hold = true; if (G.state === 'title') { G.state = 'play'; body.remove('title'); } };
const release = () => { G.hold = false; G.spent = false; };
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const dir = KEYS[e.code], go = dir || e.code === 'Space' || e.code === 'Enter';
  if (!go) { if (e.code === 'KeyM') toggleMute(); return; }
  if (document.activeElement?.id === 'mute' && !dir) return; // let the button work
  e.preventDefault();
  if (e.repeat) return;
  sound.unlock();
  if (G.state === 'over') restart();
  else if (G.state === 'pub' && !dir) { if (!document.activeElement?.closest('#wardrobe')) leavePub(); else document.activeElement.click(); }
  else if (dir) move(dir);
  else if (e.code === 'Space') press();
});
addEventListener('keyup', (e) => { if (e.code === 'Space') release(); });
addEventListener('blur', release);

// touch and mouse: tap hops forward, swipe hops anywhere, holding opens the floodgates
let touch = null;
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (touch) return;
  canvas.setPointerCapture(e.pointerId);
  touch = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false, timer: setTimeout(() => { if (touch && !touch.done) { touch.done = touch.held = true; press(); } }, 210) };
  if (G.hopT >= 1) man.sq = Math.max(man.sq, 0.25);
});
canvas.addEventListener('pointermove', (e) => {
  if (!touch || touch.id !== e.pointerId) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  if (Math.hypot(dx, dy) < (touch.held ? 46 : 22)) return;
  clearTimeout(touch.timer);
  if (touch.held) release();
  touch.held = false;
  touch.done = true;
  touch.x = e.clientX; touch.y = e.clientY;
  if (!touch.swiped) { touch.swiped = true; move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'); }
});
function tap(x, y) {
  if (G.state === 'pub') return wear(x < innerWidth * 0.4 ? -1 : 1);
  const [dx, dy] = project(-EDGE, 1, -0.7);
  const size = innerHeight / 9;
  if ((G.state === 'title' || G.state === 'play') && Math.abs(x - dx) < size * 0.6 && Math.abs(y - dy) < size && walkToPub()) return;
  move('up');
}
const lift = (e) => {
  if (!touch || touch.id !== e.pointerId) return;
  clearTimeout(touch.timer);
  if (touch.held) release(); else if (!touch.done && e.type === 'pointerup') tap(e.clientX, e.clientY);
  touch = null;
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
const tank = $('#tank');
tank.addEventListener('pointerdown', (e) => { e.preventDefault(); tank.setPointerCapture(e.pointerId); press(); });
for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) tank.addEventListener(k, release);
addEventListener('contextmenu', (e) => e.preventDefault());
$('#over').addEventListener('click', restart);
const toggleMute = () => { sound.unlock(); sound.setMuted(!sound.muted); body.toggle('muted', sound.muted); };
$('#mute').addEventListener('click', toggleMute);
$('#prev').addEventListener('click', () => wear(-1));
$('#next').addEventListener('click', () => wear(1));
$('#ok').addEventListener('click', leavePub);

// ---------- pinned DOM ----------
function project(x, y, z) {
  v3.set(x, y, z).project(camera);
  return [(v3.x * 0.5 + 0.5) * innerWidth, (-v3.y * 0.5 + 0.5) * innerHeight];
}
function floatText(text, big) {
  const el = document.createElement('div'), [x, y] = project(G.px, 1.3, G.pz);
  el.className = `float${big ? ' big' : ''}`;
  el.textContent = text;
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  $('#world-ui').append(el);
  setTimeout(() => el.remove(), 1250);
}
function flash() { if (calm) return; const f = $('#flash'); f.className = ''; void f.offsetWidth; f.className = 'go'; }

const wave = $('#wave'), wave2 = $('#wave2');
function drawTank(t) {
  const level = 120 - G.tank * 108, amp = 2.5 + (G.peeing ? 2 : 0) + man.sq * 5;
  const path = (ph, a, off) => {
    let d = `M0 124V${level}`;
    for (let x = 0; x <= 100; x += 10) d += `L${x} ${(level + off + Math.sin(x * 0.075 + t * ph) * a).toFixed(1)}`;
    return `${d}V124Z`;
  };
  wave.setAttribute('d', path(4.2, amp, 1.5));
  wave2.setAttribute('d', path(-3.1, amp * 1.3, -2.5));
  tank.classList.toggle('urgent', G.tank > 0.85 && G.state === 'play');
  tank.classList.toggle('down', G.hold);
}

// ---------- simulation ----------
function stream(dt) {
  const [dx, dr] = DIRS[G.face], tile = G.target.tile, p = clamp(G.pee / 1.2, 0.45, 1), row = world.row(G.r);
  const season = row?.season, onRoad = world.row(G.r + dr)?.type !== 'grass';
  G.emit += dt * 110;
  while (G.emit > 1) {
    G.emit--;
    const sway = Math.sin(G.t * 3.1) * 0.13 + rand(-0.03, 0.03), T = tile ? 0.27 : 0.36;
    const dist = (tile ? (tile.occ ? 0.56 : 0.9) : 0.8 * p) + rand(-0.03, 0.03), floor = tile ? G.py + 0.24 : world.row(G.r + (dist > 0.5 ? dr : 0))?.y ?? 0;
    const y = G.py + 0.34, x = G.px + dx * 0.16, z = G.pz - dr * 0.16, run = (dist - 0.16) / T;
    const vx = dx * run + dr * sway, vz = -dr * run + dx * sway, k = dt * rand();
    fx.spawn({ x: x + vx * k, y, z: z + vz * k, vx, vz, vy: (floor - y + 4.5 * T * T) / T, size: 0.055, color: pick(GOLD), life: 1, floor, glow: true, stretch: 0.022, onLand: splash });
  }
  function splash(o) {
    const gy = tile ? world.row(tile.r)?.y ?? 0 : floor0();
    if (Math.random() < 0.35) fx.puddle(o.x - dx * (tile ? rand(0.02, 0.16) : 0) + rand(-0.16, 0.16), gy + 0.004, o.z + dr * (tile ? rand(0.02, 0.16) : 0) + rand(-0.16, 0.16), rand(0.08, 0.2), season === 2 ? '#ffe23d' : '#e8b62a');
    if (Math.random() < 0.3) fx.spawn({ x: o.x, y: o.floor + 0.04, z: o.z, vx: rand(-0.9, 0.9) - dx * (tile ? 0.6 : 0), vz: rand(-0.9, 0.9) + dr * (tile ? 0.6 : 0), vy: rand(0.8, 2), size: rand(0.03, 0.06), color: pick(GOLD), life: 0.4, floor: gy, glow: true });
  }
  function floor0() { return world.row(G.r + dr)?.y ?? 0; }
  G.flowerT -= dt;
  if (G.flowerT < 0 && !onRoad && G.pee > 0.4) {
    G.flowerT = 0.2 - G.mult * 0.022;
    const a = rand(6.3), d = rand(0.15, 0.3 + G.mult * 0.09);
    fx.bloom(G.px + dx * 0.72 + Math.cos(a) * d, world.row(G.r + dr)?.y ?? 0.1, G.pz - dr * 0.72 + Math.sin(a) * d, 0.8 + G.mult * 0.07);
  }
}

function pee(dt) {
  G.pee += dt;
  const used = Math.min(G.tank, DRAIN * dt);
  G.tank -= used;
  const house = G.house && !G.house.done;
  const mult = Math.min(MAX_MULT, 1 + Math.floor(G.pee / TIER) + (house ? 2 : 0));
  if (mult !== G.mult) {
    if (mult > 1) { sound.play('level', mult); const m = $('#mult'); m.className = 'on'; m.innerHTML = `<b class="pop" style="font-size:${0.8 + mult * 0.2}em">×${mult}</b>`; }
    G.mult = mult;
  }
  G.run += used * LITERS * mult;
  if (G.house) {
    G.house.rock = true;
    if (Math.random() < dt * 22) fx.spawn({ x: G.x + rand(-0.4, 0.4), y: 1.6, z: -G.r, vx: rand(-0.6, 0.6), vz: 0.3, vy: rand(1.5, 2.8), g: 2, size: rand(0.07, 0.13), color: pick(['#ff4d6d', '#ffd21f', '#ff9ecb']), life: 1.1, glow: true });
  } else {
    stream(dt);
    const k = G.target.tile;
    if (k && (!k.done || k.kind === 'cow') && G.pee > 0.25) {
      k.wet += dt;
      k.wob = Math.max(k.wob, 0.35);
      if (k.kind === 'snowman') k.grow = 1 - k.wet * 0.9;
      if (k.kind === 'fence') { if (k.wet > 0.2) { k.wet = 0; zap(k); return; } } else if (k.kind === 'cow') { if (k.wet >= 0.8 && !G.tip) G.tip = { cow: k, dx: DIRS[G.face][0], dr: DIRS[G.face][1] }; } else if (k.wet >= 1) bonus(k);
    }
  }
  if (G.tank <= 0.0001) {
    G.tank = 0; G.spent = true;
    if (house) G.house.done = true;
    const big = G.startTank > 0.45;
    endPee(true);
    if (big) { sound.play('aah'); man.sq = 1; fx.burst(G.px, 0.7, G.pz, 34, ['#ffe15c', '#ff9ecb', '#9ad7ff', '#fff'], { speed: 3.2, glow: true }); }
  }
}

function helicopter(dt) {
  G.still += dt;
  let h = G.heli;
  if (!h && G.still > PATIENCE && G.hops) h = G.heli = { x: G.px + pick([-1, 1]) * 15, z: G.pz - 7, r: G.max, v: 3.4, a: 0 };
  if (!h) return null;
  const leave = G.max >= h.r + 3 || G.state !== 'play' && G.cause !== 'caught';
  const dx = G.px - h.x, dz = G.pz - h.z, d = Math.hypot(dx, dz) || 1;
  if (leave) { h.z -= 9 * dt; h.a = lerp(h.a, 0, damp(5, dt)); if (h.z < G.pz - 26) { G.heli = null; chopper.visible = false; return null; } }
  else { const s = Math.min(d, h.v * dt); h.x += (dx / d) * s; h.z += (dz / d) * s; h.v = d < 6 ? 1.55 : 3.4; h.a = lerp(h.a, 1, damp(3, dt)); }
  chopper.visible = true;
  chopper.position.set(h.x - 1.6, 5.2 + Math.sin(G.t * 2) * 0.15, h.z - 2.6);
  chopper.rotation.y = lerp(chopper.rotation.y, Math.atan2(-dz, dx), damp(2, dt));
  chopper.rotation.z = -0.1;
  rotor.rotation.y = G.t * 31;
  if (!(h.snd > G.t)) { h.snd = G.t + 0.15; sound.play('heli', clamp(1 - d / 16)); }
  return { x: h.x, z: h.z, dir: 0, half: 4, range: 1.55, color: [0.85, 0.95, 1.2], power: h.a * 1.3, top: true };
}

function step(dt) {
  G.t += dt;
  if (G.pub) { G.still = 0; pubStep(dt); }
  const live = G.state === 'play', t = G.t;
  const slowTo = G.state === 'dying' || G.state === 'over' ? (G.cause === 'caught' ? 0 : G.cause === 'squash' ? 0.35 : 1) : 1;
  world.slow = lerp(world.slow, slowTo, damp(7, dt));
  world.update(dt, t, G, (name) => live && sound.play(name));

  // hopping
  if (G.hopT < 1 && G.state !== 'over') {
    G.hopT = Math.min(1, G.hopT + dt / HOP);
    const k = G.hopT;
    G.px = lerp(G.fromX, G.x, k); G.pz = -lerp(G.fromR, G.r, k); G.py = lerp(G.fromY, world.row(G.r)?.y ?? 0, k);
    if (k === 1 && live) landed();
  }
  G.stun = Math.max(0, G.stun - dt);

  if (G.tip && live) tipCow();
  for (let r = G.r - 3; r <= G.r + 3; r++) for (const k of world.row(r)?.tiles.values() ?? []) if (k.landed) cowLanded(k);

  // what can see him?
  const list = world.lights(t, G.px, G.r - 7, G.r + 19, 15);
  let lit = false, heliLit = false;
  if (!G.house) for (const [L, occ] of list) if (Math.abs(L.z - G.pz) < 5 && isLit(L, G.px, G.pz, occ)) { lit = true; break; }
  const search = helicopter(dt);
  if (search) { list.push([search, []]); heliLit = live && !(G.house && !G.house.done) && isLit(search, G.px, G.pz, []); }
  G.lit = lit || heliLit;

  if (live) {
    if (world.hit(G.px, Math.round(-G.pz))?.v >= 0.3) die('squash');
    else if (G.hopT >= 1 && G.stun <= 0) {
      if (G.hold && !G.spent && !G.peeing && G.tank > 0.02) startPee();
      else if (!G.hold && G.peeing) endPee();
      if (G.peeing) pee(dt);
    }
    if (!G.peeing && G.state === 'play') {
      G.tank = Math.min(1, G.tank + FILL * dt * (G.hops ? 1 : 0.25));
      G.full = G.tank >= 1 ? G.full + dt : 0;
      if (G.full > 2.6) die('burst');
    }
    // in the spotlight
    const rate = G.lit && G.peeing ? 1 / REACT : heliLit ? 1 / 1.3 : -3;
    const before = G.expo;
    G.expo = clamp(G.expo + rate * dt);
    if (before === 0 && G.expo > 0) sound.play('alert');
    if (G.expo >= 1) die('caught');
  }
  if (G.state === 'dying') {
    G.dieT += dt;
    if (G.cause === 'burst') for (let i = 0; i < 3; i++) { const a = rand(6.3), s = rand(0.8, 2.6); fx.spawn({ x: G.px, y: G.py + 0.35, z: G.pz, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rand(1, 4.5), size: rand(0.06, 0.12), color: pick(GOLD), life: 0.9, floor: G.py, glow: true }); }
    if (G.dieT > (G.cause === 'squash' ? 0.75 : 1.25)) gameOver();
  }

  // whistling innocently
  const lid = G.lit && !G.peeing && G.state === 'play' && G.hopT >= 1 && !G.house;
  G.noteT -= dt;
  if (lid && G.noteT < 0) {
    G.noteT = 0.24;
    const n = notes[G.noteN++ % notes.length];
    n.life = 1; n.visible = true; n.position.set(G.px + 0.2, G.py + 1.05, G.pz);
    sound.play('whistle', G.noteN);
  }
  for (const n of notes) if (n.visible) { n.life -= dt * 1.1; n.position.y += dt * 0.9; n.position.x += Math.sin(n.life * 9) * dt * 0.8; n.scale.setScalar(Math.min(1, n.life * 2) * 1.1); if (n.life <= 0) n.visible = false; }

  const mode = G.state === 'dying' || G.state === 'over' ? G.cause : G.peeing ? 'pee' : lid ? 'lit' : 'idle';
  man.hop = G.hopT;
  const inside = body.contains('pub');
  if (inside) man.rot = Math.PI + Math.sin(t * 0.9) * 0.45;
  man.update(dt, inside ? { ...ROOM, mode: 'idle', urge: 0 } : { x: G.px, y: G.py, z: G.pz, mode, urge: G.tank });
  sign.visible = !inside && world.tile(-EDGE, 1)?.kind === 'pub';
  sign.position.set(-EDGE, 1.85 + Math.sin(t * 2.6) * 0.08, -0.3);
  sign.rotation.y = 0.2 + Math.sin(t * 1.7) * 0.5;
  const ex = G.cause === 'caught' ? 1 : G.expo;
  alertMark.visible = ex > 0.02 && G.state !== 'title';
  alertMark.position.set(G.px, G.py + 1.3 + Math.sin(t * 30) * 0.02, G.pz);
  alertMark.scale.setScalar(0.5 + ex * 0.9);
  fx.update(dt);

  let near = 0;
  for (let r = G.r - 3; r <= G.r + 3; r++) for (const c of world.row(r)?.cars ?? []) near = Math.max(near, 1 - (Math.max(0, Math.abs(c.x - G.px) - c.len / 2) + Math.abs(r - G.r) * 1.2) / 7);
  sound.update(G.peeing, clamp(G.pee / 4.5), live ? near * world.slow : 0);
  return list;
}

// ---------- rendering ----------
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function drawRoom() {
  const a = camera.aspect, tan = Math.tan((camera.fov * Math.PI) / 360);
  const dist = Math.max(2.5 / a, 3.5) / 2 / tan, y = a < 1 ? 1.05 : 1.02;
  camera.position.set(ROOM.x + dist * 0.06, y + dist * 0.16, ROOM.z + dist);
  camera.lookAt(ROOM.x, y, ROOM.z);
  moon.target.position.set(ROOM.x, 0, ROOM.z);
  moon.position.set(ROOM.x - 5, 11, ROOM.z + 9);
  lights.begin();
  lights.add({ x: ROOM.x, z: ROOM.z, dir: 0, half: 4, range: 3.4, color: [0.5, 0.36, 0.17], top: true }, []);
  lights.render(ROOM.x, ROOM.z);
  renderer.setClearColor('#2a1a10', 1);
  renderer.render(scene, camera);
}

function draw(dt, list) {
  if (body.contains('pub')) return drawRoom();
  const close = G.state === 'title' ? 0.68 : G.state === 'dying' || G.state === 'over' ? 0.62 : G.peeing ? 0.93 - clamp(G.pee / 5) * 0.14 : 1;
  G.zoom = lerp(G.zoom, close, damp(G.state === 'dying' ? 6 : 3, dt));
  const k = damp(5.5, dt), follow = G.state === 'dying' || G.state === 'over' || G.state === 'title' ? 1 : 0.55;
  cam.x = lerp(cam.x, G.px * follow, k);
  cam.z = lerp(cam.z, G.pz, k);
  // enough lanes on a wide screen, all columns on a phone
  const tan = Math.tan((camera.fov * Math.PI) / 360), a = camera.aspect;
  const dist = (Math.max(9.4 / a, 10.8) / 2 / tan) * G.zoom;
  const ahead = (G.state === 'title' ? 0.9 : G.state === 'dying' ? -0.4 : G.state === 'over' ? -2.5 - clamp(1 - a) * 2.5 : 1.7 + clamp(1 - a) * 3.2) * G.zoom;
  G.shake = Math.max(0, G.shake - dt * 1.1);
  const sh = G.shake * 0.5, fx0 = cam.x + rand(-sh, sh), fz0 = cam.z - ahead + rand(-sh, sh);
  camera.position.set(fx0 + dist * 0.2, dist * 0.81, fz0 + dist * 0.55);
  camera.lookAt(fx0, 0.3, fz0);
  const sx = Math.round(cam.x * 4) / 4, sz = Math.round((cam.z - 4) * 4) / 4;
  moon.target.position.set(sx, 0, sz);
  moon.position.set(sx - 9, 20, sz + 7);

  lights.begin();
  for (const [L, occ] of list) {
    // the man throws a shadow too, he just can't hide behind himself
    const self = !L.top && Math.abs(L.z - G.pz) < 5 && !G.house && !man.flat ? [...occ, { x: G.px, z: G.pz, hx: 0.17, hz: 0.14 }] : occ;
    lights.add(L, self);
  }
  lights.render(cam.x, cam.z - 7);
  renderer.setClearColor(sky, 1);
  renderer.render(scene, camera);

  // DOM
  const total = G.score + G.run;
  if (Math.abs(total - G.shown) > 0.01) { G.shown = total; $('#score b').textContent = liters(total); }
  drawTank(G.t);
  document.documentElement.style.setProperty('--bliss', (G.peeing ? clamp(G.pee / 5.5) * 0.55 : 0).toFixed(2));
  if (G.hops < 4 && G.state !== 'pub') {
    const c = project(G.px, 0.3, G.pz), i = $('#arrows').children;
    [[0, 1.25], [1.15, 0], [0, -1.1], [-1.15, 0]].forEach(([x, r], n) => { const q = project(G.px + x, 0.3, G.pz - r); i[n].style.left = `${q[0] - c[0]}px`; i[n].style.top = `${q[1] - c[1]}px`; });
    $('#arrows').style.transform = `translate(${c[0]}px, ${c[1]}px)`;
  }
  if (G.peeing) { const q = project(G.px, G.house ? 2.5 : 1.75, G.pz); $('#mult').style.transform = `translate(${q[0]}px, ${q[1]}px)`; }
}

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (window.__manual) return;
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  draw(dt, step(dt));
}

reset();
resize();
// handles for the automated play test
window.__game = { G, wear, leavePub, renderer, restartNow: () => { reset(); G.state = 'play'; body.remove('title'); }, world, step, draw, move, press, release, restart, man, isLit };
requestAnimationFrame(frame);
