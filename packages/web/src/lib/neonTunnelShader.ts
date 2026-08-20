import * as THREE from 'three'

/**
 * Shadertoy-style neon tunnel flythrough (raymarched SDF).
 * Adapted: mainImage → fragment main, iTime / iResolution uniforms.
 */
const vertexShader = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const fragmentShader = /* glsl */ `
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
    red = length(p.xy - sin(p.y / 12. + vec2(5., 1.))*12.) - 1.,
    blue = length(p.xy - sin(p.y / 12. + vec2(0., 1.))*12.) - 1.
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
  // WebGL1-safe tanh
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

export type NeonTunnelBackground = {
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  uniforms: {
    iTime: { value: number }
    iResolution: { value: THREE.Vector3 }
  }
  setSize: (w: number, h: number) => void
  dispose: () => void
}

export function createNeonTunnelBackground(): NeonTunnelBackground {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const uniforms = {
    iTime: { value: 0 },
    iResolution: { value: new THREE.Vector3(1, 1, 1) },
  }

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  })

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  scene.add(mesh)

  return {
    scene,
    camera,
    uniforms,
    setSize(w: number, h: number) {
      uniforms.iResolution.value.set(w, h, 1)
    },
    dispose() {
      material.dispose()
      mesh.geometry.dispose()
    },
  }
}
