import { Group } from '../vendor/three.min.js';
import { voxMesh, voxGeo } from './vox.js';
import { person } from './models.js';
import { OUTFITS } from './outfits.js';
import { damp, lerp, angleTo, clamp } from './util.js';

/** The man with the problem. Purely visual: poses are driven by `state`. */
export class Player {
  constructor(scene) {
    const r = (this.root = new Group());
    this.skin = new Group();
    this.bones = voxMesh(person.bones, false);
    this.bones.position.y = 0.32;
    this.bones.visible = false;
    const o = OUTFITS[0];
    const part = (to, b, x, y) => { const k = voxMesh(b); k.position.set(x, y, 0); to.add(k); return k; };
    this.legL = part(this.skin, o.leg, -0.11, 0.31);
    this.legR = part(this.skin, o.leg, 0.11, 0.31);
    this.torso = new Group();
    this.torso.position.y = 0.29;
    this.skin.add(this.torso);
    this.body = part(this.torso, o.body, 0, 0);
    this.head = part(this.torso, o.head, 0, 0.39);
    this.armL = part(this.torso, o.arm, -0.28, 0.36);
    this.armR = part(this.torso, o.arm, 0.28, 0.36);
    this.dress(o);
    r.add(this.skin, this.bones);
    scene.add(r);
    this.reset();
  }

  dress(outfit) {
    this.outfit = outfit;
    const wear = (boxes, ...meshes) => {
      // he is the star, so he may glow a little
      const geo = voxGeo([[boxes.map((k) => [...k.slice(0, 7), Math.max(k[7] ?? 0, 0.28)])]]);
      for (const m of meshes) { m.geometry.dispose(); m.geometry = geo; }
    };
    wear(outfit.leg, this.legL, this.legR);
    wear(outfit.body, this.body);
    wear(outfit.head, this.head);
    wear(outfit.arm, this.armL, this.armR);
  }

  reset() {
    this.rot = Math.PI; this.yaw = Math.PI; // face the camera on the title screen
    this.hop = 1; this.spin = 0; this.sq = 0; this.flat = 0; this.zap = 0; this.t = 0;
    this.root.visible = true;
  }

  /** s: {x, y, z, mode: idle|pee|lit|caught|burst, urge 0..1} */
  update(dt, s) {
    this.t += dt;
    const t = this.t, k = damp(16, dt);
    this.yaw += angleTo(this.yaw, this.rot) * damp(20, dt);
    const jump = Math.sin(clamp(this.hop) * Math.PI);
    this.root.position.set(s.x, s.y + jump * 0.42, s.z);
    this.spin = lerp(this.spin, 0, damp(6, dt));
    this.root.rotation.y = this.yaw + this.spin;
    this.sq = lerp(this.sq, 0, damp(9, dt));
    const sq = this.sq * Math.cos(t * 26);
    if (this.flat) this.root.scale.set(1.5, 0.07, 1.5);
    else this.root.scale.set(1 - sq * 0.35, 1 + sq * 0.5 + jump * 0.1, 1 - sq * 0.35);

    // default pose
    let lx = 0, rx = 0, knees = 0, ax = 0, az = 0.12, tx = 0, tz = 0, hx = 0, hz = 0, hy = 0;
    if (this.hop < 1) { lx = -0.9 * jump; rx = 0.9 * jump; az = 1.1 * jump; }
    else if (s.mode === 'pee') {
      ax = -0.85; az = -0.35; tx = 0.16; hx = 0.34 + Math.sin(t * 2) * 0.05; knees = 0.12; hz = Math.sin(t * 2.3) * 0.08;
    } else if (s.mode === 'lit') {
      // hands behind the back, whistling, nothing to see here
      ax = 0.7; az = -0.3; tz = Math.sin(t * 5) * 0.07; hz = Math.sin(t * 5) * 0.16; hx = 0.22; lx = Math.max(0, Math.sin(t * 5)) * 0.3;
    } else if (s.mode === 'caught') {
      ax = -0.75; az = -0.5; knees = -0.2; tx = -0.1; hy = Math.sin(t * 22) * 0.35;
    } else if (s.mode === 'burst') {
      az = 1.7 + Math.sin(t * 20) * 0.2; hx = 0.4; knees = 0.25;
    } else if (s.urge > 0.5) {
      // the universal dance
      const u = (s.urge - 0.5) * 2, w = t * (9 + u * 14);
      lx = Math.sin(w) * 0.45 * u; rx = -lx; knees = -0.22 * u; ax = -0.7 * u; az = lerp(0.12, -0.42, u); tz = Math.sin(w) * 0.1 * u; tx = -0.14 * u; hz = -tz * 1.5;
    } else tz = Math.sin(t * 2.2) * 0.05;
    const mix = (o, a, b, c = 0) => { o.rotation.x = lerp(o.rotation.x, a, k); o.rotation.z = lerp(o.rotation.z, b, k); o.rotation.y = lerp(o.rotation.y, c, k); };
    mix(this.legL, lx, -knees); mix(this.legR, rx, knees);
    mix(this.armL, -ax, -az); mix(this.armR, -ax, az);
    mix(this.torso, tx, tz); mix(this.head, hx, hz, hy);

    this.zap = Math.max(0, this.zap - dt);
    const bony = this.zap > 0 && Math.sin(this.zap * 45) > -0.3;
    this.bones.visible = bony;
    this.skin.visible = !bony;
    if (this.zap > 0) this.root.position.x += Math.sin(t * 90) * 0.04;
  }
}
