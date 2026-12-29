import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { AvatarTour } from '@/types/content.types'

/** Past this, the pane keeps showing stills instead of waiting for Navattic. */
const READY_TIMEOUT_MS = 15_000
/** Navattic says it's ready before its step events start; without any (tracking blocked), assume the first screen. */
const FIRST_EVENT_MS = 4_000
/** A step normally reports within 20 ms. With events blocked the step still changes, so stop waiting for it. */
const ACK_MS = 1_200

/**
 * Keeps an embedded Navattic flow on the screen the tour has reached, and reports the screen it is on.
 *
 * Navattic's documented SDK only listens. Moving the flow uses `navattic:preview-keydown`, a message its player accepts
 * but Navattic doesn't document, so nothing here may depend on it: if it stops working the pane shows the stills.
 * It moves one step at a time, so a jump walks there. `VIEW_STEP` events are the truth about where the flow is.
 */
export function useNavatticFlow(frameRef: RefObject<HTMLIFrameElement | null>, tour: AvatarTour, target: number | null) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [screen, setScreen] = useState(0)
  /** Whether step events arrive. Without them, a click inside the flow goes unseen. */
  const [tracked, setTracked] = useState(false)
  const targetRef = useRef<number | null>(target)
  const syncRef = useRef<() => void>(() => {})
  const moveRef = useRef<(delta: number) => void>(() => {})
  const rewindRef = useRef<() => void>(() => {})

  useEffect(() => {
    const origin = new URL(tour.flowUrl).origin
    let at: number | null = null
    let waiting = false
    let ackTimer: number | undefined
    let firstTimer: number | undefined
    let missed = 0
    let seen = false
    /** Set while stepping away and back, which puts a scrolled screen back at its top. */
    let returnTo: number | null = null

    const arrive = (step: number) => {
      window.clearTimeout(ackTimer)
      waiting = false
      at = step
      setPhase('ready')
      if (returnTo !== null && step !== returnTo && targetRef.current === null) {
        send(returnTo)
        return
      }
      returnTo = null
      setScreen(step)
      sync()
    }

    const send = (next: number) => {
      if (at === null) return
      waiting = true
      frameRef.current?.contentWindow?.postMessage(
        { kind: 'navattic:preview-keydown', key: next > at ? 'ArrowRight' : 'ArrowLeft', force: true },
        origin,
      )
      ackTimer = window.setTimeout(() => {
        missed += 1
        if (seen && missed >= 2) {
          // Events worked and then stopped answering moves: the remote control is gone, so the stills take over.
          setPhase('failed')
          return
        }
        arrive(next)
      }, ACK_MS)
    }

    const sync = () => {
      const goal = targetRef.current
      if (goal === null || at === null || waiting || at === goal) return
      send(at + Math.sign(goal - at))
    }
    syncRef.current = sync
    moveRef.current = (delta) => {
      const next = at === null ? -1 : at + delta
      if (!waiting && next >= 0 && next < tour.steps.length) send(next)
    }
    rewindRef.current = () => {
      if (at === null || waiting) return
      returnTo = at
      send(at + 1 < tour.steps.length ? at + 1 : at - 1)
    }

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frameRef.current?.contentWindow) return
      const data = event.data as { kind?: string; type?: string; step?: { indx?: number } } | null
      if (data?.kind === 'navattic:ready' && at === null) {
        window.clearTimeout(readyTimer)
        firstTimer = window.setTimeout(() => {
          if (at === null) arrive(0)
        }, FIRST_EVENT_MS)
      }
      if (data?.kind === 'navattic:event' && data.type === 'VIEW_STEP' && typeof data.step?.indx === 'number') {
        window.clearTimeout(readyTimer)
        window.clearTimeout(firstTimer)
        seen = true
        setTracked(true)
        missed = 0
        arrive(data.step.indx)
      }
    }
    const readyTimer = window.setTimeout(() => setPhase('failed'), READY_TIMEOUT_MS)
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      for (const timer of [readyTimer, firstTimer, ackTimer]) window.clearTimeout(timer)
      syncRef.current = () => {}
      moveRef.current = () => {}
      rewindRef.current = () => {}
    }
  }, [frameRef, tour])

  useEffect(() => {
    targetRef.current = target
    syncRef.current()
  }, [target])

  /** One screen forward or back, while the visitor has control. */
  const move = useCallback((delta: number) => moveRef.current(delta), [])
  /** Scrolls the current screen back to where it was captured. */
  const rewind = useCallback(() => rewindRef.current(), [])
  return { phase, screen, tracked, move, rewind }
}
