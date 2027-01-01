// Adapted from Kettu v0.2.4 · Copyright (C) 2026 Amigoer · SPDX-License-Identifier: AGPL-3.0-only
// features/session/{thread-width-grips,composer/resize-grip}.tsx
// Bind the upstream grips to CoBench's keyed DOM and plugin storage inside the custom view.
import { byId, h } from './vdom.js'
import { t } from './i18n.js'
import {
  MIN_WIDTH, MAX_HEIGHT_SHARE, THREAD_COLUMN_PREVIEW_SELECTOR, applyThreadWidth,
  clampGripOffset, dragThreadWidth, stepThreadWidth, previewThreadWidth, clearThreadWidthPreview,
  draggedHeight, fixedHeight, previewComposerHeight
} from './kettu-sizing.js'

function measureWidth(column) {
  const padding = 2 * parseFloat(getComputedStyle(column).paddingLeft)
  return { width: column.clientWidth - padding, most: column.parentElement.clientWidth - padding }
}

export function autoSizeInput(input) {
  if (input.composing || input.style.getPropertyValue('--box-height')) return
  input.style.removeProperty('--auto-height')
  input.style.setProperty('--auto-height', input.scrollHeight + 'px')
}

function measureHeight(field) {
  const least = Math.round(parseFloat(getComputedStyle(field).minHeight))
  const most = Math.max(least, Math.floor(window.innerHeight * MAX_HEIGHT_SHARE))
  return { height: field.offsetHeight, least, most }
}

function syncGripY(event, bounds) {
  const offset = clampGripOffset(event.clientY, bounds.top, bounds.height)
  event.currentTarget.style.setProperty('--ks-grip-offset', offset + 'px')
}

export function sessionSizing(app) {
  let width = null, height = null, drag, track, log, field, hoverBounds
  const columns = () => app.querySelectorAll(THREAD_COLUMN_PREVIEW_SELECTOR)

  function restore(layout) {
    width = layout.width
    height = layout.height
    applyThreadWidth(app, width)
    if (field) showHeight(app.querySelector('.kettu-prompt-grip'), height)
  }

  function save() {
    // Only send committed sizes. A failing bridge must not interrupt typing or dragging.
    try { kettu.postMessage({type:'resize', width, height}) } catch {}
  }

  function syncWidth() {
    if (!track || drag?.side) return
    const {width, most} = measureWidth(track)
    for (const grip of track.children) {
      grip.hidden = most <= MIN_WIDTH
      grip.setAttribute('aria-valuenow', width)
      grip.setAttribute('aria-valuemax', most)
    }
  }

  // Applying the scrollbar gutter also resizes the observed width track.
  // Commit it outside observer delivery, including when a room changes.
  let resizeFrame
  const observer = new ResizeObserver(() => {
    if (resizeFrame) return
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null
      if (!track?.isConnected) return
      const gutter = log ? log.offsetWidth - log.clientWidth : 0
      track.closest('.ks-session').style.setProperty('--kb-gutter', gutter + 'px')
      syncWidth()
    })
  })

  function observe() {
    const next = byId('widthTrack')
    const viewport = byId('log')
    if (track !== next || log !== viewport) {
      observer.disconnect()
      track = next
      log = viewport
      if (track) {
        observer.observe(track)
        observer.observe(track.parentElement)
        if (log) observer.observe(log)
      }
    }
    const input = byId('input')
    if (field !== input) {
      field = input
      if (field) previewComposerHeight([field], height)
    }
    if (drag && !drag.grip.isConnected) finish()
  }

  function setWidth(next) {
    if (width === next) return
    width = next
    applyThreadWidth(app, width)
    save()
  }

  function showHeight(grip, next) {
    if (!field) return
    previewComposerHeight([field], next)
    if (next === null) {
      grip.removeAttribute('aria-valuenow')
      autoSizeInput(field)
    } else grip.setAttribute('aria-valuenow', next)
  }

  function setHeight(grip, next) {
    showHeight(grip, next)
    if (height === next) return
    height = next
    save()
  }

  // The keyed nodes survive transcript and draft updates. Capture on the grip, not the window.
  function down(event) {
    if (event.button !== 0 || drag) return
    const grip = event.currentTarget
    const side = grip.dataset.side
    const bounds = grip.getBoundingClientRect()
    if (side) syncGripY(event, bounds)
    grip.setPointerCapture(event.pointerId)
    drag = {
      grip, side, bounds, id:event.pointerId, x:event.clientX, y:event.clientY,
      start:side ? measureWidth(track) : measureHeight(field), latest:undefined
    }
    grip.dataset.dragging = ''
  }

  function move(event) {
    const grip = event.currentTarget
    if (grip.dataset.side) syncGripY(event, drag?.bounds ?? (hoverBounds ??= grip.getBoundingClientRect()))
    if (drag?.grip !== grip || event.pointerId !== drag.id) return
    event.stopPropagation()
    const {start, side, latest} = drag
    if (side) {
      const next = dragThreadWidth(start.width, start.most, side, event.clientX - drag.x)
      if (next === latest) return
      drag.latest = next
      previewThreadWidth(columns(), next)
      grip.setAttribute('aria-valuenow', next)
    } else {
      const up = drag.y - event.clientY
      const next = latest === undefined ? draggedHeight(start, up) : fixedHeight(start.height + up, start)
      if (next === latest) return
      drag.latest = next
      showHeight(grip, next)
    }
  }

  function finish(event = null) {
    if (!drag || (event && drag.id !== event.pointerId)) return
    const {grip, side, latest} = drag
    drag = null
    hoverBounds = null
    delete grip.dataset.dragging
    if (latest === undefined) return
    if (side) {
      setWidth(latest)
      clearThreadWidthPreview(columns())
      syncWidth()
    } else if (height !== latest) {
      height = latest
      save()
    }
  }

  const common = {
    role:'separator', tabindex:0,
    onmousedown:e => { if (e.button === 0) e.preventDefault() },
    onpointerdown:down, onpointermove:move, onpointerup:finish,
    onpointercancel:finish, onlostpointercapture:finish
  }

  function widthGrips() {
    const edge = side => h('div',{
      ...common, class:'ks-width-grip', 'data-side':side, title:t('resizeWidthHint'),
      'aria-orientation':'vertical', 'aria-label':t('resizeWidth'), 'aria-valuemin':MIN_WIDTH,
      onpointerenter:e => {
        hoverBounds = e.currentTarget.getBoundingClientRect()
        syncGripY(e, hoverBounds)
      },
      onfocus:e => {
        if (e.currentTarget.matches(':focus-visible')) e.currentTarget.style.removeProperty('--ks-grip-offset')
      },
      ondblclick:() => setWidth(null),
      onkeydown:e => {
        const size = measureWidth(track)
        const next = stepThreadWidth(size.width, size.most, side, e.key, e.shiftKey)
        if (next === undefined) return
        e.preventDefault()
        setWidth(next)
      }
    })
    return h('div',{class:'ks-width-grips',key:'grips'},
      h('div',{class:'ks-thread__column',id:'widthTrack'},edge('left'),edge('right')))
  }

  function heightGrip() {
    return h('div',{
      ...common, key:'height', class:'kettu-prompt-grip', 'data-composer-own':'',
      'aria-orientation':'horizontal', 'aria-label':t('resizeHeight'), 'aria-valuenow':height,
      ondblclick:e => setHeight(e.currentTarget, null),
      onkeydown:e => {
        if (!['Home','ArrowUp','ArrowDown'].includes(e.key)) return
        e.preventDefault()
        const from = measureHeight(field)
        const step = (e.shiftKey ? 4 : 1) * 24
        const next = e.key === 'Home' ? null :
          fixedHeight(from.height + (e.key === 'ArrowUp' ? step : -step), from)
        setHeight(e.currentTarget, next)
      }
    })
  }

  return {restore, observe, widthGrips, heightGrip}
}
