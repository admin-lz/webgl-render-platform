/**
 * Packed point layout (20 bytes / point, little-endian):
 * f32 x, f32 y, f32 z, f32 size, u8 r, u8 g, u8 b, u8 pad
 */
export const POINT_BINARY_STRIDE = 20

export type BinaryEncodablePoint = {
  x: number
  y: number
  z: number
  size?: number
  color?: string
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = Number.parseInt(full || '888888', 16)
  if (Number.isNaN(n)) return [136, 136, 136]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function encodePointsBinary(points: BinaryEncodablePoint[]): ArrayBuffer {
  const buf = new ArrayBuffer(points.length * POINT_BINARY_STRIDE)
  const view = new DataView(buf)
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const o = i * POINT_BINARY_STRIDE
    view.setFloat32(o, p.x, true)
    view.setFloat32(o + 4, p.y, true)
    view.setFloat32(o + 8, p.z, true)
    view.setFloat32(o + 12, p.size ?? 6, true)
    const [r, g, b] = hexToRgb(p.color || '#888888')
    view.setUint8(o + 16, r)
    view.setUint8(o + 17, g)
    view.setUint8(o + 18, b)
    view.setUint8(o + 19, 0)
  }
  return buf
}

export function splitBinaryChunks(
  buffer: ArrayBuffer,
  pointsPerChunk = 50_000,
): ArrayBuffer[] {
  const stride = POINT_BINARY_STRIDE
  const total = Math.floor(buffer.byteLength / stride)
  if (total === 0) return []
  const chunks: ArrayBuffer[] = []
  for (let start = 0; start < total; start += pointsPerChunk) {
    const count = Math.min(pointsPerChunk, total - start)
    chunks.push(buffer.slice(start * stride, (start + count) * stride))
  }
  return chunks
}
