<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import type { BatchRenderJob } from '@prp/shared'
import { bindCesiumJob } from '@/composables/useCesium'
import type { PreparedPointCloud } from '@/types/preparedPoints'

const props = defineProps<{
  job: BatchRenderJob | null
  cloud?: PreparedPointCloud | null
  active: boolean
}>()

const el = ref<HTMLElement | null>(null)
const jobRef = ref<BatchRenderJob | null>(props.job)
const cloudRef = shallowRef<PreparedPointCloud | null>(props.cloud ?? null)
const { init, applyJob, resize, initError, fps } = bindCesiumJob(el, jobRef, cloudRef)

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
    if (!a) return
    await nextTick()
    await init()
    resize()
    applyJob(props.job, props.cloud)
  },
)

onMounted(async () => {
  if (!props.active) return
  await nextTick()
  await init()
  resize()
  applyJob(props.job, props.cloud)
})
</script>

<template>
  <div class="viewport">
    <div ref="el" class="canvas-host" />
    <div v-if="initError" class="err">{{ initError }}</div>
    <div class="badge">Cesium.js · CDN · <span class="fps">{{ fps }} FPS</span></div>
  </div>
</template>

<style scoped>
.viewport {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0b1220;
}
.canvas-host {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.canvas-host :deep(.cesium-viewer),
.canvas-host :deep(.cesium-viewer-cesiumWidgetContainer),
.canvas-host :deep(.cesium-widget),
.canvas-host :deep(.cesium-widget canvas) {
  width: 100% !important;
  height: 100% !important;
}
.err {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  color: #fecaca;
  background: rgba(11, 18, 32, 0.92);
  font-size: 13px;
  text-align: center;
  z-index: 2;
}
.badge {
  position: absolute;
  left: 14px;
  bottom: 14px;
  z-index: 1;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(11, 18, 32, 0.72);
  border: 1px solid var(--line);
  color: var(--muted);
  font-size: 12px;
  letter-spacing: 0.02em;
  backdrop-filter: blur(8px);
  pointer-events: none;
}
.fps {
  color: var(--accent);
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums;
}
:deep(.cesium-viewer-bottom),
:deep(.cesium-viewer-toolbar),
:deep(.cesium-credit-logoContainer),
:deep(.cesium-credit-textContainer) {
  display: none !important;
}
</style>
