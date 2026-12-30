// Opening already loads the roster. Focus and visibility often arrive together.
export function watchRoster(page, window, send) {
  let timer
  let last = -Infinity
  function check() {
    const now = performance.now()
    if (page.hidden || now - last < 2000) return
    last = now
    try { send() } catch { /* A later poll can retry silently. */ }
  }
  function visibility() {
    clearInterval(timer)
    if (!page.hidden) {
      check()
      timer = setInterval(check, 10000)
    }
  }
  if (!page.hidden) timer = setInterval(check, 10000)
  page.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', check)
}
