// Everything in the world is made of coloured boxes that share one material.
// The material also reads the headlight map (see lights.js), so light beams
// fall on grass, trees, cars and people alike.
import { BufferGeometry, BufferAttribute, Color, MeshLambertMaterial, Mesh, Vector2 } from '../vendor/three.min.js';

export const lightUniforms = {
  uLm: { value: null },
  uLmOrigin: { value: new Vector2() },
  uLmSize: { value: 1 },
};

export const voxMaterial = new MeshLambertMaterial({ vertexColors: true });
voxMaterial.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, lightUniforms);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', `#include <common>
      attribute float glow; varying float vGlow; varying vec3 vWP; varying vec3 vWN;`)
    .replace('#include <project_vertex>', `#include <project_vertex>
      vGlow = glow;
      vec4 wp4 = vec4(transformed, 1.0); vec3 wn3 = objectNormal;
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4; wn3 = mat3(instanceMatrix) * wn3;
      #endif
      vWP = (modelMatrix * wp4).xyz; vWN = normalize(mat3(modelMatrix) * wn3);`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform sampler2D uLm; uniform vec2 uLmOrigin; uniform float uLmSize;
      varying float vGlow; varying vec3 vWP; varying vec3 vWN;`)
    .replace('#include <opaque_fragment>', `
      vec2 luv = (vWP.xz + vWN.xz * 0.3 - uLmOrigin) / uLmSize;
      const vec2 px = vec2(1.3, -1.3) / 1024.0;
      vec3 beam = (texture2D(uLm, luv + px.xx).rgb + texture2D(uLm, luv + px.xy).rgb
        + texture2D(uLm, luv + px.yx).rgb + texture2D(uLm, luv + px.yy).rgb) * 0.25 * (1.0 - smoothstep(0.7, 2.1, vWP.y));
      outgoingLight += diffuseColor.rgb * (beam * 1.9 + vGlow) + beam * 0.17;
      outgoingLight = mix(outgoingLight, 0.6 + 0.4 * (1.0 - exp((0.6 - outgoingLight) / 0.4)), step(0.6, outgoingLight)); // soft shoulder
      #include <opaque_fragment>`);
};

const FACES = [
  // normal, 4 corners (0/1 per axis)
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]],
  [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
  [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
  [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
];
const colorCache = new Map();
const linear = (hex) => {
  let c = colorCache.get(hex);
  if (!c) colorCache.set(hex, (c = new Color(hex)));
  return c;
};

/**
 * Merge boxes into one geometry.
 * parts: list of [boxes, ox, oy, oz]; box: [x, yBottom, z, w, h, d, color, glow]
 */
export function voxGeo(parts) {
  let n = 0;
  for (const p of parts) n += p[0].length;
  const pos = new Float32Array(n * 72), nor = new Float32Array(n * 72), col = new Float32Array(n * 72);
  const glo = new Float32Array(n * 24), idx = new Uint32Array(n * 36);
  let v = 0, i = 0;
  for (const [boxes, ox = 0, oy = 0, oz = 0] of parts) {
    for (const [x, y, z, w, h, d, hex, glow = 0] of boxes) {
      const c = linear(hex);
      for (const [nn, corners] of FACES) {
        for (const k of corners) {
          pos[v * 3] = ox + x + (k[0] - 0.5) * w;
          pos[v * 3 + 1] = oy + y + k[1] * h;
          pos[v * 3 + 2] = oz + z + (k[2] - 0.5) * d;
          nor.set(nn, v * 3);
          // cheap contact shading: darken the feet of anything standing on the ground
          const ao = !glow && !k[1] && h > 0.12 ? 0.72 : 1;
          col[v * 3] = c.r * ao; col[v * 3 + 1] = c.g * ao; col[v * 3 + 2] = c.b * ao;
          glo[v] = glow;
          v++;
        }
        const b = v - 4;
        idx.set([b, b + 1, b + 2, b, b + 2, b + 3], i);
        i += 6;
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setAttribute('glow', new BufferAttribute(glo, 1));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

export function voxMesh(boxes, cast = true) {
  const m = new Mesh(boxes.isBufferGeometry ? boxes : voxGeo([[boxes]]), voxMaterial);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}
