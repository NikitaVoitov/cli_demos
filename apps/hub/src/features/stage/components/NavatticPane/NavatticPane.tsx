import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, MousePointer2, Pause, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, DemoEntry, TourStep } from '@/types/content.types'
import { formatClock } from '@/utils/formatters/time'
import { useFullscreen } from '../../hooks/useFullscreen'
import { useNavatticFlow } from '../../hooks/useNavatticFlow'
import { useTourCaption } from '../../hooks/useTourCaption'
import { HeaderButton, PaneFrame } from '../TerminalPane/TerminalPane'
import { CalloutCard, TourCallout } from '../TourCallout/TourCallout'

/** How long before a click the guide's pointer sets off for it. */
const LEAD_S = 1.3
/** Narrower than this, a card beside a control would cover the screen, so it goes below the pane. */
const ROOMY_PX = 640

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
 *
 * Callouts point out what the guide is talking about. When the visitor takes control they show what to click next.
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
  const { phase, screen, tracked, move, rewind } = useNavatticFlow(frameRef, tour, exploring ? null : guided)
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

  const pane = { width: width * scale, height: height * scale }
  const roomy = pane.width >= ROOMY_PX
  const callout = !aim && shown.callout && time >= shown.callout.from && time < shown.callout.until ? shown.callout : undefined

  // The hub can't see scrolling or clicks inside the flow. Where scrolling moves the next button, or step events don't
  // arrive, a cover stands in: a click on the button moves the flow, and a scroll hands the screen to the visitor.
  const [scrolled, setScrolled] = useState<number | null>(null)
  const coverRef = useRef<HTMLDivElement>(null)
  const guiding = exploring && live
  const target = guiding ? tour.steps[screen + 1]?.click : undefined
  const adrift = guiding && scrolled === screen
  const covered = target !== undefined && !adrift && (shown.scrolls || !tracked)

  useEffect(() => {
    const cover = coverRef.current
    if (!covered || !cover) return
    const release = (event: Event) => {
      event.preventDefault()
      setScrolled(screen)
    }
    cover.addEventListener('wheel', release, { passive: false })
    cover.addEventListener('touchmove', release, { passive: false })
    return () => {
      cover.removeEventListener('wheel', release)
      cover.removeEventListener('touchmove', release)
    }
  }, [covered, screen])
  const go = (delta: number) => {
    setScrolled(null)
    move(delta)
  }

  const finished = screen === tour.steps.length - 1
  const controls = (
    <>
      {adrift && (
        <button
          type="button"
          onClick={() => {
            setScrolled(null)
            rewind()
          }}
          className="tour-callout-title mt-1 font-semibold underline underline-offset-2"
        >
          Show me the button
        </button>
      )}
      <div className="mt-2.5 flex items-center gap-1.5 text-[12px]">
        <span className="flex-1 tabular-nums">
          {screen + 1} of {tour.steps.length}
        </span>
        {screen > 0 && (
          <button
            type="button"
            onClick={() => go(-1)}
            className="tour-callout-title flex h-7 items-center gap-0.5 rounded-full pr-2.5 pl-1.5 font-semibold hover:bg-primary/15"
          >
            <ChevronLeft aria-hidden className="size-3.5" />
            Back
          </button>
        )}
        <button
          type="button"
          onClick={() => (finished ? controller?.play() : go(1))}
          className="flex h-7 items-center gap-0.5 rounded-full bg-primary pr-2 pl-3 font-semibold text-primary-foreground hover:bg-primary-hover"
        >
          {finished ? 'Resume tour' : 'Next'}
          <ChevronRight aria-hidden className="size-3.5" />
        </button>
      </div>
    </>
  )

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
                    setScrolled(null)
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
            {covered && (
              <div
                ref={coverRef}
                className="absolute inset-0 touch-none"
                onClick={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect()
                  const x = (event.clientX - bounds.left) / bounds.width
                  const y = (event.clientY - bounds.top) / bounds.height
                  if (x >= target.x && x <= target.x + target.w && y >= target.y && y <= target.y + target.h) go(1)
                }}
              >
                <span
                  className="absolute cursor-pointer"
                  style={{ left: percent(target.x), top: percent(target.y), width: percent(target.w), height: percent(target.h) }}
                />
              </div>
            )}
            {!live && <img src={shown.stillUrl} alt={`${tour.title}: ${shown.label}`} className="absolute inset-0 size-full" />}
            {target && !adrift && (
              <TourCallout key={shown.id} box={target} pane={pane} card={roomy} copy={shown.action} tone={tour.callouts}>
                {controls}
              </TourCallout>
            )}
            {guiding && roomy && (!target || adrift) && (
              <CalloutCard copy={shown.action} tone={tour.callouts} className="tour-callout-in absolute right-4 bottom-4 w-[260px] shadow-xl">
                {controls}
              </CalloutCard>
            )}
            {!exploring && (
              <div aria-hidden className="absolute inset-0">
                {callout && <TourCallout key={shown.id} box={callout.box} pane={pane} card={roomy} copy={callout} tone={tour.callouts} />}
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
        {guiding && !roomy && (
          <CalloutCard copy={shown.action} tone={tour.callouts} className="rounded-none border-0">
            {controls}
          </CalloutCard>
        )}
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
