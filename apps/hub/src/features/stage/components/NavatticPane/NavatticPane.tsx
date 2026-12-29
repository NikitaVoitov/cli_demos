import { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, MousePointer2, Pause, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, DemoEntry, TourStep } from '@/types/content.types'
import { formatClock } from '@/utils/formatters/time'
import { useFullscreen } from '../../hooks/useFullscreen'
import { useNavatticFlow } from '../../hooks/useNavatticFlow'
import { useTourCaption } from '../../hooks/useTourCaption'
import { HeaderButton, PaneFrame } from '../TerminalPane/TerminalPane'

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
 * Full screen hides the guide, so it adds a bar with play, pause, and the captions.
 */
export function NavatticPane({ entry, tour }: { entry: DemoEntry; tour: AvatarTour }) {
  const { width, height } = tour.viewport
  const rootRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [scale, setScale] = useState(0)
  const { fullscreen, toggle, supported } = useFullscreen(rootRef)
  const caption = useTourCaption(entry)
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
    const area = areaRef.current
    if (!area) return
    // In the page the screen sets the pane's height; in full screen it has to fit the height it gets.
    const measure = () => setScale(Math.min(area.clientWidth / width, fullscreen ? area.clientHeight / height : Infinity))
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    measure()
    return () => observer.disconnect()
  }, [width, height, fullscreen])

  const next = tour.steps[guided + 1]
  const aim = !exploring && next?.click && next.from - time <= LEAD_S ? next.click : undefined
  // Between clicks the pointer rests where it last clicked; before the first one it waits in the middle.
  const last = tour.steps[guided].click
  const point = aim ?? last
  const pointer = point ? { x: point.x + point.w * 0.8, y: point.y + point.h * 0.65 } : { x: 0.5, y: 0.62 }
  const percent = (value: number) => `${value * 100}%`
  const playing = status === 'playing'

  return (
    <div ref={rootRef} className={cn('flex min-w-0 flex-col', fullscreen && 'h-full bg-background p-2')}>
      <PaneFrame
        title={tour.title}
        aside={<span className="truncate">{shown.label}</span>}
        focused
        className="flex-1"
        actions={
          <>
            {live && (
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
            )}
            {supported && (
              <HeaderButton label={fullscreen ? 'Exit Splunk Web fullscreen' : 'Splunk Web fullscreen'} onClick={toggle}>
                {fullscreen ? <Minimize2 aria-hidden className="size-3.5" /> : <Maximize2 aria-hidden className="size-3.5" />}
              </HeaderButton>
            )}
          </>
        }
      >
        <div ref={areaRef} className={cn(fullscreen && 'grid min-h-0 flex-1 place-items-center overflow-hidden')}>
          <div
            className="relative overflow-hidden"
            style={fullscreen ? { width: width * scale, height: height * scale } : { aspectRatio: `${width} / ${height}` }}
          >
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
        </div>
        {fullscreen && (
          <div className="flex h-16 shrink-0 items-center gap-3 bg-terminal-chrome px-3">
            <button
              type="button"
              disabled={!controller}
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => (playing ? controller?.pause() : controller?.play())}
              className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              {playing ? <Pause aria-hidden className="size-4" fill="currentColor" /> : <Play aria-hidden className="ml-0.5 size-4" fill="currentColor" />}
            </button>
            <span className="w-12 shrink-0 font-mono text-[12px] tabular-nums">{formatClock(time)}</span>
            <p aria-hidden={!exploring} className="min-w-0 flex-1 text-center text-[18px] leading-6 font-medium text-gate">
              {caption}
            </p>
            <span aria-hidden className="w-24 shrink-0" />
          </div>
        )}
      </PaneFrame>
    </div>
  )
}
