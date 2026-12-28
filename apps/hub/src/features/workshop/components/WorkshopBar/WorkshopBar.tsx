import { useId, useState } from 'react'
import { ArrowRight, ChevronDown, Clock3, Download, GraduationCap, Layers, LoaderCircle, Monitor } from 'lucide-react'
import { RUNNER } from 'virtual:workshops'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { atLeast, markInstalled, rememberDemo, useInstalled } from '../../utils/installed'
import { getWorkshop } from '../../utils/workshops'

/**
 * The workshop version of a demo, as a bar between the player and the tabs. Its button does one thing at a time: it
 * downloads the extension, waits until the extension reports that it is installed, and from then on starts the workshop.
 */
export function WorkshopBar({ demoId }: { demoId: string }) {
  const [open, setOpen] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const installed = useInstalled()
  const details = useId()
  const workshop = getWorkshop(demoId)
  const file = RUNNER.download
  if (!workshop || !file) return null

  const ready = installed !== null && atLeast(installed, RUNNER.minimum)
  const start = `claude://claude.ai/new?q=${encodeURIComponent(`Start the Splunk workshop "${workshop.title}".`)}`
  const link = 'text-link underline-offset-4 hover:underline'

  function download() {
    rememberDemo(demoId)
    setWaiting(true)
  }

  return (
    <section aria-label="Try it yourself" className="mt-3 rounded-lg border border-border-subtle bg-card px-4 py-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-center gap-2.5 text-[16px] leading-5 font-semibold">
          <GraduationCap aria-hidden className="size-5 text-accent-pink" />
          Try it yourself
        </h2>
        <span aria-hidden className="h-5 w-px bg-border max-sm:hidden" />
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] leading-5 text-muted-foreground [&_li]:flex [&_li]:items-center [&_li]:gap-1.5 [&_svg]:size-4">
          <li>
            <Clock3 aria-hidden />
            {workshop.durationMinutes} min
          </li>
          <li>
            <Layers aria-hidden />
            {workshop.steps.length} guided steps
          </li>
          <li>
            <Monitor aria-hidden />
            Claude Desktop
          </li>
        </ul>
        <div className="ml-auto flex items-center gap-4 max-sm:w-full max-sm:justify-between">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={details}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-2 rounded-sm py-2 text-[14px] leading-5 hover:text-accent-pink"
          >
            {open ? 'Hide details' : 'Details'}
            <ChevronDown aria-hidden className={cn('size-4 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
          </button>
          <Button asChild size="pill">
            {ready ? (
              <a key="action" href={start}>
                Start workshop
                <ArrowRight aria-hidden />
              </a>
            ) : (
              <a key="action" href={file} download onClick={download}>
                {waiting ? 'Waiting for install' : installed ? 'Update the extension' : 'Get the extension'}
                {waiting ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Download aria-hidden />}
              </a>
            )}
          </Button>
          <span role="status" className="sr-only">
            {waiting && (ready ? 'Installed. You can start the workshop.' : 'Downloaded. Open the file and select Install in Claude.')}
          </span>
        </div>
      </div>
      <div
        id={details}
        hidden={!open}
        className="mt-2 flex flex-col gap-1.5 border-t border-border-subtle pt-3 pb-2 duration-200 animate-in fade-in-0 motion-reduce:animate-none [&[hidden]]:hidden"
      >
        <p className="text-[15px] leading-[21px]">{workshop.summary}</p>
        <p className="text-[14px] leading-5 text-muted-foreground">
          Runs locally in Claude Desktop using your own Splunk environment. You’ll check your connection before starting.
        </p>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-[14px] leading-5 text-muted-foreground">
          <li>
            Get the Splunk Workshop Runner extension. You only need to do this once.{' '}
            {(ready || waiting) && (
              <a href={file} download onClick={download} className={link}>
                Download again
              </a>
            )}
          </li>
          <li>
            Open the downloaded file and select Install in Claude Desktop. This page then opens again, ready to start.{' '}
            {!ready && (
              <button type="button" className={link} onClick={() => markInstalled(RUNNER.version)}>
                I’ve already installed it
              </button>
            )}
          </li>
          <li>Select Start workshop, then send the message in Claude.</li>
        </ol>
      </div>
    </section>
  )
}
