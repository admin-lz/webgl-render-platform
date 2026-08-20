import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type * as CesiumNS from 'cesium'
import type { BatchRenderJob, RenderPoint } from '@prp/shared'
import { getCesium } from '@/lib/cesium'
import { createLitPointsPrimitive } from '@/lib/cesiumLitPoints'
import type { PreparedPointCloud } from '@/types/preparedPoints'

type CesiumViewer = InstanceType<(typeof CesiumNS)['Viewer']>
type LabelCollection = InstanceType<(typeof CesiumNS)['LabelCollection']>
type Primitive = InstanceType<(typeof CesiumNS)['Primitive']>

function waitForSize(el: HTMLElement, timeoutMs = 3000): Promise<boolean> {
  if (el.clientWidth > 0 && el.clientHeight > 0) return Promise.resolve(true)
  return new Promise((resolve) => {
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        ro.disconnect()
        resolve(true)
      }
    })
    ro.observe(el)
    window.setTimeout(() => {
      ro.disconnect()
      resolve(el.clientWidth > 0 && el.clientHeight > 0)
    }, timeoutMs)
  })
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = Number.parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function useCesiumViewer(container: Ref<HTMLElement | null>) {
  const viewer = shallowRef<CesiumViewer | null>(null)
  const ready = ref(false)
  const fps = ref(0)
  const initError = ref('')
  let litPoints: Primitive | null = null
  let labelCollection: LabelCollection | null = null
  let resizeObserver: ResizeObserver | null = null
  let initPromise: Promise<void> | null = null
  let removeFpsListener: (() => void) | null = null
  let frameCount = 0
  let fpsLastTs = 0
  let addToken = 0

  const resize = () => {
    const v = viewer.value
    const el = container.value
    if (!v || v.isDestroyed() || !el) return
    if (el.clientWidth === 0 || el.clientHeight === 0) return
    v.resize()
  }

  const init = async () => {
    if (viewer.value) {
      resize()
      return
    }
    if (initPromise) return initPromise
    if (!container.value) return

    initPromise = (async () => {
      const el = container.value
      if (!el || viewer.value) return

      await waitForSize(el)

      let Cesium: typeof CesiumNS
      try {
        Cesium = getCesium()
      } catch (e) {
        initError.value = e instanceof Error ? e.message : 'Cesium CDN load failed'
        console.error(initError.value)
        return
      }

      const token = import.meta.env.VITE_CESIUM_ION_TOKEN as string | undefined
      if (token) {
        Cesium.Ion.defaultAccessToken = token
      }

      const imagery = new Cesium.UrlTemplateImageryProvider({
        url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
        subdomains: ['a', 'b', 'c', 'd'],
        credit: '© OpenStreetMap © CARTO',
        maximumLevel: 18,
      })

      const v = new Cesium.Viewer(el, {
        animation: false,
        timeline: false,
        baseLayerPicker: false,
        geocoder: false,
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        fullscreenButton: false,
        infoBox: false,
        selectionIndicator: false,
        baseLayer: new Cesium.ImageryLayer(imagery),
        terrain: undefined,
      })

      v.scene.globe.show = true
      v.scene.globe.depthTestAgainstTerrain = false
      if (v.scene.skyAtmosphere) v.scene.skyAtmosphere.show = true
      v.scene.fog.enabled = true
      v.scene.globe.baseColor = Cesium.Color.fromCssColorString('#1a2332')
      v.scene.backgroundColor = Cesium.Color.fromCssColorString('#0b1220')
      v.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(116.4, 39.9, 18_000_000),
      })

      labelCollection = v.scene.primitives.add(new Cesium.LabelCollection())

      removeFpsListener = v.scene.postRender.addEventListener(() => {
        const ts = performance.now()
        if (!fpsLastTs) fpsLastTs = ts
        frameCount += 1
        const elapsed = ts - fpsLastTs
        if (elapsed >= 500) {
          fps.value = Math.round((frameCount * 1000) / elapsed)
          frameCount = 0
          fpsLastTs = ts
        }
      })

      resizeObserver = new ResizeObserver(() => resize())
      resizeObserver.observe(el)

      viewer.value = v
      ready.value = true
      initError.value = ''
      resize()
    })()

    try {
      await initPromise
    } finally {
      initPromise = null
    }
  }

  const clearPoints = () => {
    addToken += 1
    const v = viewer.value
    if (v && !v.isDestroyed() && litPoints) {
      v.scene.primitives.remove(litPoints)
    }
    litPoints = null
    labelCollection?.removeAll()
  }

  const mountLitPoints = (
    positions: Float64Array,
    colors: Uint8Array,
    sizes: Float32Array,
    count: number,
    additive: boolean,
  ) => {
    if (!viewer.value || count <= 0) return
    const Cesium = getCesium()
    clearPoints()
    const primitive = createLitPointsPrimitive(Cesium, {
      positions,
      colors,
      sizes,
      count,
      additive,
    })
    if (!primitive) return
    litPoints = viewer.value.scene.primitives.add(primitive)
  }

  const renderPoints = (
    points: RenderPoint[],
    showLabels: boolean,
    additive: boolean,
  ) => {
    if (!viewer.value || !labelCollection) return
    const Cesium = getCesium()
    const count = points.length
    if (count === 0) {
      clearPoints()
      return
    }

    const positions = new Float64Array(count * 3)
    const colors = new Uint8Array(count * 3)
    const sizes = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const p = points[i]
      const c = Cesium.Cartesian3.fromDegrees(p.x, p.y, p.z)
      positions[i * 3] = c.x
      positions[i * 3 + 1] = c.y
      positions[i * 3 + 2] = c.z
      const [r, g, b] = hexToRgb(p.color)
      colors[i * 3] = r
      colors[i * 3 + 1] = g
      colors[i * 3 + 2] = b
      sizes[i] = Math.max(6, p.size)
    }

    mountLitPoints(positions, colors, sizes, count, additive)

    if (showLabels) {
      for (const p of points) {
        if (!p.label) continue
        labelCollection.add({
          position: Cesium.Cartesian3.fromDegrees(p.x, p.y, p.z + 8),
          text: p.label,
          font: '11px DM Sans, sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -12),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          show: points.length <= 200,
        })
      }
    }
  }

  /** Fast path: Worker-prepared ECEF + RGB buffers → one custom POINTS Primitive. */
  const renderPrepared = (cloud: PreparedPointCloud, additive: boolean) => {
    if (!viewer.value || cloud.count === 0) return
    const Cesium = getCesium()
    mountLitPoints(
      cloud.ecefPositions,
      cloud.colors,
      cloud.sizes,
      cloud.count,
      additive,
    )

    const sample: InstanceType<(typeof CesiumNS)['Cartesian3']>[] = []
    const stride = Math.max(1, Math.floor(cloud.count / 2000))
    for (let s = 0; s < cloud.count; s += stride) {
      const o = s * 3
      sample.push(
        new Cesium.Cartesian3(
          cloud.ecefPositions[o],
          cloud.ecefPositions[o + 1],
          cloud.ecefPositions[o + 2],
        ),
      )
    }
    if (sample.length && viewer.value) {
      const bs = Cesium.BoundingSphere.fromPoints(sample)
      bs.radius = Math.max(bs.radius * 1.8, 400)
      void viewer.value.camera.flyToBoundingSphere(bs, {
        duration: 1.2,
        offset: new Cesium.HeadingPitchRange(
          0,
          Cesium.Math.toRadians(-45),
          bs.radius * 2.4,
        ),
      })
    }
  }

  const flyToJob = (job: BatchRenderJob) => {
    if (!viewer.value || job.points.length === 0) return
    const Cesium = getCesium()

    const positions = job.points.map((p) =>
      Cesium.Cartesian3.fromDegrees(p.x, p.y, p.z),
    )
    const bs = Cesium.BoundingSphere.fromPoints(positions)
    bs.radius = Math.max(bs.radius * 1.8, 400)

    void viewer.value.camera.flyToBoundingSphere(bs, {
      duration: 1.2,
      offset: new Cesium.HeadingPitchRange(
        0,
        Cesium.Math.toRadians(-45),
        bs.radius * 2.4,
      ),
    })
  }

  const applyJob = (
    job: BatchRenderJob | null,
    cloud?: PreparedPointCloud | null,
  ) => {
    if (!job || (job.engine !== 'cesium' && job.engine !== 'both')) {
      clearPoints()
      return
    }
    resize()
    const additive = job.style.blend === 'additive'
    if (cloud && cloud.count > 0) {
      renderPrepared(cloud, additive)
      return
    }
    renderPoints(job.points, Boolean(job.style.showLabels), additive)
    flyToJob(job)
  }

  onBeforeUnmount(() => {
    addToken += 1
    removeFpsListener?.()
    removeFpsListener = null
    resizeObserver?.disconnect()
    resizeObserver = null
    if (viewer.value && !viewer.value.isDestroyed()) {
      viewer.value.destroy()
    }
    viewer.value = null
    litPoints = null
    labelCollection = null
    ready.value = false
    fps.value = 0
  })

  return { viewer, ready, fps, initError, init, applyJob, clearPoints, resize }
}

export function bindCesiumJob(
  container: Ref<HTMLElement | null>,
  job: Ref<BatchRenderJob | null>,
  cloud?: Ref<PreparedPointCloud | null>,
) {
  const api = useCesiumViewer(container)
  watch(
    () => [job.value, cloud?.value] as const,
    ([j, c]) => {
      if (api.ready.value) api.applyJob(j, c)
    },
  )
  return api
}
