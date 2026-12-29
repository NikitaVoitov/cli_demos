import { useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, MousePointer2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, ClickTarget } from '@/types/content.types'
import { LEAD_S, pointerAt, stepAt, zoomTo } from '../../utils/tour'
import { PaneFrame } from '../TerminalPane/TerminalPane'
import { CalloutCard } from '../TourCallout/TourCallout'

/** After a click, the view stays on the control this long, so the visitor sees what it did. */
const SETTLE_S = 0.8
const percent = (value: number) => `${value * 100}%`
const pill = 'flex h-10 shrink-0 items-center gap-1 rounded-full text-[14px] font-semibold'

/** A control's box, a little larger than the control, inside the zoomed screen. */
function outline({ x, y, w, h }: ClickTarget): CSSProperties {
  const pad = 'calc(4px / var(--zoom))'
  return {
    left: `calc(${percent(x)} - ${pad})`,
    top: `calc(${percent(y)} - ${pad})`,
    width: `calc(${percent(w)} + 2 * ${pad})`,
    height: `calc(${percent(h)} + 2 * ${pad})`,
  }
}

/**
 * Splunk Web on a phone: the tour's stills instead of the live flow. Phone browsers enlarge small text inside the flow,
 * which moves its controls away from the outlines. The view zooms to the control that matters, and the callout's words
 * sit below the screen, in a space that is always there so the page doesn't jump.
 */
export function PhoneTourPane({ tour }: { tour: AvatarTour }) {
  const time = usePlaybackStore((state) => state.time)
  const status = usePlaybackStore((state) => state.status)
  const exploring = usePlaybackStore((state) => state.exploring)
  const controller = usePlaybackStore((state) => state.controller)
  const setExploring = usePlaybackStore((state) => state.setExploring)
  const [page, setPage] = useState(0)

  const guided = stepAt(tour.steps, time)
  const index = exploring ? page : guided
  const step = tour.steps[index]
  const next = tour.steps[index + 1]
  const started = status !== 'idle' && status !== 'loading'

  const target = exploring ? next?.click : undefined
  const aim = !exploring && next?.click && next.from - time <= LEAD_S ? next.click : undefined
  const pointed = !exploring && !aim && step.callout && time >= step.callout.from && time < step.callout.until ? step.callout.box : undefined
  const settling = !exploring && started && time - step.from < SETTLE_S ? step.click : undefined
  // The last screen has nothing left to click, so it shows what the visitor came for.
  const lined = target ?? pointed ?? (exploring && !next ? step.callout?.box : undefined)
  const view = zoomTo(lined ?? aim ?? settling)
  const pointer = pointerAt(aim ?? step.click)
  const copy = exploring ? step.action : (step.callout ?? step.action)

  return (
    <PaneFrame
      title={tour.title}
      aside={<span className="truncate">{step.label}</span>}
      focused
      actions={
        exploring && (
          <button
            type="button"
            onClick={() => controller?.play()}
            className="relative flex h-5 items-center gap-1 rounded-sm bg-primary px-1.5 font-semibold text-primary-foreground after:absolute after:-inset-2.5"
          >
            <Play aria-hidden className="size-3" fill="currentColor" />
            Resume tour
          </button>
        )
      }
    >
      <div className="relative overflow-hidden bg-card" style={{ aspectRatio: `${tour.viewport.width} / ${tour.viewport.height}` }}>
        <div
          className="absolute inset-0 origin-top-left transition-transform duration-600 ease-in-out motion-reduce:transition-none"
          style={{ '--zoom': view.zoom, transform: `translate(${percent(view.x)}, ${percent(view.y)}) scale(${view.zoom})` } as CSSProperties}
        >
          {/* The next screen waits underneath, already loaded, so a click shows it at once. */}
          {tour.steps.slice(index, index + 2).map((s) => (
            <img
              key={s.id}
              src={s.stillUrl}
              alt={s === step ? `${tour.title}: ${s.label}` : ''}
              className={cn('absolute inset-0 size-full', s === step ? 'z-1' : 'z-0')}
            />
          ))}
          <div className="absolute inset-0 z-2">
            {lined && (
              <div key={step.id} aria-hidden className="tour-callout-in">
                <span className="tour-highlight-glow" style={outline(lined)} />
                <span className="tour-highlight" style={outline(lined)} />
              </div>
            )}
            {aim && (
              <span
                aria-hidden
                className="absolute border-primary"
                style={{ ...outline(aim), borderWidth: 'calc(2px / var(--zoom))', borderRadius: 'calc(var(--radius-lg) / var(--zoom))' }}
              />
            )}
            {!exploring && started && (
              <svg
                aria-hidden
                viewBox="0 0 22 26"
                className="absolute origin-top-left drop-shadow-md transition-[left,top] duration-700 ease-in-out motion-reduce:transition-none"
                style={{ left: percent(pointer.x), top: percent(pointer.y), width: 'calc(22px / var(--zoom))' }}
              >
                <path d="M2 2l5 20 4-7.5 8-2z" fill="black" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            )}
            {target && (
              // At least a fingertip wide, however small the control is.
              <button
                type="button"
                aria-label={step.action.title}
                onClick={() => setPage(index + 1)}
                className="absolute -translate-1/2"
                style={{
                  left: percent(target.x + target.w / 2),
                  top: percent(target.y + target.h / 2),
                  width: `max(${percent(target.w)}, calc(56px / var(--zoom)))`,
                  height: `max(${percent(target.h)}, calc(56px / var(--zoom)))`,
                }}
              />
            )}
          </div>
        </div>
      </div>

      <CalloutCard copy={copy} tone={tour.callouts} className="min-h-[124px] rounded-none border-x-0 border-b-0">
        <div className="mt-2.5 flex items-center gap-2">
          <span className="flex-1 text-[13px] tabular-nums">
            {index + 1} of {tour.steps.length}
          </span>
          {exploring ? (
            <>
              {index > 0 && (
                <button type="button" onClick={() => setPage(index - 1)} className={cn(pill, 'tour-callout-title pr-3.5 pl-2')}>
                  <ChevronLeft aria-hidden className="size-4" />
                  Back
                </button>
              )}
              <button
                type="button"
                onClick={() => (next ? setPage(index + 1) : controller?.play())}
                className={cn(pill, 'bg-primary pr-3 pl-4 text-primary-foreground')}
              >
                {next ? 'Next' : 'Resume tour'}
                <ChevronRight aria-hidden className="size-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!controller}
              onClick={() => {
                controller?.pause()
                setPage(guided)
                setExploring(true)
              }}
              className={cn(pill, 'tour-callout-title border border-current/30 px-3.5 disabled:opacity-50')}
            >
              <MousePointer2 aria-hidden className="size-4" />
              Take control
            </button>
          )}
        </div>
      </CalloutCard>
    </PaneFrame>
  )
}
