import {
  DEFAULT_COLOR_RAMP,
  type GeoBounds,
  type LocalBounds,
  type PointLayout,
  type RenderPoint,
  type RenderStyle,
  type SceneContext,
} from '@prp/shared'

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number) {
  return function rand() {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickColor(ramp: string[], t: number) {
  const i = clamp(Math.floor(t * (ramp.length - 1)), 0, ramp.length - 1)
  return ramp[i]
}

function inferLayout(ctx: SceneContext): PointLayout {
  if (ctx.layout) return ctx.layout
  const d = `${ctx.description} ${ctx.domain ?? ''}`.toLowerCase()
  if (/环|circle|ring|环状/.test(d)) return 'ring'
  if (/路径|path|轨迹|route|沿线/.test(d)) return 'path'
  if (/网格|grid|矩阵/.test(d)) return 'grid'
  if (/聚集|cluster|热点|热力|heatmap/.test(d)) return 'cluster'
  if (/热力|heatmap/.test(d)) return 'heatmap-sample'
  return 'scatter'
}

function inferCount(ctx: SceneContext, layout: PointLayout): number {
  if (ctx.count && ctx.count > 0) return clamp(ctx.count, 10, 100_000)
  const d = ctx.description.toLowerCase()
  if (/海量|百万|dense|dense/.test(d)) return 8000
  if (/密集|大量|batch|批量/.test(d)) return 3000
  if (layout === 'grid') return 400
  if (layout === 'path') return 200
  if (layout === 'ring') return 180
  return 800
}

function defaultGeoBounds(ctx: SceneContext): GeoBounds {
  if (ctx.geoBounds) return ctx.geoBounds
  const c = ctx.geoCenter ?? { lon: 116.3974, lat: 39.9093, height: 50 }
  const span = /城市|city|metro/.test(ctx.description.toLowerCase()) ? 0.35 : 0.08
  return {
    west: c.lon - span,
    east: c.lon + span,
    south: c.lat - span * 0.7,
    north: c.lat + span * 0.7,
    minHeight: 5,
    maxHeight: c.height ?? 120,
  }
}

function defaultLocalBounds(ctx: SceneContext): LocalBounds {
  if (ctx.localBounds) return ctx.localBounds
  return { minX: -80, maxX: 80, minY: -40, maxY: 40, minZ: 0, maxZ: 30 }
}

function domainLabels(domain?: string): string[] {
  switch ((domain ?? '').toLowerCase()) {
    case 'iot':
      return ['sensor', 'gateway', 'node']
    case 'traffic':
      return ['vehicle', 'signal', 'jam']
    case 'weather':
      return ['station', 'probe', 'sample']
    case 'poi':
      return ['shop', 'park', 'station']
    case 'simulation':
      return ['particle', 'agent', 'spawn']
    default:
      return ['point', 'sample', 'mark']
  }
}

export interface GeneratedBatch {
  points: RenderPoint[]
  layout: PointLayout
  style: RenderStyle
  rationale: string
  suggestions: string[]
}

export function generatePointsFromContext(ctx: SceneContext): GeneratedBatch {
  const layout = inferLayout(ctx)
  const count = inferCount(ctx, layout)
  const seed = hashSeed(`${ctx.description}|${layout}|${count}|${ctx.domain ?? ''}`)
  const rand = mulberry32(seed)
  const ramp = DEFAULT_COLOR_RAMP
  const labels = domainLabels(ctx.domain)
  const useGeo = ctx.engine !== 'three'
  const geo = defaultGeoBounds(ctx)
  const local = defaultLocalBounds(ctx)

  const points: RenderPoint[] = []

  const pushPoint = (
    x: number,
    y: number,
    z: number,
    value: number,
    i: number,
  ) => {
    points.push({
      id: `p-${i}`,
      x,
      y,
      z,
      value,
      color: pickColor(ramp, value),
      size: 4 + value * 10,
      label: labels[i % labels.length],
      meta: { layout, index: i },
    })
  }

  if (layout === 'grid') {
    const cols = Math.ceil(Math.sqrt(count))
    const rows = Math.ceil(count / cols)
    for (let i = 0; i < count; i++) {
      const col = i % cols
      const row = Math.floor(i / cols)
      const u = cols === 1 ? 0.5 : col / (cols - 1)
      const v = rows === 1 ? 0.5 : row / (rows - 1)
      if (useGeo) {
        pushPoint(
          lerp(geo.west, geo.east, u),
          lerp(geo.south, geo.north, v),
          lerp(geo.minHeight ?? 0, geo.maxHeight ?? 80, rand()),
          (u + v) / 2,
          i,
        )
      } else {
        pushPoint(
          lerp(local.minX, local.maxX, u),
          lerp(local.minY, local.maxY, v),
          lerp(local.minZ, local.maxZ, rand()),
          (u + v) / 2,
          i,
        )
      }
    }
  } else if (layout === 'ring') {
    for (let i = 0; i < count; i++) {
      const t = i / count
      const ang = t * Math.PI * 2
      const rJitter = 0.85 + rand() * 0.3
      if (useGeo) {
        const cx = (geo.west + geo.east) / 2
        const cy = (geo.south + geo.north) / 2
        const rx = ((geo.east - geo.west) / 2) * rJitter
        const ry = ((geo.north - geo.south) / 2) * rJitter
        pushPoint(
          cx + Math.cos(ang) * rx,
          cy + Math.sin(ang) * ry,
          lerp(geo.minHeight ?? 0, geo.maxHeight ?? 80, 0.3 + rand() * 0.5),
          t,
          i,
        )
      } else {
        const rx = ((local.maxX - local.minX) / 2) * rJitter
        const ry = ((local.maxY - local.minY) / 2) * rJitter
        const cx = (local.minX + local.maxX) / 2
        const cy = (local.minY + local.maxY) / 2
        pushPoint(
          cx + Math.cos(ang) * rx,
          cy + Math.sin(ang) * ry,
          lerp(local.minZ, local.maxZ, 0.3 + rand() * 0.5),
          t,
          i,
        )
      }
    }
  } else if (layout === 'path') {
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1)
      const wobble = Math.sin(t * Math.PI * 4) * 0.15
      if (useGeo) {
        pushPoint(
          lerp(geo.west, geo.east, t),
          lerp(geo.south, geo.north, t + wobble * (rand() - 0.5)),
          lerp(geo.minHeight ?? 0, geo.maxHeight ?? 80, 0.2 + Math.sin(t * Math.PI) * 0.5),
          t,
          i,
        )
      } else {
        pushPoint(
          lerp(local.minX, local.maxX, t),
          lerp(local.minY, local.maxY, 0.5 + wobble),
          lerp(local.minZ, local.maxZ, 0.2 + Math.sin(t * Math.PI) * 0.5),
          t,
          i,
        )
      }
    }
  } else if (layout === 'cluster' || layout === 'heatmap-sample') {
    const hubs = Math.max(3, Math.min(12, Math.round(count / 120)))
    const centers = Array.from({ length: hubs }, () => ({
      u: rand(),
      v: rand(),
      weight: 0.4 + rand() * 0.6,
    }))
    for (let i = 0; i < count; i++) {
      const hub = centers[Math.floor(rand() * centers.length)]
      const ang = rand() * Math.PI * 2
      const rad = Math.pow(rand(), 1.8) * 0.22 * hub.weight
      const u = clamp(hub.u + Math.cos(ang) * rad, 0, 1)
      const v = clamp(hub.v + Math.sin(ang) * rad, 0, 1)
      const intensity = clamp(1 - rad / 0.25, 0, 1) * hub.weight
      if (useGeo) {
        pushPoint(
          lerp(geo.west, geo.east, u),
          lerp(geo.south, geo.north, v),
          lerp(geo.minHeight ?? 0, geo.maxHeight ?? 80, intensity),
          intensity,
          i,
        )
      } else {
        pushPoint(
          lerp(local.minX, local.maxX, u),
          lerp(local.minY, local.maxY, v),
          lerp(local.minZ, local.maxZ, intensity),
          intensity,
          i,
        )
      }
    }
  } else {
    // scatter
    for (let i = 0; i < count; i++) {
      const u = rand()
      const v = rand()
      const value = rand()
      if (useGeo) {
        pushPoint(
          lerp(geo.west, geo.east, u),
          lerp(geo.south, geo.north, v),
          lerp(geo.minHeight ?? 0, geo.maxHeight ?? 80, rand()),
          value,
          i,
        )
      } else {
        pushPoint(
          lerp(local.minX, local.maxX, u),
          lerp(local.minY, local.maxY, v),
          lerp(local.minZ, local.maxZ, rand()),
          value,
          i,
        )
      }
    }
  }

  const style: RenderStyle = {
    opacity: 0.92,
    blend: layout === 'heatmap-sample' ? 'additive' : 'translucent',
    sizeAttenuation: true,
    showLabels: count <= 200,
    colorRamp: ramp,
  }

  const engineHint = ctx.engine ?? 'both'
  const rationale = [
    `根据上下文「${ctx.description.slice(0, 80)}${ctx.description.length > 80 ? '…' : ''}」`,
    `推断布局为 ${layout}，生成 ${points.length} 个点`,
    `目标引擎 ${engineHint}${ctx.domain ? `，领域 ${ctx.domain}` : ''}`,
  ].join('；')

  const suggestions = [
    '可补充 count / layout 精确控制规模与排布',
    'Cesium 场景可指定 geoCenter 或 geoBounds',
    'Three.js 场景可指定 localBounds 做室内/局部仿真',
    '追加 domain（iot/traffic/weather/poi/simulation）可切换语义标签',
  ]

  return { points, layout, style, rationale, suggestions }
}
