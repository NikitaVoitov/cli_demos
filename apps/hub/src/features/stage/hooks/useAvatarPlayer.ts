import { useEffect, type RefObject } from 'react'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour } from '@/types/content.types'

/** Matches the cast player's clock, so chapters, captions, and the Navattic pane update at the same rate. */
const POLL_MS = 100

/**
 * Makes the presenter's video the stage's clock and controller, in place of a cast. Like the narration track, it plays
 * from a Blob URL: Workers static assets answer Range requests with a full 200, so a plain URL can't be seeked.
 */
export function useAvatarPlayer(tour: AvatarTour, videoRef: RefObject<HTMLVideoElement | null>) {
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const store = usePlaybackStore.getState
    const abort = new AbortController()
    let blobUrl: string | undefined

    store().reset()

    const on = (event: string, handler: () => void) => video.addEventListener(event, handler, { signal: abort.signal })
    on('play', () => store().setStatus('playing'))
    on('pause', () => {
      if (!video.ended) store().setStatus('paused')
    })
    on('ended', () => store().setStatus('ended'))
    on('volumechange', () => store().setMuted(video.muted))

    const start = (src: string) => {
      video.src = src
      store().setController({
        play: () => {
          store().setExploring(false)
          void video.play().catch((error: unknown) => console.warn('The guide could not start:', error))
        },
        pause: () => video.pause(),
        seek: (time) => {
          store().setExploring(false)
          video.currentTime = time
          store().setTime(time)
          if (store().status === 'ended') store().setStatus('paused')
        },
      })
      store().setStatus('idle')
    }

    fetch(tour.videoUrl, { signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.blob()
      })
      .then((blob) => {
        if (abort.signal.aborted) return
        blobUrl = URL.createObjectURL(blob)
        start(blobUrl)
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return
        console.warn('Streaming the guide instead of preloading it:', error)
        start(tour.videoUrl)
      })

    const interval = window.setInterval(() => {
      if (video.readyState > 0) store().setTime(video.currentTime)
    }, POLL_MS)

    return () => {
      abort.abort()
      window.clearInterval(interval)
      video.pause()
      video.removeAttribute('src')
      video.load()
      if (blobUrl) URL.revokeObjectURL(blobUrl)
      store().setController(null)
    }
  }, [tour, videoRef])
}
