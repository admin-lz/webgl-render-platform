import type { BatchRenderJob, SceneContext } from '@prp/shared'

export { generateBatch } from '@/api/agentSocket'

const API_BASE = import.meta.env.VITE_API_BASE || ''

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

export function fetchJobs() {
  return request<{ jobs: BatchRenderJob[] }>('/api/jobs')
}

export function fetchPresets() {
  return request<{
    presets: Array<{ title: string; context: SceneContext }>
  }>('/api/presets')
}

export function fetchHealth() {
  return request<{
    ok: boolean
    llmConfigured: boolean
    model: string | null
  }>('/api/health')
}

export function clearSession() {
  return request<{ ok: boolean }>('/api/session', { method: 'DELETE' })
}
