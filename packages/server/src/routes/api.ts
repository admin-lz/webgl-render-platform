import { Router, type Response } from 'express'
import { z } from 'zod'
import {
  clearAll,
  getChat,
  getJob,
  listJobs,
  runAgentGenerate,
} from '../agent/agentService.js'

const contextSchema = z.object({
  description: z.string().min(1),
  engine: z.enum(['cesium', 'three', 'both']).optional(),
  count: z.number().int().positive().max(100_000).optional(),
  layout: z
    .enum(['scatter', 'grid', 'cluster', 'path', 'ring', 'heatmap-sample'])
    .optional(),
  geoCenter: z
    .object({
      lon: z.number(),
      lat: z.number(),
      height: z.number().optional(),
    })
    .optional(),
  geoBounds: z
    .object({
      west: z.number(),
      south: z.number(),
      east: z.number(),
      north: z.number(),
      minHeight: z.number().optional(),
      maxHeight: z.number().optional(),
    })
    .optional(),
  localBounds: z
    .object({
      minX: z.number(),
      maxX: z.number(),
      minY: z.number(),
      maxY: z.number(),
      minZ: z.number(),
      maxZ: z.number(),
    })
    .optional(),
  domain: z.string().optional(),
  extras: z.record(z.unknown()).optional(),
})

const generateSchema = z.object({
  context: contextSchema,
  message: z.string().optional(),
  refineFromJobId: z.string().optional(),
  useLlm: z.boolean().optional(),
})

export const apiRouter = Router()

apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'point-render-agent',
    time: new Date().toISOString(),
    llmConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    model: process.env.OPENAI_MODEL || null,
  })
})

function writeSse(res: Response, event: unknown) {
  if (res.writableEnded) return
  res.write(`data: ${JSON.stringify(event)}\n\n`)
}

apiRouter.post('/agent/generate', async (req, res) => {
  const parsed = generateSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() })
    return
  }

  res.status(200)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  // Avoid Express/Node treating request-body completion as "client gone"
  // (req 'close' fires after body is read on POST, which used to skip res.end()).
  res.flushHeaders?.()

  try {
    await runAgentGenerate(parsed.data, (event) => {
      writeSse(res, event)
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'generate failed'
    writeSse(res, { type: 'error', message })
  } finally {
    if (!res.writableEnded) {
      res.write('data: [DONE]\n\n')
      res.end()
    }
  }
})

apiRouter.get('/jobs', (_req, res) => {
  res.json({ jobs: listJobs() })
})

apiRouter.get('/jobs/:id', (req, res) => {
  const job = getJob(req.params.id)
  if (!job) {
    res.status(404).json({ error: 'job not found' })
    return
  }
  res.json({ job })
})

apiRouter.get('/chat', (_req, res) => {
  res.json({ messages: getChat() })
})

apiRouter.delete('/session', (_req, res) => {
  clearAll()
  res.json({ ok: true })
})

apiRouter.get('/presets', (_req, res) => {
  res.json({
    presets: [
      {
        title: '北京物联网传感器散点',
        context: {
          description: '在北京城区部署物联网传感器节点，需要批量散点渲染',
          engine: 'cesium',
          domain: 'iot',
          count: 1200,
          geoCenter: { lon: 116.3974, lat: 39.9093, height: 80 },
        },
      },
      {
        title: '交通拥堵热点聚类',
        context: {
          description: '城市主干道交通拥堵热点聚类可视化',
          engine: 'cesium',
          domain: 'traffic',
          layout: 'cluster',
          count: 2500,
          geoCenter: { lon: 121.4737, lat: 31.2304, height: 60 },
        },
      },
      {
        title: '室内粒子仿真环状分布',
        context: {
          description: '室内三维场景粒子环状分布仿真',
          engine: 'three',
          domain: 'simulation',
          layout: 'ring',
          count: 600,
        },
      },
      {
        title: '双引擎路径采样',
        context: {
          description: '沿地理路径采样点，同时在 Cesium 与 Three 中对照查看',
          engine: 'both',
          domain: 'poi',
          layout: 'path',
          count: 320,
          geoCenter: { lon: 113.2644, lat: 23.1291, height: 40 },
        },
      },
    ],
  })
})
