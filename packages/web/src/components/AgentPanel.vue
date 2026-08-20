<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { EngineKind, PointLayout, SceneContext } from '@prp/shared'
import { fetchHealth, fetchPresets } from '@/api/client'

const emit = defineEmits<{
  generate: [payload: { context: SceneContext; message?: string; useLlm: boolean }]
}>()

const description = ref('在上海城区生成交通热点聚类点云，用于批量点渲染演示')
const engine = ref<EngineKind>('both')
const layout = ref<PointLayout | ''>('')
const domain = ref('traffic')
const count = ref(1500)
const message = ref('')
const useLlm = ref(true)
const llmConfigured = ref(false)
const presets = ref<Array<{ title: string; context: SceneContext }>>([])

onMounted(async () => {
  try {
    const [presetRes, health] = await Promise.all([fetchPresets(), fetchHealth()])
    presets.value = presetRes.presets
    llmConfigured.value = health.llmConfigured
    if (!health.llmConfigured) useLlm.value = false
  } catch {
    presets.value = []
  }
})

function applyPreset(p: { title: string; context: SceneContext }) {
  description.value = p.context.description
  engine.value = p.context.engine ?? 'both'
  layout.value = p.context.layout ?? ''
  domain.value = p.context.domain ?? ''
  count.value = p.context.count ?? 1000
}

function submit() {
  const context: SceneContext = {
    description: description.value,
    engine: engine.value,
    count: count.value,
    domain: domain.value || undefined,
    layout: layout.value || undefined,
  }
  emit('generate', {
    context,
    message: message.value || undefined,
    useLlm: useLlm.value,
  })
}
</script>

<template>
  <aside class="panel">
    <header class="head">
      <div class="brand">Point Render Agent</div>
      <p class="sub">根据上下文批量生成点，并在 Cesium / Three.js 中渲染</p>
    </header>

    <label class="field">
      <span>场景上下文</span>
      <textarea v-model="description" rows="4" placeholder="描述城市、传感器、布局意图…" />
    </label>

    <label class="field">
      <span>追问 / 细化</span>
      <input v-model="message" placeholder="例如：改成环状，点数 800" />
    </label>

    <div class="row">
      <label class="field grow">
        <span>引擎</span>
        <select v-model="engine">
          <option value="both">both</option>
          <option value="cesium">cesium</option>
          <option value="three">three</option>
        </select>
      </label>
      <label class="field grow">
        <span>布局</span>
        <select v-model="layout">
          <option value="">auto</option>
          <option value="scatter">scatter</option>
          <option value="grid">grid</option>
          <option value="cluster">cluster</option>
          <option value="path">path</option>
          <option value="ring">ring</option>
          <option value="heatmap-sample">heatmap-sample</option>
        </select>
      </label>
    </div>

    <div class="row">
      <label class="field grow">
        <span>领域</span>
        <select v-model="domain">
          <option value="">general</option>
          <option value="iot">iot</option>
          <option value="traffic">traffic</option>
          <option value="weather">weather</option>
          <option value="poi">poi</option>
          <option value="simulation">simulation</option>
        </select>
      </label>
      <label class="field grow">
        <span>点数</span>
        <input v-model.number="count" type="number" min="10" max="100000" step="50" />
      </label>
    </div>

    <label class="toggle">
      <input v-model="useLlm" type="checkbox" :disabled="!llmConfigured" />
      <span>
        使用大模型增强
        <small v-if="!llmConfigured">（未配置 API Key，仅规则 Agent）</small>
        <small v-else-if="!useLlm">（已关闭，仅规则生成）</small>
      </span>
    </label>

    <button class="primary" :disabled="!description.trim()" @click="submit">
      Agent 生成并渲染
    </button>

    <section class="presets">
      <div class="sec-title">预设上下文</div>
      <button
        v-for="p in presets"
        :key="p.title"
        class="preset"
        type="button"
        @click="applyPreset(p)"
      >
        {{ p.title }}
      </button>
    </section>
  </aside>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  padding: 18px;
  background: linear-gradient(180deg, rgba(18, 28, 46, 0.96), rgba(11, 18, 32, 0.96));
  border-right: 1px solid var(--line);
  overflow: auto;
}
.head {
  margin-bottom: 4px;
}
.brand {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  background: linear-gradient(90deg, var(--accent), var(--accent-2));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.sub {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.45;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--muted);
}
.field.grow {
  flex: 1;
}
.row {
  display: flex;
  gap: 10px;
}
textarea,
input,
select {
  width: 100%;
  border: 1px solid var(--line);
  background: rgba(8, 14, 26, 0.8);
  color: var(--text);
  border-radius: 10px;
  padding: 10px 12px;
  outline: none;
}
textarea:focus,
input:focus,
select:focus {
  border-color: rgba(45, 212, 191, 0.55);
  box-shadow: 0 0 0 3px rgba(45, 212, 191, 0.12);
}
.primary {
  border: 0;
  border-radius: 12px;
  padding: 12px 14px;
  font-weight: 600;
  color: #042f2e;
  background: linear-gradient(90deg, #2dd4bf, #38bdf8);
  box-shadow: 0 10px 30px rgba(45, 212, 191, 0.22);
}
.primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.toggle {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.02);
  color: var(--text);
  font-size: 13px;
  line-height: 1.4;
  cursor: pointer;
}
.toggle input {
  width: auto;
  margin-top: 2px;
  accent-color: #2dd4bf;
}
.toggle small {
  display: block;
  color: var(--muted);
  font-size: 11px;
  margin-top: 2px;
}
.toggle:has(input:disabled) {
  opacity: 0.7;
  cursor: not-allowed;
}
.presets {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}
.sec-title {
  font-size: 12px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.preset {
  text-align: left;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.02);
  color: var(--text);
  border-radius: 10px;
  padding: 10px 12px;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.preset:hover {
  border-color: rgba(56, 189, 248, 0.45);
  background: rgba(56, 189, 248, 0.06);
}
</style>
