import { CATEGORIES, FACET_GROUPS, type FacetGroupId } from '@/constants/taxonomy'
import { gateCopy, gatesOf } from '@/lib/gates'
import type {
  AvatarTour,
  Caption,
  Chapter,
  Content,
  DemoEntry,
  DemoWorkflow,
  N8nWorkflow,
  NotebookPane,
  Scenario,
  Transcript,
} from '@/types/content.types'

const scenarios = import.meta.glob<Scenario>('@scenarios/*/scenario.yaml', { eager: true, import: 'default' })
const contents = import.meta.glob<Content>('@scenarios/*/content.yaml', { eager: true, import: 'default' })
const howItWorks = import.meta.glob<string>('@scenarios/*/how-it-works.md', { eager: true, import: 'default' })
// The Agentic workflow sequence diagram (Mermaid source), drawn in How it works below the architecture.
const sequences = import.meta.glob<string>('@scenarios/*/sequence.mmd', { eager: true, query: '?raw', import: 'default' })
const transcripts = import.meta.glob<Transcript>('@scenarios/*/artifacts/transcript.json', { eager: true, import: 'default' })
const rawJson = import.meta.glob<string>('@scenarios/*/artifacts/*.{json,py,ipynb}', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const assetUrls = import.meta.glob<string>('@scenarios/*/artifacts/*.{cast,png,webp,mp3,mp4}', { eager: true, query: '?url', import: 'default' })
const rawText = import.meta.glob<string>('@scenarios/*/artifacts/*.{yml,yaml,conf,md,spl,txt}', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const captionFiles = import.meta.glob<string>('@scenarios/*/artifacts/*.vtt', { eager: true, query: '?raw', import: 'default' })

function dirOf(path: string) {
  return path.slice(0, path.lastIndexOf('/'))
}

function seconds(stamp: string) {
  const [h, m, s] = stamp.split(':')
  return Number(h) * 3600 + Number(m) * 60 + Number(s)
}

/** Reads the WebVTT that pipeline/narrate.py writes: one cue per line, the cue id is the line id. */
function parseCaptions(vtt: string): Caption[] {
  return vtt
    .split(/\n{2,}/)
    .map((block) => block.trim().split('\n'))
    .filter((rows) => rows.length >= 3 && rows[1].includes('-->'))
    .map(([id, timing, ...text]) => {
      const [start, end] = timing.split('-->').map((stamp) => seconds(stamp.trim()))
      return { id, start, end, text: text.join(' ') }
    })
}

/** Narration audio is generated from scenario.yaml, so a line, anchor, or chapter edit without a rerun is stale. */
function loadCaptions(scenario: Scenario, vtt: string | undefined): Caption[] {
  const { narration } = scenario
  const rerun = `run \`python -m pipeline.narrate scenarios/${scenario.id}\``
  if (!narration) return []
  if (!vtt) throw new Error(`${scenario.id}: ${narration.captions} is missing; ${rerun}`)
  const anchors: Record<string, number> = Object.fromEntries((scenario.chapters ?? []).map((c) => [c.id, c.t]))
  for (const gate of gatesOf(scenario)) anchors[gate.id] = gate.t
  const captions = parseCaptions(vtt)
  const byId = new Map(captions.map((caption) => [caption.id, caption]))
  for (const line of narration.lines) {
    const caption = byId.get(line.id)
    const start = line.t ?? anchors[line.chapter ?? ''] + (line.offset ?? 0)
    const text = line.text.split(/\s+/).join(' ').trim()
    if (!caption || caption.text !== text || Math.abs(caption.start - start) > 0.02) {
      throw new Error(`${scenario.id}: narration line "${line.id}" doesn't match ${narration.captions}; ${rerun}`)
    }
  }
  if (captions.length !== narration.lines.length) throw new Error(`${scenario.id}: ${narration.captions} has extra cues; ${rerun}`)
  return captions
}

/** A step that never ends on its own (the last one) lights its node for this long. */
const LAST_STEP_SECONDS = 1.5

/** The `workflow` block, checked against the n8n export and content.yaml, with every time on the published clock. */
function resolveWorkflow(scenario: Scenario, content: Content, chapters: Chapter[], raw: string | undefined): DemoWorkflow | undefined {
  const block = scenario.workflow
  if (!block) return undefined
  const fail = (message: string): never => {
    throw new Error(`${scenario.id}: workflow ${message}`)
  }
  if (!raw) fail(`${block.src} is missing; run \`python -m pipeline.workflow scenarios/${scenario.id} <export.json>\``)
  const copy = content.workflow ?? fail('has no copy in content.yaml')
  const json = JSON.parse(raw!) as N8nWorkflow
  const idByName = new Map(json.nodes.map((node) => [node.name, node.id]))
  const anchors = new Map<string, number>([
    ...chapters.map((c) => [c.id, c.t] as [string, number]),
    ...gatesOf(scenario).map((g) => [g.id, g.t] as [string, number]),
  ])
  const at = (mark: string | number) =>
    typeof mark === 'number' ? mark : (anchors.get(mark) ?? fail(`step time "${mark}" is not a chapter or gate`))

  const starts = block.steps.map((step) => at(step.at))
  const steps = block.steps.map((step, i) => {
    const from = starts[i]
    const later = starts.filter((t) => t > from)
    const until = step.until === undefined ? (later.length ? Math.min(...later) : from + LAST_STEP_SECONDS) : at(step.until)
    const nodeId = idByName.get(step.node) ?? fail(`step names unknown node "${step.node}"`)
    if (until <= from) fail(`step "${step.node}" ends before it starts`)
    const callout = step.callout && (copy.callouts?.[step.callout] ?? fail(`callout "${step.callout}" has no text in content.yaml`))
    return { nodeId, node: step.node, from, until, status: step.status ?? 'success', callout: callout || undefined }
  })
  const edges = Object.entries(json.connections).flatMap(([source, outputs]) =>
    Object.values(outputs).flatMap((ports) =>
      ports.flatMap((port) => (port ?? []).map((c) => [idByName.get(source)!, idByName.get(c.node)!] as [string, string])),
    ),
  )
  const show = {
    from: block.show ? at(block.show.from) : 0,
    until: block.show?.until === undefined ? Infinity : at(block.show.until),
  }
  if (show.until <= show.from) fail('show.until is not after show.from')
  return { json, title: copy.title ?? 'n8n', object: copy.object ?? json.name, alt: copy.alt, edges, steps, show }
}

function assertVocabulary(id: string, group: string, values: string[], allowed: readonly string[]) {
  for (const value of values) {
    if (!allowed.includes(value)) throw new Error(`${id}: "${value}" is not in the ${group} vocabulary`)
  }
}

function resolveNotebookPane(scenario: Scenario, dir: string): NotebookPane | undefined {
  const pane = scenario.notebookPane
  if (!pane) return undefined
  const castUrl = assetUrls[`${dir}/${pane.cast}`]
  const index = rawJson[`${dir}/${pane.cast.replace(/\.cast$/, '.json')}`]
  if (!castUrl || !index) throw new Error(`${scenario.id}: notebook pane ${pane.cast} or its .json is missing; rerun pipeline.post`)
  const { rows, cols, frames } = JSON.parse(index) as Omit<NotebookPane, 'title' | 'castUrl'>
  return { title: pane.notebook, castUrl, rows, cols, frames }
}

/** The `avatar` and `navattic` blocks, checked against content.yaml and the published files. */
function resolveTour(scenario: Scenario, content: Content, chapters: Chapter[], dir: string): AvatarTour | undefined {
  const { avatar, navattic } = scenario
  if (!avatar && !navattic) return undefined
  const fail = (message: string): never => {
    throw new Error(`${scenario.id}: avatar tour ${message}`)
  }
  if (!avatar || !navattic) return fail('needs both an avatar and a navattic block')
  const copy = content.navattic ?? fail('has no navattic copy in content.yaml')
  const file = (src: string) => assetUrls[`${dir}/${src}`] ?? fail(`file ${src} is missing`)
  const startOf = (id: string, at: string | number) =>
    typeof at === 'number' ? at : (chapters.find((c) => c.id === at)?.t ?? fail(`step "${id}" points at unknown chapter "${at}"`))
  const steps = navattic.steps.map(({ id, at, click, callout, scrolls }, i) => {
    const from = startOf(id, at)
    const text = copy.steps[id] ?? fail(`step "${id}" has no copy in content.yaml`)
    if (Boolean(callout) !== Boolean(text.callout)) fail(`step "${id}" needs its callout in both scenario.yaml and content.yaml`)
    const next = navattic.steps[i + 1]
    const leaves = next ? startOf(next.id, next.at) : Infinity
    if (callout && (callout.at < from || callout.at >= leaves)) fail(`step "${id}" shows its callout while another screen is up`)
    return {
      id,
      from,
      label: text.label,
      stillUrl: file(`artifacts/screen-${id}.webp`),
      click,
      callout: callout && { ...text.callout!, from: callout.at, until: Math.min(callout.until ?? Infinity, leaves), box: callout.box },
      action: text.action,
      scrolls: scrolls ?? false,
    }
  })
  if (steps[0]?.from !== 0) fail('has to start its first step at 0')
  if (steps.some((step, i) => i > 0 && step.from <= steps[i - 1].from)) fail('steps are not in time order')
  return {
    videoUrl: file(avatar.src),
    posterUrl: file(avatar.poster),
    duration: avatar.duration,
    flowUrl: `${navattic.url}?g=${navattic.flow}&s=0`,
    viewport: navattic.viewport,
    callouts: navattic.callouts ?? 'dark',
    title: copy.title,
    steps,
  }
}

/** A tour has no session log, so its transcript is what the guide says, by chapter. */
function tourTranscript(chapters: Chapter[], captions: Caption[], tour: AvatarTour): Transcript {
  return {
    chapters: chapters.map((chapter, i) => {
      const until = chapters[i + 1]?.t ?? Infinity
      const within = (t: number) => t >= chapter.t && t < until
      return {
        id: chapter.id,
        summary: tour.steps.filter((step) => within(step.from)).map((step) => step.label).join(', then '),
        entries: captions.filter((c) => within(c.start)).map((c) => ({ kind: 'guide' as const, t: c.start, text: c.text })),
      }
    }),
  }
}

/** "zsh — github copilot cli": the shell, then the client as people name it. */
function terminalTitle(scenario: Scenario) {
  if (!scenario.client) return scenario.terminal?.title ?? 'zsh'
  const { name, label } = scenario.client
  return scenario.terminal?.title ?? `zsh — ${(label + (name.endsWith('-cli') ? ' CLI' : '')).toLowerCase()}`
}

function buildEntry(scenarioPath: string): DemoEntry {
  const dir = dirOf(scenarioPath)
  const scenario = scenarios[scenarioPath]
  const content = contents[`${dir}/content.yaml`]
  if (!content) throw new Error(`${scenario.id}: content.yaml is missing`)

  const facets: Record<FacetGroupId, string[]> = {
    persona: content.taxonomy.personas ?? [],
    agent: scenario.client ? [scenario.client.label] : [],
    splunk: content.taxonomy.splunk,
    technologies: content.taxonomy.technologies,
  }
  assertVocabulary(scenario.id, 'category', [content.taxonomy.category], CATEGORIES)
  for (const group of FACET_GROUPS) {
    assertVocabulary(scenario.id, group.label, facets[group.id], group.values)
    // Tags read in vocabulary order, whatever order content.yaml lists them in.
    facets[group.id] = [...facets[group.id]].sort((a, b) => group.values.indexOf(a) - group.values.indexOf(b))
  }

  const chapters = (scenario.chapters ?? []).map((chapter) => {
    const label = content.chapters?.[chapter.id]
    if (!label) throw new Error(`${scenario.id}: chapter "${chapter.id}" has no label in content.yaml`)
    return { ...chapter, label }
  })

  if (scenario.gate && scenario.gates) throw new Error(`${scenario.id}: use either gate or gates, not both`)
  for (const gate of gatesOf(scenario)) {
    if (!gateCopy(content, gate.id)) throw new Error(`${scenario.id}: gate "${gate.id}" has no copy in content.yaml`)
    if (gate.id !== 'gate' && chapters.some((c) => c.id === gate.id)) {
      throw new Error(`${scenario.id}: gate id "${gate.id}" is also a chapter id; narration anchors must be unique`)
    }
  }

  if (scenario.browser && scenario.workflow && !scenario.workflow.show) {
    throw new Error(`${scenario.id}: a demo with screenshots and a workflow needs workflow.show to share the pane`)
  }

  const playable = scenario.source === 'captured' && Boolean(scenario.cast || scenario.avatar)
  const artifact = (relative?: string) => (relative ? `${dir}/${relative}` : undefined)
  const notebooks = Object.fromEntries(
    (scenario.artifacts?.notebooks ?? []).map((relative) => {
      const json = rawJson[artifact(relative) ?? '']
      if (!json) throw new Error(`${scenario.id}: notebook ${relative} is missing`)
      return [relative.split('/').pop() ?? relative, json]
    }),
  )

  const files = Object.fromEntries(
    (scenario.artifacts?.files ?? []).map(({ src }) => {
      const text = rawText[artifact(src) ?? ''] ?? rawJson[artifact(src) ?? '']
      if (text === undefined) throw new Error(`${scenario.id}: artifact file ${src} is missing`)
      return [src.split('/').pop() ?? src, text]
    }),
  )

  const captions = loadCaptions(scenario, captionFiles[artifact(scenario.narration?.captions) ?? ''])
  const tour = resolveTour(scenario, content, chapters, dir)

  return {
    id: scenario.id,
    scenario,
    content,
    facets,
    playable,
    split: Boolean(scenario.browser || scenario.workflow || scenario.notebookPane),
    terminalTitle: terminalTitle(scenario),
    chapters,
    castUrl: assetUrls[artifact(scenario.cast?.src) ?? ''],
    narrationUrl: assetUrls[artifact(scenario.narration?.audio) ?? ''],
    captions,
    tour,
    screenshotUrl: assetUrls[artifact(scenario.browser?.screenshot) ?? ''],
    browserSteps: (scenario.browser?.steps ?? []).map((step) => {
      const at = (mark: string | number | undefined, fallback: number) => {
        if (mark === undefined) return fallback
        if (typeof mark === 'number') return mark
        const chapter = chapters.find((c) => c.id === mark)
        if (!chapter) throw new Error(`${scenario.id}: browser step "${step.id}" points at unknown chapter "${mark}"`)
        return chapter.t
      }
      const url = assetUrls[artifact(step.screenshot) ?? '']
      const copy = content.browser?.steps?.[step.id]
      if (!url) throw new Error(`${scenario.id}: browser step "${step.id}" screenshot ${step.screenshot} is missing`)
      if (!copy) throw new Error(`${scenario.id}: browser step "${step.id}" has no copy in content.yaml`)
      return { id: step.id, url, object: step.object, from: at(step.from, 0), until: at(step.until, 0), ...copy }
    }),
    workflow: resolveWorkflow(scenario, content, chapters, rawJson[artifact(scenario.workflow?.src) ?? '']),
    dashboardJson: rawJson[artifact(scenario.artifacts?.dashboard) ?? ''],
    sourceCode: rawJson[artifact(scenario.artifacts?.source) ?? ''],
    notebooks,
    files,
    notebookPane: resolveNotebookPane(scenario, dir),
    transcript: tour ? tourTranscript(chapters, captions, tour) : transcripts[artifact(scenario.artifacts?.transcript) ?? ''],
    howItWorksHtml: howItWorks[`${dir}/how-it-works.md`],
    sequence: sequences[`${dir}/sequence.mmd`],
  }
}

export const CATALOG: DemoEntry[] = Object.keys(scenarios)
  .map(buildEntry)
  .filter((entry) => !entry.content.display.hidden)
  .sort((a, b) => a.content.display.order - b.content.display.order)

export const DEFAULT_DEMO_ID =
  CATALOG.find((entry) => entry.playable && entry.content.display.featured)?.id ?? CATALOG[0]?.id

export function getDemo(id: string | undefined) {
  return CATALOG.find((entry) => entry.id === id)
}
