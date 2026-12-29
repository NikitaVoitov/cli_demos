import { useMediaQuery } from '@/hooks/useMediaQuery'
import { usePlaybackStore } from '@/store/usePlaybackStore'
import type { AvatarTour, DemoEntry } from '@/types/content.types'
import { AvatarPane } from '../AvatarPane/AvatarPane'
import { ChapterProgress } from '../ChapterProgress/ChapterProgress'
import { NavatticPane } from '../NavatticPane/NavatticPane'
import { PhoneTourPane } from '../PhoneTourPane/PhoneTourPane'

/** A phone in either direction, or a window as narrow as one. */
const PHONE = '(max-width: 700px), (max-height: 500px) and (pointer: coarse)'

/** An avatar-led tour: the guide on the left is the clock, and Splunk Web on the right follows it. */
export function TourStage({ entry, tour }: { entry: DemoEntry; tour: AvatarTour }) {
  const status = usePlaybackStore((state) => state.status)
  const exploring = usePlaybackStore((state) => state.exploring)
  const phone = useMediaQuery(PHONE)
  return (
    <>
      <p role="status" className="sr-only">
        {exploring ? 'The tour is paused. You control the screens.' : status === 'ended' ? 'The tour has finished.' : ''}
      </p>
      <div className="grid gap-3 min-[1100px]:grid-cols-[27fr_73fr] phone-landscape:grid-cols-[34fr_66fr]">
        <AvatarPane entry={entry} tour={tour} />
        {phone ? <PhoneTourPane tour={tour} /> : <NavatticPane entry={entry} tour={tour} />}
      </div>
      <ChapterProgress entry={entry} />
    </>
  )
}
