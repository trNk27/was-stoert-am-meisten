// 2D headlights with real shadows.
// Every light is turned into a visibility polygon (rays against boxes), drawn
// additively into a top-down light map. The same geometry test decides whether
// the player is seen, so what looks dark really is safe.
import {
  BufferGeometry, BufferAttribute, ShaderMaterial, Mesh, Scene, PerspectiveCamera, WebGLRenderTarget, HalfFloatType,
  LinearFilter, CustomBlending, AddEquation, OneFactor, DoubleSide, DynamicDrawUsage,
} from '../vendor/three.min.js';
import { lightUniforms } from './vox.js';
import { angleTo } from './util.js';

const MAX_V = 16000;
const SIZE = 46;

/** Distance along the ray to the box, or Infinity. */
function rayBox(ox, oz, dx, dz, b) {
  const ix = 1 / (dx || 1e-9), iz = 1 / (dz || 1e-9);
  let a = (b.x - b.hx - ox) * ix, c = (b.x + b.hx - ox) * ix;
  let t0 = Math.min(a, c), t1 = Math.max(a, c);
  a = (b.z - b.hz - oz) * iz; c = (b.z + b.hz - oz) * iz;
  t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  return t1 >= t0 && t1 > 0 ? Math.max(t0, 0) : Infinity;
}

/** light: {x, z, dir, half, range, color, power}. True when (px, pz) is lit. */
export function isLit(light, px, pz, occluders) {
  const dx = px - light.x, dz = pz - light.z, d = Math.hypot(dx, dz);
  if (d > light.range * 0.93) return false;
  if (light.half < 3 && Math.abs(angleTo(light.dir, Math.atan2(dz, dx))) > light.half * 0.9) return false;
  if (light.top) return true;
  for (const o of occluders) if (rayBox(light.x, light.z, dx / d, dz / d, o) < d) return false;
  return true;
}

export class Lights {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.target = new WebGLRenderTarget(1024, 1024, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, samples: 4 });
    lightUniforms.uLm.value = this.target.texture;
    lightUniforms.uLmSize.value = SIZE;
    const g = (this.geo = new BufferGeometry());
    const attr = (name, size) => {
      const a = new BufferAttribute(new Float32Array(MAX_V * size), size);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a.array;
    };
    this.pos = attr('position', 3);
    this.src = attr('src', 4);
    this.par = attr('par', 2);
    this.col = attr('tint', 3);

    const varyings = 'varying vec2 vP; varying vec4 vS; varying vec2 vR; varying vec3 vC;';
    const head = `attribute vec4 src; attribute vec2 par; attribute vec3 tint; ${varyings}
      uniform vec2 uLmOrigin; uniform float uLmSize;`;
    const pass = 'vP = position.xz; vS = src; vR = par; vC = tint;';
    const shape = `${varyings}
      vec3 beam() {
        vec2 q = vP - vS.xy; float d = length(q), k = d / vR.x;
        float a = vR.y > 3.0 ? 0.0 : acos(clamp(dot(q / max(d, 1e-4), vS.zw), -1.0, 1.0)) / vR.y;
        float edge = 1.0 - smoothstep(0.9, 1.0, a);
        float fall = (1.0 - smoothstep(0.9, 1.0, k)) * mix(1.0, 0.4, sqrt(k));
        return vC * edge * fall;
      }`;
    const blend = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, depthWrite: false, side: DoubleSide, transparent: true };
    const mapMat = new ShaderMaterial({
      ...blend, uniforms: lightUniforms, depthTest: false,
      vertexShader: `${head} void main() { ${pass} gl_Position = vec4((position.xz - uLmOrigin) / uLmSize * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: `${shape} void main() { gl_FragColor = vec4(beam(), 1.0); }`,
    });
    // the same polygons again, floating at headlight height, as haze in the air
    const hazeMat = new ShaderMaterial({
      ...blend, uniforms: lightUniforms,
      vertexShader: `${head} void main() { ${pass} gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${shape} void main() { gl_FragColor = vec4(beam() * 0.2, 1.0); }`,
    });
    this.scene = new Scene();
    const a = new Mesh(g, mapMat), b = new Mesh(g, hazeMat);
    a.frustumCulled = b.frustumCulled = false;
    b.renderOrder = 5;
    this.scene.add(a);
    scene.add(b);
    this.cam = new PerspectiveCamera();
    this.n = 0;
  }

  begin() { this.n = 0; }

  vert(x, z, L, dx, dz) {
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = 0.34; this.pos[i * 3 + 2] = z;
    this.src[i * 4] = L.x; this.src[i * 4 + 1] = L.z; this.src[i * 4 + 2] = dx; this.src[i * 4 + 3] = dz;
    this.par[i * 2] = L.range; this.par[i * 2 + 1] = L.half;
    const p = L.power ?? 1;
    this.col[i * 3] = L.color[0] * p; this.col[i * 3 + 1] = L.color[1] * p; this.col[i * 3 + 2] = L.color[2] * p;
  }

  add(L, occluders) {
    const full = L.half > 3, angles = [];
    const steps = full ? 30 : 14;
    for (let i = 0; i <= steps; i++) angles.push(-L.half + (2 * L.half * i) / steps);
    if (!L.top) for (const o of occluders) {
      for (let k = 0; k < 4; k++) {
        const x = o.x + (k & 1 ? o.hx : -o.hx), z = o.z + (k & 2 ? o.hz : -o.hz);
        const a = angleTo(L.dir, Math.atan2(z - L.z, x - L.x));
        if (Math.abs(a) < L.half) angles.push(a - 0.0012, a + 0.0012);
      }
    }
    angles.sort((a, b) => a - b);
    if (this.n + angles.length * 3 > MAX_V) return;
    const dx = Math.cos(L.dir), dz = Math.sin(L.dir);
    let px = 0, pz = 0;
    for (let i = 0; i < angles.length; i++) {
      const c = Math.cos(L.dir + angles[i]), s = Math.sin(L.dir + angles[i]);
      let t = L.range;
      if (!L.top) for (const o of occluders) t = Math.min(t, rayBox(L.x, L.z, c, s, o) + 0.06);
      const x = L.x + c * t, z = L.z + s * t;
      if (i) { this.vert(L.x, L.z, L, dx, dz); this.vert(px, pz, L, dx, dz); this.vert(x, z, L, dx, dz); }
      px = x; pz = z;
    }
  }

  render(cx, cz) {
    const g = this.geo;
    g.setDrawRange(0, this.n);
    for (const k in g.attributes) {
      const a = g.attributes[k];
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
    const px = SIZE / 1024;
    lightUniforms.uLmOrigin.value.set(Math.round((cx - SIZE / 2) / px) * px, Math.round((cz - SIZE / 2) / px) * px);
    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.clear();
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(null);
  }
}
