// Pooled, instanced effects: droplets, puddles, flowers.
import { InstancedMesh, Matrix4, Vector3, Quaternion, Euler, Color, DynamicDrawUsage } from '../vendor/three.min.js';
import { voxGeo, voxMaterial } from './vox.js';
import { flower } from './models.js';
import { rand, pick } from './util.js';

const m = new Matrix4(), p = new Vector3(), q = new Quaternion(), s = new Vector3(), e = new Euler(), c = new Color();
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

function pool(scene, geo, n, shadow) {
  const mesh = new InstancedMesh(geo, voxMaterial, n);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, HIDDEN); mesh.setColorAt(i, c.set('#fff')); }
  mesh.frustumCulled = false;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

export class Fx {
  constructor(scene) {
    this.bits = pool(scene, voxGeo([[[[0, -0.5, 0, 1, 1, 1, '#fff', 0]]]]), 500, true);
    this.glows = pool(scene, voxGeo([[[[0, -0.5, 0, 1, 1, 1, '#fff', 0.9]]]]), 700, false);
    this.wet = pool(scene, voxGeo([[[[0, 0, 0, 1, 1, 1, '#fff', 0.35]]]]), 700, false);
    this.flowers = pool(scene, voxGeo([[flower]]), 260, true);
    this.live = { bits: [], glows: [] };
    this.cursor = { bits: 0, glows: 0, wet: 0, flowers: 0 };
    this.growing = [];
  }

  next(name) {
    const i = this.cursor[name];
    this.cursor[name] = (i + 1) % this[name].count;
    return i;
  }

  /** One flying cube. o: {x,y,z,vx,vy,vz,size,color,life,g,glow,floor,onLand,stretch} */
  spawn(o) {
    const name = o.glow ? 'glows' : 'bits';
    o.i = this.next(name);
    o.t = 0;
    o.g ??= 9;
    o.floor ??= 0;
    o.spin = o.stretch ? 0 : rand(-8, 8);
    const list = this.live[name], clash = list.findIndex((k) => k.i === o.i);
    if (clash >= 0) list.splice(clash, 1);
    list.push(o);
    this[name].setColorAt(o.i, c.set(o.color));
    this[name].instanceColor.needsUpdate = true;
  }

  burst(x, y, z, n, colors, o = {}) {
    const sp = o.speed ?? 2.5;
    for (let i = 0; i < n; i++) {
      const a = rand(Math.PI * 2), r = rand(0.3, 1) * sp;
      this.spawn({ x, y, z, vx: Math.cos(a) * r, vz: Math.sin(a) * r, vy: rand(0.6, 1.5) * sp, size: rand(0.05, 0.14), life: rand(0.5, 1), ...o, color: pick(colors) });
    }
  }

  puddle(x, y, z, size, color) {
    const i = this.next('wet');
    m.compose(p.set(x, y, z), q.identity(), s.set(size, 0.012 + rand(0.006), size));
    this.wet.setMatrixAt(i, m);
    this.wet.setColorAt(i, c.set(color));
    this.wet.instanceMatrix.needsUpdate = this.wet.instanceColor.needsUpdate = true;
  }

  bloom(x, y, z, big = 1) {
    const i = this.next('flowers');
    this.growing = this.growing.filter((f) => f.i !== i);
    this.growing.push({ i, x, y, z, t: 0, size: rand(0.8, 1.5) * big, rot: rand(6) });
    this.flowers.setColorAt(i, c.set(pick(['#ffffff', '#ff9ecb', '#ffe066', '#9ad7ff', '#ff8a5c', '#d6a6ff'])));
    this.flowers.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const n of ['bits', 'glows', 'wet', 'flowers']) {
      for (let i = 0; i < this[n].count; i++) this[n].setMatrixAt(i, HIDDEN);
      this[n].instanceMatrix.needsUpdate = true;
    }
    this.live.bits.length = this.live.glows.length = this.growing.length = 0;
  }

  update(dt) {
    for (const name of ['bits', 'glows']) {
      const list = this.live[name], mesh = this[name];
      for (let k = list.length - 1; k >= 0; k--) {
        const o = list[k];
        o.t += dt;
        o.vy -= o.g * dt;
        o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        let dead = o.t >= o.life;
        if (o.y < o.floor + 0.02 && o.vy < 0) {
          if (o.onLand) { o.onLand(o); dead = true; } else { o.y = o.floor + 0.02; o.vy *= -0.35; o.vx *= 0.6; o.vz *= 0.6; }
        }
        if (dead) { mesh.setMatrixAt(o.i, HIDDEN); list.splice(k, 1); continue; }
        const f = o.stretch ? 1 : Math.min(1, (o.life - o.t) * 4);
        if (o.stretch) {
          p.set(o.vx, o.vy, o.vz);
          s.set(o.size, o.size, o.size + p.length() * o.stretch);
          q.setFromUnitVectors(Z, p.normalize());
        } else { q.setFromEuler(e.set(o.t * o.spin, o.t * o.spin, 0)); s.setScalar(o.size * f); }
        mesh.setMatrixAt(o.i, m.compose(p.set(o.x, o.y, o.z), q, s));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (let k = this.growing.length - 1; k >= 0; k--) {
      const f = this.growing[k];
      f.t += dt * 2.4;
      const t = Math.min(f.t, 1), pop = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2; // back-out
      q.setFromEuler(e.set(0, f.rot, 0));
      this.flowers.setMatrixAt(f.i, m.compose(p.set(f.x, f.y, f.z), q, s.setScalar(f.size * Math.max(pop, 0))));
      if (t >= 1) this.growing.splice(k, 1);
    }
    this.flowers.instanceMatrix.needsUpdate = true;
  }
}
const Z = new Vector3(0, 0, 1);
