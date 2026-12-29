import type { ClickTarget, TourStep } from '@/types/content.types'

/** How long before a click the guide's pointer sets off for it. */
export const LEAD_S = 1.3

/** The screen the tour is on at `time`. */
export function stepAt(steps: TourStep[], time: number) {
  let index = 0
  steps.forEach((step, i) => {
    if (step.from <= time + 0.03) index = i
  })
  return index
}

/** Where the guide's pointer rests on a control; before the first click it waits in the middle. */
export function pointerAt(box: ClickTarget | undefined) {
  return box ? { x: box.x + box.w * 0.8, y: box.y + box.h * 0.65 } : { x: 0.5, y: 0.62 }
}

const MAX_ZOOM = 2.4

/** The zoom and offset, as fractions of the pane, that center a control without showing past the screen's edges. */
export function zoomTo(box: ClickTarget | undefined) {
  if (!box) return { zoom: 1, x: 0, y: 0 }
  const zoom = Math.max(1, Math.min(MAX_ZOOM, 0.85 / box.w, 0.85 / box.h))
  const offset = (center: number) => Math.min(0, Math.max(1 - zoom, 0.5 - center * zoom))
  return { zoom, x: offset(box.x + box.w / 2), y: offset(box.y + box.h / 2) }
}
