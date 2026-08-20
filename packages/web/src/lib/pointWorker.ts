import type { PreparedPointCloud, PointWorkerResponse } from '@/types/preparedPoints'
import PointDecodeWorker from '@/workers/pointDecode.worker.ts?worker'

let worker: Worker | null = null
let seq = 1
const pending = new Map<
  number,
  {
    resolve: (cloud: PreparedPointCloud) => void
    reject: (err: Error) => void
  }
>()

function getWorker() {
  if (!worker) {
    worker = new PointDecodeWorker()
    worker.onmessage = (ev: MessageEvent<PointWorkerResponse>) => {
      const msg = ev.data
      const slot = pending.get(msg.requestId)
      if (!slot) return
      pending.delete(msg.requestId)
      if (msg.type === 'decoded') slot.resolve(msg.cloud)
      else slot.reject(new Error(msg.message))
    }
    worker.onerror = (err) => {
      for (const [, slot] of pending) {
        slot.reject(new Error(err.message || 'point worker error'))
      }
      pending.clear()
    }
  }
  return worker
}

/** Decode packed binary point chunks off the main thread. */
export function decodePointsInWorker(
  buffers: ArrayBuffer[],
  coordinateSystem: 'geo' | 'local' = 'geo',
): Promise<PreparedPointCloud> {
  const requestId = seq++
  const w = getWorker()
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    w.postMessage(
      { type: 'decode', requestId, buffers, coordinateSystem },
      buffers,
    )
  })
}
