import * as THREE from 'three'

export const SCENE_BACKGROUND_OPTIONS = [
  { id: 'none', label: 'Grid' },
  { id: 'learn-basic', label: 'Learn Basic' },
  { id: 'orb-field', label: 'Orb Field' },
  { id: 'neon-tunnel', label: 'Neon Tunnel' },
] as const

export type SceneBackgroundKind = (typeof SCENE_BACKGROUND_OPTIONS)[number]['id']
export type ShaderBackgroundKind = Exclude<SceneBackgroundKind, 'none'>

export function isShaderBackground(kind: SceneBackgroundKind): kind is ShaderBackgroundKind {
  return kind !== 'none'
}

const vertexShader = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const neonTunnelFragment = /* glsl */ `
precision highp float;

uniform float iTime;
uniform vec3 iResolution;

#define T (sin(iTime*.6)*64.+iTime*2e2)
#define P(z) (vec3(cos((z)*.015)*16.+cos((z) * .006)  *64., \
                   cos((z)*.011)*24.+cos((z) * .009) * 32., (z)))
#define R(a) mat2(cos(a+vec4(0,33,11,0)))
#define N normalize

vec4 lights;

float boxen(vec3 p) {
  p = abs(fract(p/4e1)*4e1 - 2e1) - 2.;
  return min(p.x, min(p.y, p.z));
}

float map(vec3 p) {
  vec3 q = P(p.z);
  float m, g = q.y-p.y + 6.;

  m = boxen(p);
  p.xy -= q.xy;

  float red, blue;
  
  float e = min(
    red = length(p.xy - sin(p.y / 12. + vec2(0., 1.))*12.) - 1.,
    blue = length(p.xy - sin(p.y / 12. + vec2(5., 1.))*12.) - 1.
  );

  lights += vec4(2., 1e1, 1e1, 0.) / (.1 + abs(red) / 1e1);
  lights += vec4(1e1, 2., 1e1, 0.) / (.1 + abs(blue) / 1e1);

  p = abs(p);

  float tex = abs(length(sin(p * cos(p.yzx / 3e1) * 4.) / (p * 4.)));

  float tun = min(64. - p.x - p.y + m, 32. - p.y - m);

  float d = max(min(m, g), tun) - tex;

  return min(e, d);
}

void mainImage(out vec4 o, in vec2 u) {
  float i = 0.;
  float s = 0.;
  float d = 0.;
  vec3 r = iResolution;

  u = (u - r.xy * 0.5) / r.y;
  u.y -= 0.2;
  o = vec4(0.);

  vec3 p = P(T);
  vec3 ro = p;
  vec3 Z = N(P(T + 1e1) - p);
  vec3 X = N(vec3(Z.z, 0., -Z.x));
  vec3 D = N(
    vec3(R(sin(T * 0.005) * 0.4) * u, 1.)
    * mat3(-X, cross(X, Z), Z)
  );

  lights = vec4(0.);
  for (int k = 0; k < 96; k++) {
    i += 1.;
    p = ro + D * d;
    s = map(p) * 0.8;
    d += s;
    o += lights + 1. / max(s, 0.01);
    if (d > 400.) break;
  }

  const float h = 0.005;
  const vec2 k2 = vec2(1., -1.);
  vec3 n = N(
    k2.xyy * map(p + k2.xyy * h) +
    k2.yyx * map(p + k2.yyx * h) +
    k2.yxy * map(p + k2.yxy * h) +
    k2.xxx * map(p + k2.xxx * h)
  );

  o *= (0.1 + max(dot(n, -D), 0.));

  vec4 ref = vec4(0.);
  lights = vec4(0.);
  p += n * 0.05;
  D = reflect(D, n);
  s = 0.;
  for (int k = 0; k < 32; k++) {
    p += D * s;
    s = map(p) * 0.8;
    ref += lights + 1. / max(s, 0.01);
  }

  o += o * ref;
  vec4 x = clamp(o / 6e6 / max(d, 0.001), vec4(-20.), vec4(20.));
  vec4 e2 = exp(2.0 * x);
  o = (e2 - 1.0) / (e2 + 1.0);
}

void main() {
  vec4 col;
  mainImage(col, gl_FragCoord.xy);
  gl_FragColor = col;
}
`

/**
 * Minimal teaching shader — read top to bottom.
 * Shows only: UV → circle SDF → color → time motion.
 */
const learnBasicFragment = /* glsl */ `
precision highp float;

uniform float iTime;
uniform vec3 iResolution;

void main() {
  // 1) 像素坐标 → 0~1
  vec2 uv = gl_FragCoord.xy / iResolution.xy;

  // 2) 改成 -1~1，原点在屏幕中心；再按宽高比校正（圆才不扁）
  vec2 p = uv * 2.0 - 1.0;
  p.x *= iResolution.x / iResolution.y;

  // 3) 背景：从上到下的简单渐变
  vec3 bg = mix(vec3(0.05, 0.08, 0.18), vec3(0.02, 0.12, 0.28), uv.y);

  // 4) 圆的 SDF：到圆心的距离 - 半径。d<0 圆内，d=0 边上，d>0 圆外
  vec2 center = vec2(sin(iTime) * 0.4, 0.0); // 圆心左右移动
  float radius = 0.35;
  float d = length(p - center) - radius;

  // 5) 边缘柔化：把 d 变成 0~1 的遮罩（1=实心圆）
  float aa = 0.01;
  float mask = 1.0 - smoothstep(-aa, aa, d);

  // 6) 圆的颜色 + 一点假高光（越靠圆心越亮）
  vec3 orb = vec3(0.2, 0.85, 0.95);
  float glow = 1.0 - smoothstep(0.0, radius, length(p - center));
  orb += glow * 0.35;

  // 7) 背景和圆按 mask 混合，写到像素
  vec3 col = mix(bg, orb, mask);
  gl_FragColor = vec4(col, 1.0);
}
`

/** Layered 2.5D hashed orbs. WebGL1: no overloads, integer loops. */
const orbFieldFragment = /* glsl */ `
precision highp float;

uniform float iTime;
uniform vec3 iResolution;

#define TIME        iTime
#define RESOLUTION  iResolution
#define PI          3.141592654
#define TAU         (2.0*PI)

float hash1(float co) {
  return fract(sin(co*12.9898) * 13758.5453);
}

float hash2(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 58.233))) * 13758.5453);
}

vec2 mod2(inout vec2 p, vec2 size) {
  vec2 c = floor((p + size*0.5)/size);
  p = mod(p + size*0.5, size) - size*0.5;
  return c;
}

vec4 plane(vec2 p, float i, float zf, float z, vec3 bgcol) {
  float sz = 0.5*zf;
  vec2 cp = p;
  vec2 cn = mod2(cp, vec2(2.0*sz, sz));
  float h0 = hash2(cn+i+123.4);
  float h1 = fract(4483.0*h0);
  float h2 = fract(8677.0*h0);
  float h3 = fract(9677.0*h0);
  float h4 = fract(7877.0*h0);
  float h5 = fract(9967.0*h0);
  if (h4 < 0.5) {
    return vec4(0.0);
  }
  float fi = exp(-0.25*max(z-2.0, 0.0));
  float aa = mix(0.0125, 2.0/RESOLUTION.y, fi);
  float r  = sz*mix(0.1, 0.475, h0*h0);
  float amp = mix(0.5, 0.5, h3)*r;
  cp.x -= amp*sin(mix(3.0, 0.25, h0)*TIME+TAU*h2);
  cp.x += 0.95*(sz-r-amp)*sign(h3-0.5)*h3;
  cp.y += 0.475*(sz-2.0*r)*sign(h5-0.5)*h5;
  float d = length(cp)-r;
  if (d > aa) {
    return vec4(0.0);
  }
  vec3 ocol = (0.5+0.5*sin(vec3(0.0, 1.0, 2.0)+h1*TAU));
  vec3 icol = sqrt(ocol);
  ocol *= 1.5;
  icol *= 2.0;
  const vec3 lightDir = normalize(vec3(1.0, 1.5, 2.0));
  float z2 = (r*r-dot(cp, cp));
  vec3 col = ocol;
  float t = smoothstep(aa, -aa, d);
  if (z2 > 0.0) {
    float zz = sqrt(z2);
    t *= mix(1.0, 0.8, zz/r);
    vec3 nn = normalize(vec3(cp, zz));
    float dd = max(dot(lightDir, nn), 0.0);
    col = mix(ocol, icol, dd*dd*dd);
  }
  col *= mix(0.8, 1.0, h0);
  col = mix(bgcol, col, fi);
  return vec4(col, t);
}

float tanh_approx(float x) {
  float x2 = x*x;
  return clamp(x*(27.0 + x2)/(27.0+9.0*x2), -1.0, 1.0);
}

vec3 effect(vec2 p, vec2 pp) {
  const vec3 bgcol0 = vec3(0.1, 0.0, 1.0)*0.1;
  const vec3 bgcol1 = vec3(0.0, 0.4, 1.0)*0.6;
  vec3 bgcol = mix(bgcol1, bgcol0, tanh_approx(1.5*length(p)));
  vec3 col = bgcol;

  for (int i = 0; i < 12; ++i) {
    float fi = float(i);
    float z = 12.0 - fi;
    float zf = 4.0/(4.0 + 12.0 - fi);
    vec2 sp = p;
    float h = hash1(fi+1234.5);
    sp.y += -mix(0.2, 0.3, h*h)*TIME*zf;
    sp += h;
    vec4 pcol = plane(sp, fi, zf, z, bgcol);
    col = mix(col, pcol.xyz, pcol.w);
  }
  col *= smoothstep(1.5, 0.5, length(pp));
  col = clamp(col, 0.0, 1.0);
  col = sqrt(col);
  return col;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 q = fragCoord/RESOLUTION.xy;
  vec2 p = -1. + 2. * q;
  vec2 pp = p;
  p.x *= RESOLUTION.x/RESOLUTION.y;
  vec3 col = effect(p, pp);
  fragColor = vec4(col, 1.0);
}

void main() {
  vec4 col;
  mainImage(col, gl_FragCoord.xy);
  gl_FragColor = col;
}
`

const FRAGMENT_BY_KIND: Record<ShaderBackgroundKind, string> = {
  'learn-basic': learnBasicFragment,
  'neon-tunnel': neonTunnelFragment,
  'orb-field': orbFieldFragment,
}

export type ShaderBackground = {
  kind: ShaderBackgroundKind
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  uniforms: {
    iTime: { value: number }
    iResolution: { value: THREE.Vector3 }
  }
  setKind: (kind: ShaderBackgroundKind) => void
  setSize: (w: number, h: number) => void
  dispose: () => void
}

/** @deprecated Prefer ShaderBackground */
export type NeonTunnelBackground = ShaderBackground

export function createShaderBackground(
  kind: ShaderBackgroundKind = 'neon-tunnel',
): ShaderBackground {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const uniforms = {
    iTime: { value: 0 },
    iResolution: { value: new THREE.Vector3(1, 1, 1) },
  }

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader: FRAGMENT_BY_KIND[kind],
    depthTest: false,
    depthWrite: false,
  })

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  scene.add(mesh)

  let current: ShaderBackgroundKind = kind

  return {
    get kind() {
      return current
    },
    scene,
    camera,
    uniforms,
    setKind(next: ShaderBackgroundKind) {
      if (next === current) return
      current = next
      material.fragmentShader = FRAGMENT_BY_KIND[next]
      material.needsUpdate = true
    },
    setSize(w: number, h: number) {
      uniforms.iResolution.value.set(w, h, 1)
    },
    dispose() {
      material.dispose()
      mesh.geometry.dispose()
    },
  }
}

export function createNeonTunnelBackground(): ShaderBackground {
  return createShaderBackground('neon-tunnel')
}
