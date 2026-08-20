import { ChatPromptTemplate } from '@langchain/core/prompts'
import { ChatOpenAI } from '@langchain/openai'
import { z } from 'zod'
import type { SceneContext } from '@prp/shared'

const sceneEnrichmentSchema = z.object({
  description: z
    .string()
    .describe('Refined scene description for batch point rendering'),
  engine: z
    .enum(['cesium', 'three', 'both'])
    .nullable()
    .describe('cesium=geo map, three=local 3D, both=compare'),
  count: z
    .number()
    .int()
    .positive()
    .max(100_000)
    .nullable()
    .describe('Suggested point count'),
  layout: z
    .enum(['scatter', 'grid', 'cluster', 'path', 'ring', 'heatmap-sample'])
    .nullable()
    .describe('Spatial layout of points'),
  domain: z
    .string()
    .nullable()
    .describe('Domain tag e.g. iot, traffic, weather, poi, simulation'),
  geoCenter: z
    .object({
      lon: z.number(),
      lat: z.number(),
      height: z.number().nullable(),
    })
    .nullable()
    .describe('Geographic focus for Cesium scenes'),
})

export type EnrichmentResult = {
  context: SceneContext
  note?: string
}

function isLangChainEnabled() {
  return Boolean(process.env.OPENAI_API_KEY?.trim())
}

function createModel() {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return null

  const baseURL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(
    /\/$/,
    '',
  )
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini'

  return new ChatOpenAI({
    apiKey,
    model,
    temperature: 0.2,
    configuration: { baseURL },
  })
}

/**
 * LangChain.js chain: natural-language scene context → structured SceneContext fields.
 * Falls back silently when OPENAI_API_KEY is missing or useLlm is false.
 */
export async function enrichSceneWithLangChain(
  ctx: SceneContext,
  message?: string,
  useLlm = true,
): Promise<EnrichmentResult> {
  if (!useLlm) {
    return { context: ctx, note: 'LLM disabled by client' }
  }
  if (!isLangChainEnabled()) {
    return { context: ctx }
  }

  const llm = createModel()
  if (!llm) return { context: ctx }

  const prompt = ChatPromptTemplate.fromMessages([
    [
      'system',
      [
        'You are the context planner for a batch point-render agent.',
        'Infer render parameters from the scene description.',
        'Prefer cesium for cities / GIS / lon-lat; three for indoor / local simulation; both when comparison is useful.',
        'Keep description concise and actionable. Only fill fields you can justify.',
      ].join(' '),
    ],
    [
      'human',
      [
        'Current SceneContext JSON:',
        '{context}',
        '',
        'User follow-up message (may be empty):',
        '{message}',
        '',
        'Return structured enrichment fields.',
      ].join('\n'),
    ],
  ])

  const chain = prompt.pipe(
    llm.withStructuredOutput(sceneEnrichmentSchema, {
      name: 'scene_context_enrichment',
      method: 'functionCalling',
    }),
  )

  try {
    const parsed = await chain.invoke({
      context: JSON.stringify(ctx),
      message: message ?? '',
    })

    const next: SceneContext = {
      ...ctx,
      description: parsed.description || ctx.description,
    }

    if (parsed.engine) next.engine = parsed.engine
    if (parsed.count != null) next.count = parsed.count
    if (parsed.layout) next.layout = parsed.layout
    if (parsed.domain) next.domain = parsed.domain
    if (parsed.geoCenter) {
      next.geoCenter = {
        lon: parsed.geoCenter.lon,
        lat: parsed.geoCenter.lat,
        ...(parsed.geoCenter.height != null ? { height: parsed.geoCenter.height } : {}),
      }
    }

    return { context: next, note: 'enriched by LangChain.js' }
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'unknown error'
    return {
      context: ctx,
      note: `LangChain unavailable (${reason.slice(0, 80)}), used rule agent`,
    }
  }
}
