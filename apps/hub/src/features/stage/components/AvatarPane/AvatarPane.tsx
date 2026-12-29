import { useRef } from 'react'
import { Maximize2, Minimize2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, DemoEntry } from '@/types/content.types'
import { formatClock } from '@/utils/formatters/time'
import { useAvatarPlayer } from '../../hooks/useAvatarPlayer'
import { useFullscreen } from '../../hooks/useFullscreen'
import { useTourCaption } from '../../hooks/useTourCaption'
import { CaptionsToggle } from '../NarrationCaption/NarrationCaption'
import { HeaderButton, PaneFrame } from '../TerminalPane/TerminalPane'

const control = 'grid size-7 max-[700px]:size-10 shrink-0 place-items-center rounded-sm hover:bg-white/15 disabled:opacity-50'

/** The AI presenter, with the tour's captions and transport controls. */
export function AvatarPane({ entry, tour }: { entry: DemoEntry; tour: AvatarTour }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  useAvatarPlayer(tour, videoRef)
  const { fullscreen, toggle, supported } = useFullscreen(rootRef)
  const line = useTourCaption(entry)
  const { time, status, muted, exploring, controller } = usePlaybackStore()

  const playing = status === 'playing'
  const showStart = !exploring && (status === 'loading' || status === 'idle' || status === 'ended')

  return (
    <div ref={rootRef} className={cn('flex min-w-0 flex-col', fullscreen && 'h-full bg-background p-2')}>
      <PaneFrame
        title="Your guide"
        aside={<span className="rounded-sm border border-border px-1.5 py-px text-[10px]">AI presenter</span>}
        actions={
          <>
            <CaptionsToggle entry={entry} />
            {supported && (
              <HeaderButton label={fullscreen ? 'Exit guide fullscreen' : 'Guide fullscreen'} onClick={toggle}>
                {fullscreen ? <Minimize2 aria-hidden className="size-3.5" /> : <Maximize2 aria-hidden className="size-3.5" />}
              </HeaderButton>
            )}
          </>
        }
        className="flex-1"
      >
        <div
          className={cn(
            'relative overflow-hidden bg-background',
            fullscreen ? 'min-h-0 flex-1' : 'aspect-[4/3] max-[700px]:aspect-[16/10] min-[1100px]:aspect-auto min-[1100px]:min-h-0 min-[1100px]:flex-1 phone-landscape:aspect-auto phone-landscape:flex-1',
          )}
        >
          <video
            ref={videoRef}
            poster={tour.posterUrl}
            playsInline
            aria-label="The guide explaining the tour. The Transcript tab has the same words as text."
            className={cn(
              'absolute inset-0 size-full',
              fullscreen ? 'object-contain' : 'object-cover object-[50%_36%] min-[1100px]:object-center',
            )}
          />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-linear-to-t from-black/85 to-transparent" />
          {line && (
            <p
              aria-hidden={!exploring}
              className={cn(
                'demo-caption-text pointer-events-none absolute bottom-12 text-center font-medium text-gate',
                fullscreen ? 'inset-x-0 mx-auto max-w-[46ch] text-[22px] leading-[30px]' : 'inset-x-4 text-[15px] leading-[21px]',
              )}
            >
              {line}
            </p>
          )}
          {showStart && (
            <button
              type="button"
              disabled={!controller}
              onClick={() => controller?.play()}
              aria-label={status === 'ended' ? 'Play the tour again' : 'Play the tour'}
              className="absolute inset-0 grid place-items-center bg-black/20"
            >
              <span
                className={cn(
                  'grid size-16 place-items-center rounded-full bg-primary text-primary-foreground',
                  !controller && 'animate-pulse motion-reduce:animate-none',
                )}
              >
                <Play aria-hidden className="ml-1 size-7" fill="currentColor" />
              </span>
            </button>
          )}
          <div className="absolute inset-x-0 bottom-0 flex h-10 items-center gap-2 px-2 text-white">
            <button
              type="button"
              className={control}
              disabled={!controller}
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => (playing ? controller?.pause() : controller?.play())}
            >
              {playing ? <Pause aria-hidden className="size-4" fill="currentColor" /> : <Play aria-hidden className="size-4" fill="currentColor" />}
            </button>
            <span className="font-mono text-[12px] font-semibold tabular-nums">{formatClock(time)}</span>
            <input
              type="range"
              min={0}
              max={tour.duration}
              step={0.1}
              value={Math.min(time, tour.duration)}
              disabled={!controller}
              aria-label="Seek"
              aria-valuetext={`${formatClock(time)} of ${formatClock(tour.duration)}`}
              onChange={(event) => controller?.seek(Number(event.target.value))}
              className="h-1 min-w-0 flex-1 cursor-pointer accent-white"
            />
            <button
              type="button"
              className={control}
              aria-label={muted ? 'Unmute' : 'Mute'}
              onClick={() => {
                if (videoRef.current) videoRef.current.muted = !muted
              }}
            >
              {muted ? <VolumeX aria-hidden className="size-4" /> : <Volume2 aria-hidden className="size-4" />}
            </button>
          </div>
        </div>
      </PaneFrame>
    </div>
  )
}
