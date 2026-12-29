import { useEffect, useRef, useState } from 'react'
import { MousePointer2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, TourStep } from '@/types/content.types'
import { useNavatticFlow } from '../../hooks/useNavatticFlow'
import { PaneFrame } from '../TerminalPane/TerminalPane'

/** How long before a click the guide's pointer sets off for it. */
const LEAD_S = 1.3

function stepAt(steps: TourStep[], time: number) {
  let index = 0
  steps.forEach((step, i) => {
    if (step.from <= time + 0.03) index = i
  })
  return index
}

/**
 * Splunk Web, as a Navattic flow drawn at its captured size and scaled to the pane, because below 800 px Navattic
 * switches to a cropped mobile layout. While the guide drives, a cover holds the pointer and the hub draws the cursor.
 */
export function NavatticPane({ tour }: { tour: AvatarTour }) {
  const { width, height } = tour.viewport
  const boxRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [scale, setScale] = useState(0)
  const time = usePlaybackStore((state) => state.time)
  const status = usePlaybackStore((state) => state.status)
  const exploring = usePlaybackStore((state) => state.exploring)
  const controller = usePlaybackStore((state) => state.controller)
  const setExploring = usePlaybackStore((state) => state.setExploring)

  const guided = stepAt(tour.steps, time)
  const { phase, screen } = useNavatticFlow(frameRef, tour, exploring ? null : guided)
  const live = phase === 'ready'
  const shown = tour.steps[exploring ? screen : guided] ?? tour.steps[guided]

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(() => setScale(box.clientWidth / width))
    observer.observe(box)
    return () => observer.disconnect()
  }, [width])

  const next = tour.steps[guided + 1]
  const aim = !exploring && next?.click && next.from - time <= LEAD_S ? next.click : undefined
  // Between clicks the pointer rests where it last clicked; before the first one it waits in the middle.
  const last = tour.steps[guided].click
  const point = aim ?? last
  const pointer = point ? { x: point.x + point.w * 0.8, y: point.y + point.h * 0.65 } : { x: 0.5, y: 0.62 }
  const percent = (value: number) => `${value * 100}%`

  return (
    <PaneFrame
      title={tour.title}
      aside={<span className="truncate">{shown.label}</span>}
      focused
      actions={
        live && (
          <button
            type="button"
            onClick={() => {
              if (exploring) controller?.play()
              else {
                controller?.pause()
                setExploring(true)
              }
            }}
            className={cn(
              'flex h-5 items-center gap-1 rounded-sm px-1.5 font-semibold',
              exploring ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'text-foreground hover:bg-foreground/10',
            )}
          >
            {exploring ? <Play aria-hidden className="size-3" fill="currentColor" /> : <MousePointer2 aria-hidden className="size-3" />}
            {exploring ? 'Resume tour' : 'Take control'}
          </button>
        )
      }
    >
      <div ref={boxRef} className="relative overflow-hidden" style={{ aspectRatio: `${width} / ${height}` }}>
        <iframe
          ref={frameRef}
          src={tour.flowUrl}
          title={`${tour.title}, an interactive copy`}
          allow="fullscreen"
          inert={!exploring}
          className="absolute top-0 left-0 max-w-none origin-top-left border-0"
          style={{ width, height, transform: `scale(${scale})` }}
        />
        {!live && <img src={shown.stillUrl} alt={`${tour.title}: ${shown.label}`} className="absolute inset-0 size-full" />}
        {!exploring && (
          <div aria-hidden className="absolute inset-0">
            {aim && (
              <span
                className="absolute rounded-md border-2 border-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--action-primary),transparent_76%)]"
                style={{
                  left: `calc(${percent(aim.x)} - 7px)`,
                  top: `calc(${percent(aim.y)} - 3px)`,
                  width: `calc(${percent(aim.w)} + 14px)`,
                  height: `calc(${percent(aim.h)} + 6px)`,
                }}
              />
            )}
            {status !== 'idle' && status !== 'loading' && (
              <span
                className="absolute transition-[left,top] duration-700 ease-in-out motion-reduce:transition-none"
                style={{ left: percent(pointer.x), top: percent(pointer.y) }}
              >
                {/* The ring replays each time the guide lands on a new screen. */}
                {last && time - tour.steps[guided].from < 0.6 && (
                  <span
                    key={tour.steps[guided].id}
                    className="absolute -top-5 -left-5 size-10 animate-ping rounded-full border-2 border-primary [animation-iteration-count:1] motion-reduce:hidden"
                  />
                )}
                <svg width="25" height="29" viewBox="0 0 22 26" className="relative drop-shadow-md">
                  <path d="M2 2l5 20 4-7.5 8-2z" fill="black" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
                </svg>
              </span>
            )}
          </div>
        )}
      </div>
    </PaneFrame>
  )
}
