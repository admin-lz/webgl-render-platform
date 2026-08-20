import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { BatchRenderJob, RenderPoint } from '@prp/shared'
import type { PreparedPointCloud } from '@/types/preparedPoints'
import {
  createShaderBackground,
  isShaderBackground,
  type SceneBackgroundKind,
  type ShaderBackground,
} from '@/lib/neonTunnelShader'

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = Number.parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Approximate lon/lat/height → local ENU meters around the cloud centroid. */
function geoToLocalMeters(points: RenderPoint[]): Array<{ x: number; y: number; z: number }> {
  let lon0 = 0
  let lat0 = 0
  for (const p of points) {
    lon0 += p.x
    lat0 += p.y
  }
  lon0 /= points.length
  lat0 /= points.length
  const metersPerDegLon = 111_320 * Math.cos((lat0 * Math.PI) / 180)
  const metersPerDegLat = 110_540

  return points.map((p) => ({
    x: (p.x - lon0) * metersPerDegLon,
    // Three uses Y-up: height → y, north → z
    y: p.z,
    z: (p.y - lat0) * metersPerDegLat,
  }))
}

function toLocalPositions(
  points: RenderPoint[],
  coordinateSystem: 'geo' | 'local',
): Array<{ x: number; y: number; z: number }> {
  if (coordinateSystem === 'geo') {
    return geoToLocalMeters(points)
  }
  // Local scene already uses x/y/z; remap to Three Y-up (x, z-up → y, y → z)
  return points.map((p) => ({ x: p.x, y: p.z, z: p.y }))
}

/** Circular point sprites via fragment discard on gl_PointCoord (not default square quads). */
function createCirclePointsMaterial(additive: boolean, baseSize: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uBaseSize: { value: baseSize },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 color;
      varying vec3 vColor;
      uniform float uPixelRatio;
      uniform float uBaseSize;

      void main() {
        vColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float atten = uBaseSize * aSize * uPixelRatio * (180.0 / max(1.0, -mvPosition.z));
        gl_PointSize = clamp(atten, 2.0, 48.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      uniform float uOpacity;

      void main() {
        // Sprite local xy == Shadertoy cp; disc radius is 1 (the point quad).
        vec2 cp = gl_PointCoord * 2.0 - 1.0;
        float d = length(cp) - 1.0;
        float aa = fwidth(d);
        float t = smoothstep(aa, -aa, d);
        if (t < 0.01) discard;

        vec3 ocol = vColor;
        vec3 icol = sqrt(ocol) * 2.0;
        vec3 col = ocol;

        // Hemisphere z from circle: z^2 = r^2 - x^2 - y^2, r = 1
        float z2 = 1.0 - dot(cp, cp);
        if (z2 > 0.0) {
          float z = sqrt(z2);
          t *= mix(1.0, 0.8, z);
          vec3 nn = normalize(vec3(cp, z));
          const vec3 lightDir = normalize(vec3(1.0, 1.5, 2.0));
          float dd = max(dot(lightDir, nn), 0.0);
          col = mix(ocol, icol, dd * dd * dd);
        }

        gl_FragColor = vec4(col, t * uOpacity);
      }
    `,
  })
}

export function useThreeScene(container: Ref<HTMLElement | null>) {
  const ready = ref(false)
  const fps = ref(0)
  const backgroundKind = ref<SceneBackgroundKind>('neon-tunnel')
  const renderer = shallowRef<THREE.WebGLRenderer | null>(null)
  let scene: THREE.Scene | null = null
  let camera: THREE.PerspectiveCamera | null = null
  let controls: OrbitControls | null = null
  let pointsObj: THREE.Points | null = null
  let gridHelper: THREE.GridHelper | null = null
  let background: ShaderBackground | null = null
  let raf = 0
  let resizeObserver: ResizeObserver | null = null
  let frameCount = 0
  let fpsLastTs = 0
  let startTs = 0

  const disposePoints = () => {
    if (!scene || !pointsObj) return
    scene.remove(pointsObj)
    pointsObj.geometry.dispose()
    const mat = pointsObj.material
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
    else mat.dispose()
    pointsObj = null
  }

  const renderPoints = (
    points: RenderPoint[],
    additive: boolean,
    coordinateSystem: 'geo' | 'local',
  ) => {
    if (!scene || points.length === 0) return
    disposePoints()

    const local = toLocalPositions(points, coordinateSystem)

    let minX = Infinity
    let minY = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let maxZ = -Infinity
    for (const p of local) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
      minZ = Math.min(minZ, p.z)
      maxZ = Math.max(maxZ, p.z)
    }
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    const cz = (minZ + maxZ) / 2
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6)
    const scale = 80 / span

    const positions = new Float32Array(points.length * 3)
    const colors = new Float32Array(points.length * 3)
    const sizes = new Float32Array(points.length)

    for (let i = 0; i < points.length; i++) {
      const p = local[i]
      positions[i * 3] = (p.x - cx) * scale
      positions[i * 3 + 1] = (p.y - cy) * scale
      positions[i * 3 + 2] = (p.z - cz) * scale
      const [r, g, b] = hexToRgb(points[i].color)
      colors[i * 3] = r / 255
      colors[i * 3 + 1] = g / 255
      colors[i * 3 + 2] = b / 255
      sizes[i] = Math.max(0.6, (points[i].size || 6) / 6)
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))

    const material = createCirclePointsMaterial(additive, 6)

    pointsObj = new THREE.Points(geometry, material)
    scene.add(pointsObj)

    geometry.computeBoundingSphere()
    const sphere = geometry.boundingSphere
    if (sphere && camera && controls) {
      const rad = Math.max(20, sphere.radius * 2.2)
      camera.position.set(rad, rad * 0.7, rad)
      controls.target.copy(sphere.center)
      controls.update()
    }
  }

  const renderPrepared = (cloud: PreparedPointCloud, additive: boolean) => {
    if (!scene || cloud.count === 0) return
    disposePoints()

    const src = cloud.localPositions
    const count = cloud.count
    let minX = Infinity
    let minY = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let maxZ = -Infinity
    for (let i = 0; i < count; i++) {
      const x = src[i * 3]
      const y = src[i * 3 + 1]
      const z = src[i * 3 + 2]
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
    }
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    const cz = (minZ + maxZ) / 2
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6)
    const scale = 80 / span

    const positions = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)
    const sizes = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (src[i * 3] - cx) * scale
      positions[i * 3 + 1] = (src[i * 3 + 1] - cy) * scale
      positions[i * 3 + 2] = (src[i * 3 + 2] - cz) * scale
      colors[i * 3] = cloud.colors[i * 3] / 255
      colors[i * 3 + 1] = cloud.colors[i * 3 + 1] / 255
      colors[i * 3 + 2] = cloud.colors[i * 3 + 2] / 255
      sizes[i] = Math.max(0.6, (cloud.sizes[i] || 6) / 6)
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))

    const material = createCirclePointsMaterial(additive, 6)
    pointsObj = new THREE.Points(geometry, material)
    scene.add(pointsObj)

    geometry.computeBoundingSphere()
    const sphere = geometry.boundingSphere
    if (sphere && camera && controls) {
      const rad = Math.max(20, sphere.radius * 2.2)
      camera.position.set(rad, rad * 0.7, rad)
      controls.target.copy(sphere.center)
      controls.update()
    }
  }

  const applyJob = (
    job: BatchRenderJob | null,
    cloud?: PreparedPointCloud | null,
  ) => {
    if (!job || (job.engine !== 'three' && job.engine !== 'both')) {
      disposePoints()
      return
    }
    const additive = job.style.blend === 'additive'
    if (cloud && cloud.count > 0) {
      renderPrepared(cloud, additive)
      return
    }
    const coordinateSystem = job.engine === 'three' ? 'local' : 'geo'
    renderPoints(job.points, additive, coordinateSystem)
  }

  const init = () => {
    if (!container.value || renderer.value) return
    const el = container.value
    const w = el.clientWidth || 1
    const h = el.clientHeight || 1

    scene = new THREE.Scene()
    scene.background = null
    scene.fog = null

    camera = new THREE.PerspectiveCamera(55, w / h, 0.1, 5000)
    camera.position.set(60, 45, 60)

    const r = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    r.setSize(w, h)
    r.autoClear = false
    el.appendChild(r.domElement)
    renderer.value = r

    background = createShaderBackground(
      isShaderBackground(backgroundKind.value) ? backgroundKind.value : 'neon-tunnel',
    )
    background.setSize(w * r.getPixelRatio(), h * r.getPixelRatio())

    controls = new OrbitControls(camera, r.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06

    gridHelper = new THREE.GridHelper(160, 32, '#2dd4bf', '#1e2a40')
    gridHelper.position.y = 0
    gridHelper.visible = backgroundKind.value === 'none'
    scene.add(gridHelper)

    const ambient = new THREE.AmbientLight(0xffffff, 0.55)
    const dir = new THREE.DirectionalLight(0x9ad7ff, 0.8)
    dir.position.set(40, 80, 20)
    scene.add(ambient, dir)

    startTs = performance.now()

    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick)
      if (!fpsLastTs) fpsLastTs = ts
      frameCount += 1
      const elapsed = ts - fpsLastTs
      if (elapsed >= 500) {
        fps.value = Math.round((frameCount * 1000) / elapsed)
        frameCount = 0
        fpsLastTs = ts
      }
      controls?.update()
      if (!scene || !camera) return

      r.clear()
      if (isShaderBackground(backgroundKind.value) && background) {
        background.uniforms.iTime.value = (ts - startTs) / 1000
        r.render(background.scene, background.camera)
        r.clearDepth()
      } else {
        r.setClearColor(0x0a1220, 1)
        r.clear()
      }
      r.render(scene, camera)
    }
    tick(performance.now())

    resizeObserver = new ResizeObserver(() => {
      if (!container.value || !camera || !renderer.value) return
      const nw = container.value.clientWidth || 1
      const nh = container.value.clientHeight || 1
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.value.setSize(nw, nh)
      const pr = renderer.value.getPixelRatio()
      background?.setSize(nw * pr, nh * pr)
      const mat = pointsObj?.material
      if (mat && !Array.isArray(mat) && 'uniforms' in mat) {
        const shader = mat as THREE.ShaderMaterial
        if (shader.uniforms?.uPixelRatio) {
          shader.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2)
        }
      }
    })
    resizeObserver.observe(el)
    ready.value = true
  }

  const setBackgroundKind = (kind: SceneBackgroundKind) => {
    backgroundKind.value = kind
    if (isShaderBackground(kind)) background?.setKind(kind)
    if (gridHelper) gridHelper.visible = kind === 'none'
    if (kind === 'none' && scene) {
      scene.fog = new THREE.FogExp2('#0a1220', 0.008)
    } else if (scene) {
      scene.fog = null
    }
  }

  onBeforeUnmount(() => {
    cancelAnimationFrame(raf)
    resizeObserver?.disconnect()
    disposePoints()
    controls?.dispose()
    background?.dispose()
    background = null
    gridHelper = null
    if (renderer.value) {
      renderer.value.dispose()
      renderer.value.domElement.remove()
    }
    renderer.value = null
    scene = null
    camera = null
    controls = null
    fps.value = 0
  })

  return { ready, fps, backgroundKind, init, applyJob, setBackgroundKind }
}

export function bindThreeJob(
  container: Ref<HTMLElement | null>,
  job: Ref<BatchRenderJob | null>,
  cloud?: Ref<PreparedPointCloud | null>,
) {
  const api = useThreeScene(container)
  watch(
    () => [job.value, cloud?.value] as const,
    ([j, c]) => api.applyJob(j, c),
  )
  return api
}
