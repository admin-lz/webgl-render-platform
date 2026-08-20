/** Decoded GPU-friendly point buffers (built in a Web Worker). */
export type PreparedPointCloud = {
  count: number
  /** lon, lat, height — Float32, length count*3 */
  geoPositions: Float32Array
  sizes: Float32Array
  /** RGB — Uint8, length count*3 */
  colors: Uint8Array
  /** ECEF xyz — Float64, length count*3 (Cesium) */
  ecefPositions: Float64Array
  /** Local Y-up meters — Float32, length count*3 (Three) */
  localPositions: Float32Array
}

export type PointWorkerRequest = {
  type: 'decode'
  requestId: number
  buffers: ArrayBuffer[]
  /** Source coordinate system of packed x/y/z */
  coordinateSystem: 'geo' | 'local'
}

export type PointWorkerResponse =
  | {
      type: 'decoded'
      requestId: number
      cloud: PreparedPointCloud
    }
  | {
      type: 'error'
      requestId: number
      message: string
    }
