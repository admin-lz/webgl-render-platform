<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import type { BatchRenderJob } from '@prp/shared'
import { bindThreeJob } from '@/composables/useThree'
import type { PreparedPointCloud } from '@/types/preparedPoints'

const props = defineProps<{
  job: BatchRenderJob | null
  cloud?: PreparedPointCloud | null
  active: boolean
}>()

const el = ref<HTMLElement | null>(null)
const jobRef = ref<BatchRenderJob | null>(props.job)
const cloudRef = shallowRef<PreparedPointCloud | null>(props.cloud ?? null)
const { init, applyJob, fps, tunnelEnabled, setTunnelEnabled } = bindThreeJob(
  el,
  jobRef,
  cloudRef,
)

watch(
  () => props.job,
  (j) => {
    jobRef.value = j
  },
)

watch(
  () => props.cloud,
  (c) => {
    cloudRef.value = c ?? null
  },
)

watch(
  () => props.active,
  async (a) => {
    if (a) {
      await nextTick()
      init()
      applyJob(props.job, props.cloud)
    }
  },
)

onMounted(() => {
  if (props.active) {
    init()
    applyJob(props.job, props.cloud)
  }
})
</script>

<template>
  <div class="viewport">
    <div ref="el" class="canvas-host" />
    <div class="badge">
      Three.js ·
      <button
        type="button"
        class="tog"
        :class="{ on: tunnelEnabled }"
        @click="setTunnelEnabled(!tunnelEnabled)"
      >
        Neon Tunnel
      </button>
      · <span class="fps">{{ fps }} FPS</span>
    </div>
  </div>
</template>

<style scoped>
.viewport {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0a1220;
}
.canvas-host {
  width: 100%;
  height: 100%;
}
.badge {
  position: absolute;
  left: 14px;
  bottom: 14px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(11, 18, 32, 0.72);
  border: 1px solid var(--line);
  color: var(--muted);
  font-size: 12px;
  letter-spacing: 0.02em;
  backdrop-filter: blur(8px);
}
.tog {
  border: 1px solid rgba(45, 212, 191, 0.35);
  background: transparent;
  color: var(--muted);
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.tog.on {
  color: #042f2e;
  background: linear-gradient(90deg, #2dd4bf, #67e8f9);
  border-color: transparent;
}
.fps {
  color: var(--accent);
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums;
}
</style>
