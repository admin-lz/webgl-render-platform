import type * as CesiumType from 'cesium'

declare global {
  interface Window {
    CESIUM_BASE_URL?: string
    Cesium: typeof CesiumType
  }
}

/** Cesium loaded from official CDN (`window.Cesium`). */
export function getCesium(): typeof CesiumType {
  const C = window.Cesium
  if (!C) {
    throw new Error(
      'Cesium CDN failed to load. Check network access to cesium.com or the script tags in index.html.',
    )
  }
  return C
}
