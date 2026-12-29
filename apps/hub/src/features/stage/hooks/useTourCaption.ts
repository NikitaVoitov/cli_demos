import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { DemoEntry } from '@/types/content.types'

/** What the guide is saying now, or what to do while the visitor has control. Follows the Captions and mute choices. */
export function useTourCaption(entry: DemoEntry) {
  const { time, status, muted, captionsOn, exploring } = usePlaybackStore()
  if (exploring) return 'You have control. Follow the callouts, or resume the tour.'
  if (!captionsOn || muted || status === 'idle' || status === 'loading') return undefined
  return entry.captions?.find((c) => c.start <= time + 0.05 && time < c.end)?.text
}
