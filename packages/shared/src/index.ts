/** Single renderable point */
export interface RenderPoint {
  id: string
  /** Geographic longitude (Cesium) or local X (Three) */
  x: number
  /** Geographic latitude (Cesium) or local Y (Three) */
  y: number
  /** Height / Z */
  z: number
  /** Hex color, e.g. #3b82f6 */
  color: string
  /** Pixel / world size */
  size: number
  /** Optional categorical label */
  label?: string
  /** Optional scalar for heat / intensity styling */
  value?: number
  /** Arbitrary metadata from agent context */
  meta?: Record<string, unknown>
}

export type EngineKind = 'cesium' | 'three' | 'both'

export type PointLayout =
  | 'scatter'
  | 'grid'
  | 'cluster'
  | 'path'
  | 'ring'
  | 'heatmap-sample'

export interface GeoBounds {
  west: number
  south: number
  east: number
  north: number
  minHeight?: number
  maxHeight?: number
}

export interface LocalBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

/** Scene / business context fed to the agent */
export interface SceneContext {
  /** Free-form description: city, sensors, simulation, etc. */
  description: string
  /** Preferred render engine */
  engine?: EngineKind
  /** Desired point count (agent may clamp) */
  count?: number
  /** Layout hint */
  layout?: PointLayout
  /** Geographic focus (Cesium) */
  geoCenter?: { lon: number; lat: number; height?: number }
  geoBounds?: GeoBounds
  /** Local AABB (Three) */
  localBounds?: LocalBounds
  /** Domain tags: iot | traffic | weather | poi | simulation */
  domain?: string
  /** Extra structured hints */
  extras?: Record<string, unknown>
}

export interface RenderStyle {
  opacity?: number
  blend?: 'opaque' | 'translucent' | 'additive'
  sizeAttenuation?: boolean
  showLabels?: boolean
  colorRamp?: string[]
}

export interface BatchRenderJob {
  id: string
  name: string
  engine: EngineKind
  layout: PointLayout
  points: RenderPoint[]
  style: RenderStyle
  contextSummary: string
  createdAt: string
}

export interface AgentGenerateRequest {
  context: SceneContext
  /** Conversation / follow-up notes */
  message?: string
  /** Prior job id for refinement */
  refineFromJobId?: string
  /** When false, skip LangChain / LLM enrichment and use rule agent only */
  useLlm?: boolean
}

export interface AgentGenerateResponse {
  job: BatchRenderJob
  rationale: string
  suggestions: string[]
}

/** @deprecated Prefer AgentStreamEvent — kept for older SSE clients */
export type AgentSseEvent = AgentStreamEvent

/** Progress / result events shared by SSE and WebSocket text frames */
export type AgentStreamEvent =
  | { type: 'status'; message: string }
  | { type: 'enriched'; note?: string; context: SceneContext }
  | {
      type: 'result'
      job: BatchRenderJob
      rationale: string
      suggestions: string[]
    }
  | { type: 'error'; message: string }

/** WebSocket client → server */
export type AgentWsClientMessage = {
  type: 'generate'
  request: AgentGenerateRequest
}

/** WebSocket server → client (text JSON). Binary frames follow job-meta. */
export type AgentWsServerMessage =
  | { type: 'status'; message: string }
  | { type: 'enriched'; note?: string; context: SceneContext }
  | {
      type: 'job-meta'
      job: Omit<BatchRenderJob, 'points'>
      pointCount: number
      rationale: string
      suggestions: string[]
    }
  | { type: 'points-chunk'; index: number; totalChunks: number; pointCount: number }
  | { type: 'done' }
  | { type: 'error'; message: string }

export type { BinaryEncodablePoint } from './pointBinary.js'
export {
  POINT_BINARY_STRIDE,
  encodePointsBinary,
  splitBinaryChunks,
} from './pointBinary.js'

export interface AgentChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: string
  jobId?: string
}

export const DEFAULT_COLOR_RAMP = [
  '#0ea5e9',
  '#22c55e',
  '#eab308',
  '#f97316',
  '#ef4444',
  '#a855f7',
]
