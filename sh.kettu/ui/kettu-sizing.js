// Kettu v0.2.4 · Copyright (C) 2026 Amigoer · SPDX-License-Identifier: AGPL-3.0-only
// https://github.com/KettuAI/Kettu/tree/v0.2.4/src/renderer/src
// Upstream sizing and live preview functions, with TypeScript annotations removed.

// stores/thread-width.ts
/** The least the column is dragged to, in px. */
export const MIN_WIDTH = 480

/** A single keyboard Arrow step in px; Shift moves four times as far. */
export const WIDTH_KEY_STEP = 48

/** Clamps a desired column width to the room available, shrinking cleanly on narrow viewports. */
export function clampThreadWidth(wanted, available) {
  if (!Number.isFinite(available) || available <= 0) return 0
  return Math.round(Math.min(available, Math.max(Math.min(MIN_WIDTH, available), wanted)))
}

/** Resolves a drag gesture from one centered edge into the clamped column width. */
export function dragThreadWidth(
  startWidth,
  available,
  side,
  deltaX,
) {
  const sign = side === 'right' ? 1 : -1
  return clampThreadWidth(startWidth + 2 * sign * deltaX, available)
}

/**
 * Resolves a handle key press: null resets to the selected Appearance preset, a number sets a new
 * clamped width, and undefined ignores the key.
 */
export function stepThreadWidth(
  currentWidth,
  available,
  side,
  key,
  shiftKey = false,
) {
  if (key === 'Home') return null
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return undefined
  const step = (shiftKey ? 4 : 1) * WIDTH_KEY_STEP
  const outward = key === (side === 'right' ? 'ArrowRight' : 'ArrowLeft')
  return clampThreadWidth(currentWidth + (outward ? step : -step), available)
}

/** Applies or clears the CSS custom property override for the dragged column width. */
export function applyThreadWidth(root, width) {
  const style = root?.style
  if (!style) return
  if (width === null) {
    if (typeof style.removeProperty === 'function') style.removeProperty('--thread-column-set')
  } else if (typeof style.setProperty === 'function') {
    style.setProperty('--thread-column-set', `${width}px`)
  }
}

/** Selector for column wrappers that read `--thread-column-drag` during live width drags. */
export const THREAD_COLUMN_PREVIEW_SELECTOR = '.ks-thread__column, [data-thread-column]'

/**
 * Applies a live dragged column width via the non-inheriting `--thread-column-drag` property on
 * column wrappers so descendant thread and composer nodes avoid style invalidation.
 */
export function previewThreadWidth(targets, width) {
  const value = `${Math.round(width)}px`
  for (const el of targets) {
    if (el.dataset.threadWidthDragging !== '') el.dataset.threadWidthDragging = ''
    el.style.setProperty('--thread-column-drag', value)
  }
}

/** Removes inline drag overrides from column wrappers once `:root` holds the final width. */
export function clearThreadWidthPreview(targets) {
  for (const el of targets) {
    delete el.dataset.threadWidthDragging
    el.style.removeProperty('--thread-column-drag')
  }
}

// features/session/thread-width-grips.tsx
const GRIP_HALF_HEIGHT = 20
const GRIP_EDGE_INSET = 16

/**
 * Clamps a pointer's vertical offset relative to the grip track center so the 40 px grip pill
 * tracks the cursor without clipping past the visible column top or bottom edges.
 */
export function clampGripOffset(clientY, top, height) {
  if (
    !Number.isFinite(clientY) ||
    !Number.isFinite(top) ||
    !Number.isFinite(height) ||
    height <= 0
  ) {
    return 0
  }
  const halfTrack = Math.max(0, height / 2 - GRIP_HALF_HEIGHT - GRIP_EDGE_INSET)
  const raw = clientY - (top + height / 2)
  return Math.round(Math.min(halfTrack, Math.max(-halfTrack, raw)))
}

// features/session/composer/box-height.ts
// A press on the handle moves the pointer a pixel or two; a drag starts past this.
const DRAG_SLOP = 3

/**
 * The fixed height for a wanted one, or null for automatic. A box fixed at its resting height
 * would look automatic but never grow with the text, so that height is automatic.
 */
export function fixedHeight(wanted, { least, most }) {
  return wanted <= least ? null : Math.round(Math.min(most, wanted))
}

/** The height after the pointer moved `up` pixels from where it pressed, or undefined for a press. */
export function draggedHeight(
  start,
  up,
) {
  return Math.abs(up) < DRAG_SLOP ? undefined : fixedHeight(start.height + up, start)
}

// stores/composer-height.ts
/** The most a dragged box takes of the window's height. */
export const MAX_HEIGHT_SHARE = 0.5

/** CSS value for `--box-height`, capped for a window shorter than when it was dragged. */
export function composerBoxHeightValue(height) {
  return `min(${height}px, ${MAX_HEIGHT_SHARE * 100}svh)`
}

/** Applies or clears height variables directly on cached composer host elements during a drag. */
export function previewComposerHeight(hosts, height) {
  const value = height === null ? null : composerBoxHeightValue(height)
  for (const el of hosts) {
    if (value === null) {
      el.style.removeProperty('--box-height')
      el.style.removeProperty('--box-content-min-height')
    } else {
      el.style.setProperty('--box-height', value)
      el.style.setProperty('--box-content-min-height', '100%')
    }
  }
}
