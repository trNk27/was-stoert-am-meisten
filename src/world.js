// Endless strip world. Row r sits at z = -r. Columns -4..4 are playable.
import { Group, Mesh } from '../vendor/three.min.js';
import { voxGeo, voxMaterial, voxMesh } from './vox.js';
import { VEHICLES, PROPS, tree, fir, cowHead, beer, outhouse, pub, pubDoor, groundDetail } from './models.js';
import { rand, randInt, pick, pickW, chance, clamp, lerp, damp } from './util.js';

export const EDGE = 4;
const WRAP = 25;
const GRASS = [['#63b64f', '#5aab48'], ['#b79a3f', '#ab8f39'], ['#c3d0ea', '#b6c5e3']];
export const seasonAt = (r) => Math.floor((Math.max(r, 0) + 12) / 46) % 3;

export class World {
  constructor(scene) {
    this.scene = scene;
    this.rows = new Map();
    this.reset();
  }

  reset() {
    for (const r of [...this.rows.keys()]) this.drop(r);
    this.top = -9;
    this.path = 0;
    this.lastHouse = 0;
    this.slow = 1; // all traffic is multiplied by this; 0 once the player is caught
    this.plan = [];
    for (let r = -9; r <= 3; r++) this.plan.push({ type: 'grass', start: true });
    this.plan.push({ type: 'road', lanes: 1, i: 0, easy: true });
    for (let i = 0; i < 4; i++) this.plan.push({ type: 'grass' });
    this.plan.push({ type: 'road', lanes: 1, i: 0, easy: true });
    this.ensure(26);
  }

  row(r) { return this.rows.get(r); }
  tile(x, r) { return this.rows.get(r)?.tiles.get(x); }

  ensure(r) {
    while (this.top <= r) {
      if (this.plan.length < 3) this.planAhead();
      this.build(this.top++, this.plan.shift(), this.plan[0]);
    }
  }

  trim(r) {
    for (const k of [...this.rows.keys()]) if (k < r) this.drop(k);
  }

  drop(r) {
    const { group } = this.rows.get(r);
    this.scene.remove(group);
    group.traverse((o) => o.geometry?.dispose());
    this.rows.delete(r);
  }

  planAhead() {
    const t = clamp(this.top / 130);
    const w = +pickW({ 1: 1 + t * 2, 2: 3, 3: 3, 4: 2.5 - t, 5: 1.6 - t * 1.2 });
    for (let i = 0; i < w; i++) this.plan.push({ type: 'grass' });
    if (this.top > 18 && chance(0.2)) { this.plan.push({ type: 'rail' }); return; }
    const lanes = +pickW({ 1: 3 - t * 2, 2: 2.6, 3: 0.3 + t * 1.8, 4: t * 1.3 });
    for (let i = 0; i < lanes; i++) this.plan.push({ type: 'road', lanes, i });
  }

  build(r, spec, next) {
    const season = seasonAt(r), z = -r, grass = spec.type === 'grass';
    const prev = this.rows.get(r - 1);
    const row = { r, type: spec.type, season, y: grass ? 0.1 : 0, tiles: new Map(), cars: [], occ: [], group: new Group() };
    const parts = [];
    if (grass) {
      const c = GRASS[season];
      parts.push([[[0, -0.5, 0, 2 * EDGE + 1, 0.6, 1, c[r & 1]]]]);
      for (const s of [-1, 1]) parts.push([[[s * (EDGE + 0.5 + 20), -0.5, 0, 40, 0.6, 1, c[1]], [s * (EDGE + 0.5 + 20), 0.1, 0, 40, 0.005, 1, c[1]]]]);
      this.fill(row, spec, parts, prev?.type !== 'grass' && !!prev, next && next.type !== 'grass');
    } else if (spec.type === 'road') {
      parts.push([[[0, -0.5, 0, 90, 0.5, 1, season === 2 ? '#5b6275' : '#4d5161']]]);
      if (spec.i < spec.lanes - 1) for (let x = -22; x <= 22; x += 2) parts.push([[[x, 0, -0.5, 0.9, 0.012, 0.09, '#e9ecf5']]]);
      // Austrian guide posts
      if (spec.i === 0 || spec.i === spec.lanes - 1) for (let x = -20; x <= 20; x += 8) {
        const s = spec.i === 0 ? 0.44 : -0.44;
        parts.push([[[x + 2.5, 0, s, 0.09, 0.42, 0.06, '#f4f6fb'], [x + 2.5, 0.28, s, 0.095, 0.09, 0.065, '#15171d']]]);
      }
      this.traffic(row, spec);
    } else {
      parts.push([[[0, -0.5, 0, 90, 0.5, 1, '#6d6470'], [0, 0, -0.27, 90, 0.07, 0.07, '#b9c0cf'], [0, 0, 0.27, 90, 0.07, 0.07, '#b9c0cf']]]);
      for (let x = -22; x <= 22; x += 0.6) parts.push([[[x, 0, 0, 0.22, 0.035, 0.86, '#54402f']]]);
      const post = voxMesh([[0, 0, 0, 0.12, 1.1, 0.12, '#e9ecf5'], [0, 0.95, 0, 0.5, 0.3, 0.1, '#20242e']]);
      row.lamps = [-0.13, 0.13].map((x) => { const l = voxMesh([[x, 1.0, 0.06, 0.18, 0.18, 0.06, '#ff2b2b', 1.6]], false); post.add(l); return l; });
      post.position.set(3.5, 0, 0.42 + z);
      row.group.add(post);
      row.dir = pick([-1, 1]);
      row.timer = rand(2, 5);
      row.rail = this.vehicle('train', row.dir);
      row.rail.x = 999;
      row.rail.mesh.visible = false;
      row.cars.push(row.rail);
      row.group.add(row.rail.mesh);
      row.rail.mesh.position.z = z;
      row.speed = 0;
    }
    const mesh = (row.mesh = new Mesh(voxGeo(parts), voxMaterial));
    mesh.position.z = z;
    mesh.receiveShadow = mesh.castShadow = true;
    row.group.add(mesh);
    this.scene.add(row.group);
    this.rows.set(r, row);
  }

  fill(row, spec, parts, besideBelow, besideAbove) {
    const { r, season } = row, y = row.y, byRoad = besideBelow || besideAbove;
    // keep a walkable path through everything
    const from = this.path;
    if (!spec.start) this.path = clamp(this.path + randInt(-2, 2), -EDGE, EDGE);
    const open = (x) => x >= Math.min(from, this.path) && x <= Math.max(from, this.path);
    const edgeTree = (x, s) => { parts.push([chance(season === 1 ? 0.8 : 0.35) ? tree(season, s) : fir(season, s), x, y]); row.occ.push({ x, z: -r, hx: 0.43, hz: 0.43 }); };

    for (let x = -20; x <= 20; x++) {
      if (Math.abs(x) <= EDGE) { if (chance(0.55)) parts.push([groundDetail(season), x, y]); continue; }
      const near = Math.abs(x) === EDGE + 1;
      if (spec.start && r >= 0 && r <= 3 && x < 0 && x > -11) continue; // room for the pub
      if (chance(near ? (byRoad ? 0.45 : 0.8) : 0.4)) edgeTree(x, rand(0.9, 1.3));
    }

    if (spec.start) {
      if (r === -2) for (let x = -EDGE; x <= EDGE; x++) this.put(row, x, x === 0 ? 'fir' : pick(['fir', 'bush', 'tree']));
      if (r === 1) { // the pub; its door is the tile at column -4
        const mesh = voxMesh(pub()), door = voxMesh(pubDoor);
        door.position.set(0.62, 0, 0.98);
        mesh.add(door);
        mesh.position.set(-4.95, y, -1.8);
        row.group.add(mesh);
        row.tiles.set(-EDGE, { kind: 'pub', x: -EDGE, r, mesh, door, open: 0 });
      }
      if (r === 2 || r === 3) row.tiles.set(-EDGE, { kind: 'wall', solid: true, x: -EDGE, r, mesh: new Group(), wet: 0, wob: 0, size: 1, grow: 1, occ: true });
      if (r === 2) row.occ.push({ x: -4.95, z: -1.8, hx: 1.78, hz: 0.93 });
      if (r === 2) this.put(row, 1, 'tree');
      if (r === 3) { this.put(row, -3, 'hay'); this.put(row, 3, 'bush'); }
      if (r === 1) this.put(row, -3, 'gnome');
      if (r === 0) this.put(row, 3, 'hay');
      return;
    }

    if (r - this.lastHouse > 26 && !besideBelow && chance(0.5)) {
      this.lastHouse = r;
      const x = this.path + (this.path > 0 ? -2 : 2);
      this.putHouse(row, x);
    }
    if (!byRoad && chance(0.12)) { // electric fence, a run of two or three
      const s = randInt(-EDGE, EDGE - 2);
      for (let x = s; x < s + randInt(2, 3); x++) if (!open(x)) this.put(row, x, 'fence');
    }
    const w = season === 2 ? { fir: 4, snowman: 2.2, hay: 1, rock: 1, gnome: 0.4 } : season === 1 ? { tree: 4, hay: 3, bush: 2, cow: 1, rock: 1, gnome: 0.5 } : { tree: 3, bush: 2.5, hay: 2, cow: 1.3, rock: 0.8, gnome: 0.7, fir: 1 };
    if (byRoad) w.radar = 0.8;
    const density = lerp(0.3, 0.24, clamp(r / 150));
    for (let x = -EDGE; x <= EDGE; x++) if (!open(x) && !row.tiles.has(x) && chance(density)) this.put(row, x, pickW(w));
    // drinks: more in the tank means more to lose
    if (chance(0.2)) {
      const x = randInt(-EDGE, EDGE);
      if (!row.tiles.has(x)) {
        const m = voxMesh(beer);
        m.position.set(x, y + 0.12, -r);
        row.group.add(m);
        row.tiles.set(x, { kind: 'beer', x, r, mesh: m, t: rand(6) });
      }
    }
  }

  put(row, x, kind) {
    const P = PROPS[kind], mesh = voxMesh(P.make(row.season)), tile = { kind, solid: true, x, r: row.r, mesh, wet: 0, wob: 0, size: 1, grow: 1 };
    mesh.position.set(x, row.y, -row.r);
    if (kind === 'gnome' || kind === 'snowman') mesh.rotation.y = rand(-0.4, 0.4);
    if (kind === 'cow') {
      tile.head = voxMesh(cowHead);
      tile.head.position.set(0.52, 0.56, 0);
      mesh.add(tile.head);
      if (chance(0.5)) mesh.rotation.y = Math.PI;
    }
    if (!P.thin) row.occ.push((tile.occ = { x, z: -row.r, hx: P.hx, hz: P.hz ?? P.hx }));
    row.tiles.set(x, tile);
    row.group.add(mesh);
  }

  putHouse(row, x) {
    const mesh = voxMesh(outhouse.body), door = voxMesh(outhouse.door);
    door.position.set(-0.38, 0, 0.42);
    mesh.add(door);
    mesh.position.set(x, row.y, -row.r);
    row.group.add(mesh);
    row.tiles.set(x, { kind: 'house', x, r: row.r, mesh, door, open: 0 });
    row.occ.push({ x, z: -row.r, hx: 0.46, hz: 0.46 });
  }

  vehicle(kind, dir) {
    const v = VEHICLES[kind](), mesh = voxMesh(v.boxes);
    mesh.rotation.y = dir > 0 ? 0 : Math.PI;
    return { kind, mesh, dir, len: v.len, hz: v.hz ?? 0.44, spec: v, x: 0, honk: 0, bob: rand(6) };
  }

  traffic(row, spec) {
    const t = clamp(row.r / 130), r = row.r;
    row.dir = spec.lanes > 1 ? (spec.i < spec.lanes / 2 ? 1 : -1) : pick([-1, 1]);
    const slow = !spec.easy && chance(0.12);
    row.speed = slow ? rand(1.3, 1.8) : spec.easy ? 2.5 : rand(2.5, 3.9) + t * 1.8;
    const kinds = slow ? { tractor: 1 } : spec.easy ? { car: 3, cabrio: 1 } : {
      car: 4, cabrio: 1.6, taxi: 1, moped: 1, postbus: 0.9, truck: 0.5 + t, suv: r > 30 ? 0.6 + t * 2 : 0, police: r > 45 ? 0.5 + t : 0 };
    let x = -WRAP + rand(4);
    const gap = spec.easy ? [8, 12] : [lerp(5.5, 3.6, t), lerp(12, 9, t)];
    for (;;) {
      const car = this.vehicle(pickW(kinds), row.dir);
      x += car.len / 2;
      if (x + car.len / 2 > WRAP - 3) break;
      car.x = x;
      car.mesh.position.set(x, 0, -r);
      x += car.len / 2 + rand(...gap);
      row.cars.push(car);
      row.group.add(car.mesh);
    }
  }

  /** Everything that blocks light near a light source. */
  occludersFor(car, row) {
    const out = [], b = car.spec.beam, front = car.x + (car.dir * car.len) / 2;
    const x0 = Math.min(front, front + car.dir * b.range) - 0.5, x1 = Math.max(front, front + car.dir * b.range) + 0.5;
    const reach = Math.min(Math.ceil(Math.sin(Math.min(b.half, 1.5)) * b.range + 0.5), 5);
    for (let r = row.r - reach; r <= row.r + reach; r++) {
      const o = this.rows.get(r);
      if (!o) continue;
      for (const k of o.occ) if (k.x + k.hx > x0 && k.x - k.hx < x1) out.push(k);
      for (const c of o.cars) if (c !== car && c.x + c.len / 2 > x0 && c.x - c.len / 2 < x1) out.push({ x: c.x, z: -r, hx: c.len / 2 - 0.05, hz: c.hz - 0.06 });
    }
    return out;
  }

  /** All active lights as [light, occluders]. */
  lights(t, cx, rMin, rMax, view) {
    const out = [];
    for (let r = rMin; r <= rMax; r++) {
      const row = this.rows.get(r);
      if (!row) continue;
      for (const c of row.cars) {
        const b = c.spec.beam, x = c.x + c.dir * (c.len / 2 + 0.02);
        if (Math.abs(x - cx) > view + b.range) continue;
        const occ = this.occludersFor(c, row);
        const flick = b.flicker && Math.sin(t * 31 + c.bob) + Math.sin(t * 17) > 1.2 ? 0.35 : 1;
        out.push([{ x, z: -r, dir: c.dir > 0 ? 0 : Math.PI, half: b.half, range: b.range, color: b.color, power: (b.power ?? 1) * flick }, occ]);
        if (c.spec.police) for (const k of [0, Math.PI]) out.push([{ x: c.x, z: -r, dir: (t * 5 + k) % (Math.PI * 2), half: 0.42, range: 3.2, color: [0.12, 0.3, 1.5] }, occ]);
      }
    }
    return out;
  }

  update(dt, t, player, on) {
    for (const row of this.rows.values()) {
      if (row.type === 'rail') this.train(row, dt, t, player, on);
      else for (const c of row.cars) {
        c.x += c.dir * row.speed * this.slow * dt;
        if (c.x > WRAP) c.x -= WRAP * 2; else if (c.x < -WRAP) c.x += WRAP * 2;
        c.mesh.position.x = c.x;
        c.mesh.position.y = Math.abs(Math.sin(t * 9 + c.bob)) * 0.025 * this.slow;
        c.mesh.rotation.z = (1 - this.slow) * this.slow * -0.18 * c.dir * 1.6; // nose dives while braking
      }
      for (const k of row.tiles.values()) this.animate(k, dt, t, player);
    }
  }

  animate(k, dt, t, player) {
    if (k.kind === 'beer') {
      k.mesh.rotation.y = t * 2 + k.t;
      k.mesh.position.y = 0.2 + Math.sin(t * 3 + k.t) * 0.06;
      return;
    }
    if (k.kind === 'house' || k.kind === 'pub') {
      k.door.rotation.y = lerp(k.door.rotation.y, -k.open * 1.9, damp(14, dt));
      k.mesh.rotation.z = k.rock ? Math.sin(t * 24) * 0.035 : 0;
      k.rock = false;
      return;
    }
    if (!k.solid) return;
    k.wob = Math.max(0, k.wob - dt * 1.6);
    k.size = lerp(k.size, k.grow, damp(7, dt));
    const w = Math.sin(t * 28) * 0.07 * k.wob;
    k.mesh.rotation.z = w;
    if (k.kind === 'snowman') k.mesh.scale.set(1 + (1 - k.size) * 0.5, k.size, 1 + (1 - k.size) * 0.5);
    else k.mesh.scale.setScalar(k.size * (1 + w * 0.5));
    if (k.head) {
      const near = Math.abs(k.x - player.x) + Math.abs(k.r - player.r) < 3.2;
      const a = near ? Math.atan2(-(-player.r + k.r), player.x - k.x) - k.mesh.rotation.y : Math.sin(t * 0.7 + k.x) * 0.5;
      k.head.rotation.y = lerp(k.head.rotation.y, Math.atan2(Math.sin(a), Math.cos(a)), damp(5, dt));
      k.head.position.x = 0.52 * Math.cos(k.head.rotation.y) ;
      k.head.position.z = -0.4 * Math.sin(k.head.rotation.y);
      k.head.rotation.z = near ? 0 : -0.25 + Math.sin(t * 2 + k.x) * 0.1;
    }
  }

  train(row, dt, t, player, on) {
    const c = row.rail;
    row.timer -= dt * this.slow;
    const warn = row.timer < 1.9 || c.mesh.visible;
    row.lamps.forEach((l, i) => (l.visible = warn && Math.sin(t * 14) > 0 === !!i));
    if (warn && Math.abs(row.r - player.r) < 9 && !(row.bell > t)) { row.bell = t + 0.28; on('bell'); }
    if (row.timer <= 0 && !c.mesh.visible) {
      c.mesh.visible = true;
      c.x = -row.dir * 38;
      if (Math.abs(row.r - player.r) < 9) on('train');
    }
    if (c.mesh.visible) {
      c.x += row.dir * 27 * this.slow * dt;
      c.mesh.position.x = c.x;
      if (c.x * row.dir > 44) { c.mesh.visible = false; c.x = 999; row.timer = rand(5, 10); }
    }
  }

  /** The vehicle overlapping the given spot, if any. */
  hit(x, r) {
    for (const c of this.rows.get(r)?.cars ?? []) if (Math.abs(c.x - x) < c.len / 2 + 0.14) return c;
  }
}
