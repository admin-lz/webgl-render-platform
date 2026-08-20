import type * as CesiumNS from 'cesium'

type Cesium = typeof CesiumNS
type Primitive = InstanceType<Cesium['Primitive']>

const vertexShader = /* glsl */ `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 aColor;
in float aSize;
in float batchId;

out vec3 v_color;

void main() {
  vec4 p = czm_translateRelativeToEye(position3DHigh, position3DLow);
  vec4 positionEC = czm_modelViewRelativeToEye * p;
  gl_Position = czm_projection * positionEC;

  // Match PointPrimitive pixelSize feel; slight distance falloff for readability
  float dist = length(positionEC.xyz);
  gl_PointSize = clamp(aSize * (180.0 / max(dist, 1.0)), 2.0, 48.0);
  v_color = aColor;
}
`

const fragmentShader = /* glsl */ `
in vec3 v_color;

void main() {
  vec2 cp = gl_PointCoord * 2.0 - 1.0;
  float d = length(cp) - 1.0;
  float aa = fwidth(d);
  float t = smoothstep(aa, -aa, d);
  if (t < 0.01) {
    discard;
  }

  vec3 ocol = v_color;
  vec3 icol = sqrt(ocol) * 2.0;
  vec3 col = ocol;

  float z2 = 1.0 - dot(cp, cp);
  if (z2 > 0.0) {
    float z = sqrt(z2);
    t *= mix(1.0, 0.8, z);
    vec3 nn = normalize(vec3(cp, z));
    vec3 lightDir = normalize(vec3(1.0, 1.5, 2.0));
    float dd = max(dot(lightDir, nn), 0.0);
    col = mix(ocol, icol, dd * dd * dd);
  }

  out_FragColor = vec4(col, t * 0.92);
}
`

export type LitPointsInput = {
  /** ECEF xyz, length count*3 */
  positions: Float64Array
  /** RGB 0–255, length count*3 */
  colors: Uint8Array
  /** Pixel-ish sizes, length count */
  sizes: Float32Array
  count: number
  additive?: boolean
}

/**
 * Custom POINTS Primitive with circle + fake sphere lighting
 * (same look as Three createCirclePointsMaterial).
 */
export function createLitPointsPrimitive(
  Cesium: Cesium,
  input: LitPointsInput,
): Primitive | null {
  const { count, positions, colors, sizes, additive = false } = input
  if (count <= 0) return null

  const pos = positions.slice(0, count * 3)
  const aColor = new Float32Array(count * 3)
  const aSize = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    aColor[i * 3] = colors[i * 3] / 255
    aColor[i * 3 + 1] = colors[i * 3 + 1] / 255
    aColor[i * 3 + 2] = colors[i * 3 + 2] / 255
    aSize[i] = Math.max(4, sizes[i] || 6)
  }

  const geometry = new Cesium.Geometry({
    attributes: {
      position: new Cesium.GeometryAttribute({
        componentDatatype: Cesium.ComponentDatatype.DOUBLE,
        componentsPerAttribute: 3,
        values: pos,
      }),
      aColor: new Cesium.GeometryAttribute({
        componentDatatype: Cesium.ComponentDatatype.FLOAT,
        componentsPerAttribute: 3,
        values: aColor,
      }),
      aSize: new Cesium.GeometryAttribute({
        componentDatatype: Cesium.ComponentDatatype.FLOAT,
        componentsPerAttribute: 1,
        values: aSize,
      }),
    },
    primitiveType: Cesium.PrimitiveType.POINTS,
    boundingSphere: Cesium.BoundingSphere.fromVertices(pos),
  })

  const appearance = new Cesium.Appearance({
    translucent: true,
    renderState: {
      depthTest: { enabled: false },
      depthMask: false,
      blending: additive
        ? Cesium.BlendingState.ADDITIVE_BLEND
        : Cesium.BlendingState.ALPHA_BLEND,
    },
    vertexShaderSource: vertexShader,
    fragmentShaderSource: fragmentShader,
  })

  return new Cesium.Primitive({
    geometryInstances: new Cesium.GeometryInstance({ geometry }),
    appearance,
    asynchronous: false,
    allowPicking: false,
    compressVertices: false,
  })
}
