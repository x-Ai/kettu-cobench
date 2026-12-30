/* Ported from Kettu v0.1.108 (KettuAI/Kettu)
 * Copyright (C) 2026 Amigoer
 * SPDX-License-Identifier: AGPL-3.0-only
 * Modified 2026-12-25 for the CoBench custom view.
 */
// Chase only, from turn-dot-patterns.ts, turn-dots.tsx and dot-loops.ts.
const ring = [0, 1, 2, 7, -1, 3, 6, 5, 4]
const period = 960

export function chase(elapsed) {
  return ring.map(place => {
    if (place < 0) return null
    const phase = ((elapsed / period + (1 - place / 8)) % 1 + 1) % 1
    const opacity = 1 + (0.22 - 1) * Math.min(1, phase / 0.4)
    return Math.round(opacity * 100) / 100
  })
}

export const turnDots = {
  tag: 'span',
  attrs: {key:'turn-dots','data-turn-dots':true, 'aria-hidden':'true'},
  children: ring.map(() => ({tag:'span', attrs:{}, children:[]}))
}

// One clock for every visible grid. Reconciliation never writes the cell opacities.
export function dotClock() {
  const visible = new Set()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let timer, elapsed = 0, last

  function paint(grid, values) {
    values.forEach((opacity, i) => {
      if (opacity == null) return
      const cell = grid.children[i]
      const value = String(Math.min(opacity, 0.999))
      if (cell.style.opacity !== value) cell.style.opacity = value
    })
  }
  function tick() {
    const now = performance.now()
    elapsed = (elapsed + now - last) % period
    last = now
    const values = chase(elapsed)
    for (const grid of visible) paint(grid, values)
  }
  function sync() {
    if (document.hidden || reduced.matches || !visible.size) {
      clearInterval(timer)
      timer = null
      if (reduced.matches) {
        elapsed = 0
        for (const grid of visible) paint(grid, chase(0))
      }
    } else if (!timer) {
      last = performance.now()
      timer = setInterval(tick, period / 8)
    }
  }
  document.addEventListener('visibilitychange', sync)
  reduced.addEventListener('change', sync)
  return (grid, show) => {
    if (show) {
      visible.add(grid)
      paint(grid, chase(elapsed))
    } else visible.delete(grid)
    sync()
  }
}
