// One live connection per open page. Browsers allow only six per site, so a page that is hidden or left lets go of its own.
export function live (url, { message, open, lost }) {
  let source = null
  const start = () => { if (source || document.hidden) return; source = new EventSource(url); source.onmessage = message; source.onopen = open; source.onerror = () => lost?.() }
  const stop = () => { if (source) lost?.(); source?.close(); source = null }
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start()); addEventListener('pagehide', stop); addEventListener('pageshow', start); start()
}
