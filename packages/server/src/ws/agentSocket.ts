import type { Server as HttpServer } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  encodePointsBinary,
  splitBinaryChunks,
  POINT_BINARY_STRIDE,
  type AgentGenerateRequest,
  type AgentWsClientMessage,
  type AgentWsServerMessage,
} from '@prp/shared'
import { runAgentGenerate } from '../agent/agentService.js'

function sendJson(ws: WebSocket, msg: AgentWsServerMessage) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg))
  }
}

async function handleGenerate(ws: WebSocket, request: AgentGenerateRequest) {
  try {
    const result = await runAgentGenerate(request, (event) => {
      if (event.type === 'status') {
        sendJson(ws, { type: 'status', message: event.message })
      } else if (event.type === 'enriched') {
        sendJson(ws, {
          type: 'enriched',
          note: event.note,
          context: event.context,
        })
      } else if (event.type === 'error') {
        sendJson(ws, { type: 'error', message: event.message })
      }
      // skip full JSON result — points go binary below
    })

    const { points, ...jobMeta } = result.job
    sendJson(ws, {
      type: 'job-meta',
      job: jobMeta,
      pointCount: points.length,
      rationale: result.rationale,
      suggestions: result.suggestions,
    })

    sendJson(ws, { type: 'status', message: `推送二进制点云（${points.length}）…` })

    const packed = encodePointsBinary(points)
    const chunks = splitBinaryChunks(packed, 50_000)
    for (let i = 0; i < chunks.length; i++) {
      sendJson(ws, {
        type: 'points-chunk',
        index: i,
        totalChunks: chunks.length,
        pointCount: Math.floor(chunks[i].byteLength / POINT_BINARY_STRIDE),
      })
      if (ws.readyState === ws.OPEN) {
        ws.send(chunks[i])
      }
    }

    sendJson(ws, { type: 'done' })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'generate failed'
    sendJson(ws, { type: 'error', message })
  }
}

export function attachAgentWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws/agent' })

  wss.on('connection', (ws) => {
    ws.on('message', (data, isBinary) => {
      if (isBinary) return
      void (async () => {
        try {
          const msg = JSON.parse(String(data)) as AgentWsClientMessage
          if (msg.type !== 'generate') {
            sendJson(ws, { type: 'error', message: 'unknown message type' })
            return
          }
          sendJson(ws, { type: 'status', message: 'WebSocket 已连接，开始生成…' })
          await handleGenerate(ws, msg.request)
        } catch (err) {
          const message = err instanceof Error ? err.message : 'invalid message'
          sendJson(ws, { type: 'error', message })
        }
      })()
    })
  })

  return wss
}
