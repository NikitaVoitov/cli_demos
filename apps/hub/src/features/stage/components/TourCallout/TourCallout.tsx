import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { CalloutCopy, CalloutSide, ClickTarget } from '@/types/content.types'
import '../../styles/tour-callout.css'

const CARD_WIDTH = 248
/** From the outline to the card, room for the arrow. */
const GAP = 14
const EDGE = 8

interface Size {
  width: number
  height: number
}

/** The control's box in pixels, a little larger than the control itself. */
function outline(box: ClickTarget, pane: Size) {
  const pad = 5
  return {
    left: box.x * pane.width - pad,
    top: box.y * pane.height - pad,
    width: box.w * pane.width + pad * 2,
    height: box.h * pane.height + pad * 2,
  }
}

function place(box: ClickTarget, pane: Size): { side: CalloutSide; left: number; top: number; arrow: number } {
  const o = outline(box, pane)
  const roomRight = pane.width - (o.left + o.width) >= CARD_WIDTH + GAP + EDGE
  const side = box.side ?? (roomRight ? 'right' : 'left')
  if (side === 'below') {
    const left = Math.min(Math.max(EDGE, o.left - 12), pane.width - CARD_WIDTH - EDGE)
    return { side, left, top: o.top + o.height + GAP, arrow: o.left + o.width / 2 - left - 6 }
  }
  // Beside a tall control, the card lines up with its top rather than its middle.
  const middle = o.top + Math.min(o.height, 64) / 2
  const top = Math.max(EDGE, middle - 31)
  return { side, left: side === 'right' ? o.left + o.width + GAP : Math.max(EDGE, o.left - CARD_WIDTH - GAP), top, arrow: middle - top - 6 }
}

const ARROW: Record<CalloutSide, (at: number) => React.CSSProperties> = {
  right: (at) => ({ left: -7, top: at, transform: 'rotate(45deg)' }),
  left: (at) => ({ right: -7, top: at, transform: 'rotate(225deg)' }),
  below: (at) => ({ top: -7, left: at, transform: 'rotate(135deg)' }),
}

interface CardProps {
  copy: CalloutCopy
  tone: 'dark' | 'light'
  children?: ReactNode
  className?: string
  style?: React.CSSProperties
  arrow?: ReactNode
}

/** The card on its own, for a corner of the pane or below it. */
export function CalloutCard({ copy, tone, children, className, style, arrow }: CardProps) {
  return (
    <div data-tone={tone} className={cn('tour-callout rounded-lg px-3.5 py-3 text-[13px] leading-[18px]', className)} style={style}>
      {arrow}
      <p className="tour-callout-title text-[14px] leading-[19px] font-semibold">{copy.title}</p>
      <p className="mt-0.5">{copy.text}</p>
      {children}
    </div>
  )
}

/** A gradient outline around a control, and a card beside it. `card` is false where there is no room for one. */
export function TourCallout({ box, pane, card = true, copy, tone, children }: CardProps & { box: ClickTarget; pane: Size; card?: boolean }) {
  const o = outline(box, pane)
  const at = place(box, pane)
  return (
    <div className="tour-callout-in pointer-events-none absolute inset-0">
      <span aria-hidden className="tour-highlight-glow" style={o} />
      <span aria-hidden className="tour-highlight" style={o} />
      {card && (
        <CalloutCard
          copy={copy}
          tone={tone}
          className="pointer-events-auto absolute shadow-xl"
          style={{ left: at.left, top: at.top, width: CARD_WIDTH }}
          arrow={<span aria-hidden className="tour-callout-arrow" style={ARROW[at.side](at.arrow)} />}
        >
          {children}
        </CalloutCard>
      )}
    </div>
  )
}
