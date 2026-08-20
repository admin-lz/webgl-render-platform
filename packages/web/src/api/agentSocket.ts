import type {
  AgentGenerateRequest,
  AgentGenerateResponse,
  AgentStreamEvent,
  AgentWsClientMessage,
  AgentWsServerMessage,
  BatchRenderJob,
} from '@prp/shared'
import { decodePointsInWorker } from '@/lib/pointWorker'
import type { PreparedPointCloud } from '@/types/preparedPoints'

function wsUrl() {
  const base = import.meta.env.VITE_API_BASE || ''
  if (base) {
    const u = new URL(base)
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:'
    u.pathname = '/ws/agent'
    u.search = ''
    u.hash = ''
    return u.toString()
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${location.host}/ws/agent`
}

export type GenerateBatchResult = AgentGenerateResponse & {
  cloud: PreparedPointCloud
}

/**
 * Generate via WebSocket: JSON status/meta + binary point chunks,
 * then decode/prepare buffers inside a Web Worker.
 */
export function generateBatch(
  body: AgentGenerateRequest,
  onEvent?: (event: AgentStreamEvent) => void,
): Promise<GenerateBatchResult> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl())
    ws.binaryType = 'arraybuffer'

    let jobMeta: Omit<BatchRenderJob, 'points'> | null = null
    let rationale = ''
    let suggestions: string[] = []
    let pointCount = 0
    const binaryChunks: ArrayBuffer[] = []
    let settled = false

    const fail = (err: Error) => {
      if (settled) return
      settled = true
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      reject(err)
    }

    ws.onerror = () => fail(new Error('WebSocket connection failed'))

    ws.onopen = () => {
      const msg: AgentWsClientMessage = { type: 'generate', request: body }
      ws.send(JSON.stringify(msg))
    }

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') {
        binaryChunks.push(ev.data as ArrayBuffer)
        return
      }

      let msg: AgentWsServerMessage
      try {
        msg = JSON.parse(ev.data) as AgentWsServerMessage
      } catch {
        return
      }

      if (msg.type === 'status') {
        onEvent?.({ type: 'status', message: msg.message })
      } else if (msg.type === 'enriched') {
        onEvent?.({
          type: 'enriched',
          note: msg.note,
          context: msg.context,
        })
      } else if (msg.type === 'error') {
        onEvent?.({ type: 'error', message: msg.message })
        fail(new Error(msg.message))
      } else if (msg.type === 'job-meta') {
        jobMeta = msg.job
        pointCount = msg.pointCount
        rationale = msg.rationale
        suggestions = msg.suggestions
        onEvent?.({
          type: 'status',
          message: `收到任务元数据，等待 ${pointCount} 点二进制…`,
        })
      } else if (msg.type === 'points-chunk') {
        onEvent?.({
          type: 'status',
          message: `接收点云分片 ${msg.index + 1}/${msg.totalChunks}`,
        })
      } else if (msg.type === 'done') {
        void (async () => {
          try {
            if (!jobMeta) throw new Error('missing job-meta')
            onEvent?.({ type: 'status', message: 'Web Worker 解码点云…' })
            const coordinateSystem = jobMeta.engine === 'three' ? 'local' : 'geo'
            const cloud = await decodePointsInWorker(binaryChunks, coordinateSystem)
            const job: BatchRenderJob = { ...jobMeta, points: [] }
            onEvent?.({
              type: 'result',
              job,
              rationale,
              suggestions,
            })
            settled = true
            ws.close()
            resolve({ job, rationale, suggestions, cloud })
          } catch (e) {
            fail(e instanceof Error ? e : new Error('decode failed'))
          }
        })()
      }
    }

    ws.onclose = () => {
      if (!settled) fail(new Error('WebSocket closed before done'))
    }
  })
}
