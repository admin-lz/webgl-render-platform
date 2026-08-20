import {
  type AgentGenerateRequest,
  type AgentGenerateResponse,
  type AgentStreamEvent,
  type BatchRenderJob,
  type EngineKind,
  type SceneContext,
} from '@prp/shared'
import { nanoid } from 'nanoid'
import { enrichSceneWithLangChain } from './langchainEnricher.js'
import { generatePointsFromContext } from './pointGenerator.js'

const jobs = new Map<string, BatchRenderJob>()
const chat: Array<{ role: 'user' | 'assistant'; content: string; timestamp: string; jobId?: string }> =
  []

export type AgentProgress = (event: AgentStreamEvent) => void

function inferEngine(ctx: SceneContext): EngineKind {
  if (ctx.engine) return ctx.engine
  const d = ctx.description.toLowerCase()
  if (/地球|地图|地理|gis|lon|lat|经纬|cesium|城市/.test(d)) return 'cesium'
  if (/室内|局部|三维场景|three|粒子|仿真室/.test(d)) return 'three'
  return 'both'
}

function mergeRefine(base: BatchRenderJob, ctx: SceneContext): SceneContext {
  return {
    ...ctx,
    description: ctx.description || base.contextSummary,
    engine: ctx.engine ?? base.engine,
    layout: ctx.layout ?? base.layout,
    count: ctx.count ?? base.points.length,
  }
}

export async function runAgentGenerate(
  req: AgentGenerateRequest,
  onProgress?: AgentProgress,
): Promise<AgentGenerateResponse> {
  const emit: AgentProgress = (event) => onProgress?.(event)

  emit({ type: 'status', message: '解析场景上下文…' })

  let ctx = { ...req.context }
  if (req.refineFromJobId) {
    const prev = jobs.get(req.refineFromJobId)
    if (prev) ctx = mergeRefine(prev, ctx)
  }

  if (req.message) {
    ctx.description = `${ctx.description}\n用户补充：${req.message}`.trim()
  }

  emit({
    type: 'status',
    message:
      req.useLlm === false
        ? '跳过 LLM，使用规则 Agent…'
        : 'LangChain 增强场景参数…',
  })

  const enriched = await enrichSceneWithLangChain(
    ctx,
    req.message,
    req.useLlm !== false,
  )
  ctx = enriched.context

  emit({
    type: 'enriched',
    note: enriched.note,
    context: ctx,
  })

  emit({ type: 'status', message: '生成批量点云…' })

  const engine = inferEngine(ctx)
  ctx.engine = engine

  const generated = generatePointsFromContext(ctx)
  const job: BatchRenderJob = {
    id: nanoid(10),
    name: `batch-${generated.layout}-${generated.points.length}`,
    engine,
    layout: generated.layout,
    points: generated.points,
    style: generated.style,
    contextSummary: ctx.description,
    createdAt: new Date().toISOString(),
  }

  jobs.set(job.id, job)

  const rationale = enriched.note
    ? `${generated.rationale}（${enriched.note}）`
    : generated.rationale

  chat.push({
    role: 'user',
    content: req.message || ctx.description,
    timestamp: new Date().toISOString(),
  })
  chat.push({
    role: 'assistant',
    content: rationale,
    timestamp: new Date().toISOString(),
    jobId: job.id,
  })

  const result: AgentGenerateResponse = {
    job,
    rationale,
    suggestions: generated.suggestions,
  }

  emit({
    type: 'result',
    job: result.job,
    rationale: result.rationale,
    suggestions: result.suggestions,
  })

  return result
}

export function listJobs(): BatchRenderJob[] {
  return [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function getJob(id: string): BatchRenderJob | undefined {
  return jobs.get(id)
}

export function getChat() {
  return chat
}

export function clearAll() {
  jobs.clear()
  chat.length = 0
}
