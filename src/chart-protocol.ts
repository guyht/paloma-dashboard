/**
 * Parse the tile URL MapLibre hands to the `paloma-raster` protocol handler.
 *
 * The source id travels in the URL authority: `paloma-raster://chart-3/12/1/2`.
 * MapLibre normalises custom-scheme tile URLs before the handler sees them and
 * some builds deliver `paloma-raster:/chart-3/12/1/2` instead, where
 * `new URL(url).hostname` is '' and the id is gone. That failure is silent: each
 * tile is rejected with an AbortError, the pane records every tile as failed and
 * the chart stays an empty void over a perfectly working WebGL context.
 * Reading the scheme and leading slashes off the raw string makes both forms
 * resolve identically.
 */
export type ChartRequest = { id: string; z: number; x: number; y: number }

export function chartRequest(url: string): ChartRequest | null {
  if (typeof url !== 'string') return null
  const rest = url.replace(/^paloma-raster:\/*/i, '')
  const [id, z, x, y] = rest.split('/')
  const numbers = [z, x, y].map(Number)
  if (!id || !numbers.every(Number.isInteger)) return null
  return { id, z: numbers[0], x: numbers[1], y: numbers[2] }
}
