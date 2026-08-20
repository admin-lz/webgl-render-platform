/// <reference lib="webworker" />
import type { PointWorkerRequest, PointWorkerResponse } from '../types/preparedPoints'

const POINT_BINARY_STRIDE = 20

const WGS84_A = 6378137.0
const WGS84_F = 1 / 298.257223563
const WGS84_E2 = WGS84_F * (2 - WGS84_F)

function toEcef(
  lonDeg: number,
  latDeg: number,
  height: number,
  out: Float64Array,
  i: number,
) {
  const lon = (lonDeg * Math.PI) / 180
  const lat = (latDeg * Math.PI) / 180
  const sinLat = Math.sin(lat)
  const cosLat = Math.cos(lat)
  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat)
  out[i] = (N + height) * cosLat * Math.cos(lon)
  out[i + 1] = (N + height) * cosLat * Math.sin(lon)
  out[i + 2] = (N * (1 - WGS84_E2) + height) * sinLat
}

function geoToLocal(
  geo: Float32Array,
  count: number,
  out: Float32Array,
) {
  let lon0 = 0
  let lat0 = 0
  for (let i = 0; i < count; i++) {
    lon0 += geo[i * 3]
    lat0 += geo[i * 3 + 1]
  }
  lon0 /= Math.max(count, 1)
  lat0 /= Math.max(count, 1)
  const metersPerDegLon = 111_320 * Math.cos((lat0 * Math.PI) / 180)
  const metersPerDegLat = 110_540

  for (let i = 0; i < count; i++) {
    const lon = geo[i * 3]
    const lat = geo[i * 3 + 1]
    const h = geo[i * 3 + 2]
    // Three Y-up: x east, y height, z north
    out[i * 3] = (lon - lon0) * metersPerDegLon
    out[i * 3 + 1] = h
    out[i * 3 + 2] = (lat - lat0) * metersPerDegLat
  }
}

function decode(buffers: ArrayBuffer[], coordinateSystem: 'geo' | 'local') {
  let totalBytes = 0
  for (const b of buffers) totalBytes += b.byteLength
  const count = Math.floor(totalBytes / POINT_BINARY_STRIDE)
  const geoPositions = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const colors = new Uint8Array(count * 3)
  const ecefPositions = new Float64Array(count * 3)
  const localPositions = new Float32Array(count * 3)

  let write = 0
  for (const buf of buffers) {
    const view = new DataView(buf)
    const n = Math.floor(buf.byteLength / POINT_BINARY_STRIDE)
    for (let i = 0; i < n; i++) {
      const o = i * POINT_BINARY_STRIDE
      const x = view.getFloat32(o, true)
      const y = view.getFloat32(o + 4, true)
      const z = view.getFloat32(o + 8, true)
      const size = view.getFloat32(o + 12, true)
      const r = view.getUint8(o + 16)
      const g = view.getUint8(o + 17)
      const b = view.getUint8(o + 18)

      geoPositions[write * 3] = x
      geoPositions[write * 3 + 1] = y
      geoPositions[write * 3 + 2] = z
      sizes[write] = size
      colors[write * 3] = r
      colors[write * 3 + 1] = g
      colors[write * 3 + 2] = b
      if (coordinateSystem === 'geo') {
        toEcef(x, y, z, ecefPositions, write * 3)
      } else {
        // Local meters already: remap z-up style (x,y,z) → Three Y-up (x,z,y)
        localPositions[write * 3] = x
        localPositions[write * 3 + 1] = z
        localPositions[write * 3 + 2] = y
      }
      write += 1
    }
  }

  if (coordinateSystem === 'geo') {
    geoToLocal(geoPositions, count, localPositions)
  }

  return {
    count,
    geoPositions,
    sizes,
    colors,
    ecefPositions,
    localPositions,
  }
}

self.onmessage = (ev: MessageEvent<PointWorkerRequest>) => {
  const msg = ev.data
  if (!msg || msg.type !== 'decode') return
  try {
    const cloud = decode(msg.buffers, msg.coordinateSystem)
    const res: PointWorkerResponse = {
      type: 'decoded',
      requestId: msg.requestId,
      cloud,
    }
    const transfer: Transferable[] = [
      cloud.geoPositions.buffer,
      cloud.sizes.buffer,
      cloud.colors.buffer,
      cloud.ecefPositions.buffer,
      cloud.localPositions.buffer,
    ]
    ;(self as DedicatedWorkerGlobalScope).postMessage(res, transfer)
  } catch (err) {
    const res: PointWorkerResponse = {
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : 'decode failed',
    }
    ;(self as DedicatedWorkerGlobalScope).postMessage(res)
  }
}
