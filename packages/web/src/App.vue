<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { BatchRenderJob, SceneContext } from '@prp/shared'
import { generateBatch } from '@/api/client'
import type { PreparedPointCloud } from '@/types/preparedPoints'
import AgentPanel from '@/components/AgentPanel.vue'
import CesiumViewport from '@/components/CesiumViewport.vue'
import ThreeViewport from '@/components/ThreeViewport.vue'

const job = ref<BatchRenderJob | null>(null)
const cloud = shallowRef<PreparedPointCloud | null>(null)
const rationale = ref('')
const suggestions = ref<string[]>([])
const error = ref('')
const busy = ref(false)
const viewMode = ref<'cesium' | 'three' | 'split'>('split')


const pointCount = computed(() => cloud.value?.count ?? job.value?.points.length ?? 0)
const showCesium = computed(
  () =>
    viewMode.value !== 'three' &&
    (!job.value || job.value.engine === 'cesium' || job.value.engine === 'both'),
)
const showThree = computed(
  () =>
    viewMode.value !== 'cesium' &&
    (!job.value || job.value.engine === 'three' || job.value.engine === 'both'),
)

async function onGenerate(payload: {
  context: SceneContext
  message?: string
  useLlm: boolean
}) {
  busy.value = true
  error.value = ''
  rationale.value = '连接 Agent WebSocket…'
  suggestions.value = []
  try {
    const res = await generateBatch(
      {
        context: payload.context,
        message: payload.message,
        refineFromJobId: job.value?.id,
        useLlm: payload.useLlm,
      },
      (event) => {
        if (event.type === 'status') {
          rationale.value = event.message
        } else if (event.type === 'enriched') {
          rationale.value = event.note
            ? `上下文已增强：${event.note}`
            : '上下文已就绪，开始生成点…'
        } else if (event.type === 'error') {
          error.value = event.message
        }
      },
    )
    job.value = res.job
    cloud.value = res.cloud
    rationale.value = res.rationale
    suggestions.value = res.suggestions

    if (res.job.engine === 'cesium') viewMode.value = 'cesium'
    else if (res.job.engine === 'three') viewMode.value = 'three'
    else viewMode.value = 'split'
  } catch (e) {
    error.value = e instanceof Error ? e.message : '生成失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="app">
    <AgentPanel @generate="onGenerate" />

    <main class="main">
      <header class="topbar">
        <div class="meta">
          <span class="pill">{{ job?.name || '等待 Agent 生成' }}</span>
          <span v-if="job" class="muted">{{ job.layout }} · {{ pointCount }} points · {{ job.engine }}</span>
        </div>
        <div class="modes">
          <button :class="{ on: viewMode === 'cesium' }" @click="viewMode = 'cesium'">Cesium</button>
          <button :class="{ on: viewMode === 'split' }" @click="viewMode = 'split'">Split</button>
          <button :class="{ on: viewMode === 'three' }" @click="viewMode = 'three'">Three</button>
        </div>
      </header>

      <div class="stage" :class="viewMode">
        <CesiumViewport
          v-show="showCesium"
          :job="job"
          :cloud="cloud"
          :active="showCesium"
          class="pane"
        />
        <ThreeViewport
          v-show="showThree"
          :job="job"
          :cloud="cloud"
          :active="showThree"
          class="pane"
        />
      </div>

      <footer class="footer">
        <div v-if="busy" class="status">{{ rationale || 'Agent 正在根据上下文生成批量点…' }}</div>
        <div v-else-if="error" class="status err">{{ error }}</div>
        <div v-else-if="rationale" class="status">{{ rationale }}</div>
        <div v-else class="status muted">输入上下文后点击生成，或选用左侧预设。</div>
        <ul v-if="suggestions.length" class="tips">
          <li v-for="(s, i) in suggestions" :key="i">{{ s }}</li>
        </ul>
      </footer>
    </main>
  </div>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-columns: 340px 1fr;
  width: 100%;
  height: 100%;
  background:
    radial-gradient(1000px 500px at 70% -10%, rgba(45, 212, 191, 0.08), transparent 50%),
    var(--bg0);
}
.main {
  display: grid;
  grid-template-rows: auto 1fr auto;
  min-width: 0;
  min-height: 0;
}
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  background: rgba(12, 20, 34, 0.75);
  backdrop-filter: blur(10px);
}
.meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.pill {
  display: inline-flex;
  align-items: center;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(45, 212, 191, 0.35);
  background: rgba(45, 212, 191, 0.08);
  color: #99f6e4;
  font-size: 12px;
  font-family: 'JetBrains Mono', monospace;
}
.muted {
  color: var(--muted);
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.modes {
  display: inline-flex;
  gap: 6px;
  padding: 4px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: rgba(8, 14, 26, 0.65);
}
.modes button {
  border: 0;
  background: transparent;
  color: var(--muted);
  border-radius: 8px;
  padding: 7px 12px;
  font-size: 12px;
  font-weight: 600;
}
.modes button.on {
  color: #042f2e;
  background: linear-gradient(90deg, #2dd4bf, #67e8f9);
}
.stage {
  min-height: 0;
  display: grid;
}
.stage.split {
  grid-template-columns: 1fr 1fr;
}
.stage.cesium,
.stage.three {
  grid-template-columns: 1fr;
}
.pane {
  min-width: 0;
  min-height: 0;
  border-right: 1px solid var(--line);
}
.pane:last-child {
  border-right: 0;
}
.footer {
  padding: 12px 16px 14px;
  border-top: 1px solid var(--line);
  background: rgba(12, 20, 34, 0.88);
}
.status {
  font-size: 13px;
  line-height: 1.5;
}
.status.err {
  color: var(--danger);
}
.tips {
  margin: 8px 0 0;
  padding-left: 18px;
  color: var(--muted);
  font-size: 12px;
}
@media (max-width: 980px) {
  .app {
    grid-template-columns: 1fr;
    grid-template-rows: 42vh 1fr;
  }
  .stage.split {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr 1fr;
  }
}
</style>
