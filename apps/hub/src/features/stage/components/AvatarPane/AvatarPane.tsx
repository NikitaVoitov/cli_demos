import { useRef } from 'react'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, DemoEntry } from '@/types/content.types'
import { formatClock } from '@/utils/formatters/time'
import { useAvatarPlayer } from '../../hooks/useAvatarPlayer'
import { CaptionsToggle } from '../NarrationCaption/NarrationCaption'
import { PaneFrame } from '../TerminalPane/TerminalPane'

const control = 'grid size-7 shrink-0 place-items-center rounded-sm hover:bg-white/15 disabled:opacity-50'

/** The AI presenter, with the tour's captions and transport controls. */
export function AvatarPane({ entry, tour }: { entry: DemoEntry; tour: AvatarTour }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  useAvatarPlayer(tour, videoRef)
  const { time, status, muted, captionsOn, exploring, controller } = usePlaybackStore()

  const playing = status === 'playing'
  const caption = captionsOn && !muted ? entry.captions?.find((c) => c.start <= time + 0.05 && time < c.end)?.text : undefined
  const line = exploring ? 'You have control. Click around, then resume the tour.' : status === 'idle' ? undefined : caption
  const showStart = !exploring && (status === 'loading' || status === 'idle' || status === 'ended')

  return (
    <PaneFrame
      title="Your guide"
      aside={<span className="rounded-sm border border-border px-1.5 py-px text-[10px]">AI presenter</span>}
      actions={<CaptionsToggle entry={entry} />}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-background min-[1100px]:aspect-auto min-[1100px]:min-h-0 min-[1100px]:flex-1">
        <video
          ref={videoRef}
          poster={tour.posterUrl}
          playsInline
          aria-label="The guide explaining the tour. The Transcript tab has the same words as text."
          className="absolute inset-0 size-full object-cover object-[50%_38%] min-[1100px]:object-center"
        />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-linear-to-t from-black/85 to-transparent" />
        {line && (
          <p
            aria-hidden={!exploring}
            className="demo-caption-text pointer-events-none absolute inset-x-4 bottom-12 text-center text-[15px] leading-[21px] font-medium text-gate"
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
  )
}
