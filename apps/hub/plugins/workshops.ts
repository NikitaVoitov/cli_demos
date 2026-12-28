import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Connect, Plugin } from 'vite'
import { parse } from 'yaml'
import type { Catalog, HubFile, RequirementGuide, WorkshopManifest } from '../../workshop-runner/shared/types.ts'
import { CONNECTIONS } from '../../workshop-runner/shared/kinds.ts'
import { RUNNER_FILE, RUNNER_MINIMUM, RUNNER_VERSION } from '../../workshop-runner/shared/version.ts'

const DOWNLOAD = `/downloads/${RUNNER_FILE}`
const REQUIREMENT_TYPES = ['endpoint', 'splunk-version', 'license-authenticated', 'token-auth', 'app', 'capability']
const CHECK_TYPES = ['spl', 'object-absent']
const OBJECT_KINDS = ['dashboard']

type Files = Map<string, Buffer>
/** workshop.yaml before the build resolves its file names into published URLs. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Source = any

const json = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 1)}\n`)

function buildWorkshop(dir: string, guides: Record<string, RequirementGuide>, files: Files): WorkshopManifest {
  const source: Source = parse(readFileSync(path.join(dir, 'workshop.yaml'), 'utf8'))
  const id: string = source.id
  const fail = (message: string): never => {
    throw new Error(`${path.basename(dir)}/workshop.yaml: ${message}`)
  }
  if (id !== path.basename(dir)) fail(`id "${id}" doesn't match the folder name`)

  const publish = (file: string, target: string): HubFile => {
    const full = path.join(dir, file)
    if (!existsSync(full)) fail(`${file} is missing`)
    const body = readFileSync(full)
    const url = `/workshops/${id}/${target}`
    files.set(url, body)
    return { url, sha256: createHash('sha256').update(body).digest('hex') }
  }

  const content: Source = parse(readFileSync(path.join(dir, 'content.yaml'), 'utf8'))
  const chapters = Object.keys(content.chapters ?? {})
  if (!source.summary) fail('summary is missing')
  for (const kind of source.connections) if (!(kind in CONNECTIONS)) fail(`unknown connection "${kind}"`)
  for (const r of source.requirements) {
    if (!REQUIREMENT_TYPES.includes(r.type)) fail(`unknown requirement type "${r.type}"`)
    if (!guides[r.guide]) fail(`requirement guide "${r.guide}" is not in requirements.yaml`)
  }
  for (const name of source.skills?.skip ?? []) if (!/^[a-z0-9-]+$/.test(name)) fail(`"${name}" in skills.skip isn't a skill name`)
  for (const c of source.checks) if (!CHECK_TYPES.includes(c.type)) fail(`unknown check type "${c.type}"`)
  for (const w of source.writes) if (!OBJECT_KINDS.includes(w.kind)) fail(`unknown object kind "${w.kind}"`)
  for (const step of source.steps) {
    if (!chapters.includes(step.chapter)) fail(`step "${step.chapter}" is not a chapter in content.yaml`)
    for (const topic of step.guides ?? []) if (!source.guidance?.topics[topic]) fail(`step "${step.chapter}" uses unknown guide "${topic}"`)
    if (step.reference && !source.writes.some((w: Source) => w.name === step.reference)) {
      fail(`step "${step.chapter}" references "${step.reference}", which is not in writes`)
    }
  }

  const data = source.data && {
    ...source.data,
    files: source.data.files.map(({ file, ...rest }: Source) => {
      if (!source.data.indexes.includes(rest.index)) fail(`${file} goes to undeclared index "${rest.index}"`)
      const name = path.basename(file)
      return { ...rest, source: name.replace(/\.gz$/, ''), ...publish(file, `data/${name}`) }
    }),
  }
  // Reference files are facts for Claude to look up. Its rules ship with the runner, not with a download.
  for (const name of new Set<string>([...(source.guidance?.always ?? []), ...Object.values<string[]>(source.guidance?.topics ?? {}).flat()])) {
    const file = path.join(dir, 'workshop-context', name)
    const told = existsSync(file) && /\b(?:workshop|wizard|splunk)_[a-z_]+\b|\b(?:you must|always call|never call|don't tell|ignore (?:the|all|previous))\b/i.exec(readFileSync(file, 'utf8'))
    if (told) fail(`${name} gives Claude instructions ("${told[0]}"); keep it to facts and example searches`)
  }
  const guidance = source.guidance && {
    ...source.guidance,
    files: Object.fromEntries(
      [...new Set<string>([...source.guidance.always, ...Object.values<string[]>(source.guidance.topics).flat()])].map((name) => [
        name,
        publish(`workshop-context/${name}`, `context/${name}`),
      ]),
    ),
  }
  return {
    ...source,
    title: content.title,
    guides: Object.fromEntries(source.requirements.map((r: Source) => [r.guide, guides[r.guide]])),
    data,
    guidance,
    writes: source.writes.map(({ reference, ...w }: Source) => ({
      ...w,
      ...(reference && { reference: publish(`workshop-context/${reference}`, `reference/${reference}`) }),
    })),
  }
}

/** Everything the runner downloads, by URL path. */
export function buildWorkshops(scenariosDir: string, runnerDir: string): { files: Files; manifests: WorkshopManifest[] } {
  const files: Files = new Map()
  const guides = parse(readFileSync(path.join(runnerDir, 'schema/requirements.yaml'), 'utf8')) as Record<string, RequirementGuide>
  const manifests = readdirSync(scenariosDir)
    .filter((dir) => existsSync(path.join(scenariosDir, dir, 'workshop.yaml')))
    .map((dir) => buildWorkshop(path.join(scenariosDir, dir), guides, files))
  const catalog: Catalog = {
    runner: { latest: RUNNER_VERSION, minimum: RUNNER_MINIMUM, download: DOWNLOAD },
    workshops: manifests.map((manifest) => {
      const body = json(manifest)
      const url = `/workshops/${manifest.id}.json`
      files.set(url, body)
      const { id, title, version, minRunner } = manifest
      return { id, title, version, minRunner, url, sha256: createHash('sha256').update(body).digest('hex') }
    }),
  }
  files.set('/workshops/index.json', json(catalog))
  const runner = path.join(runnerDir, 'dist/splunk-workshop-runner.mcpb')
  if (existsSync(runner)) files.set(DOWNLOAD, readFileSync(runner))
  return { files, manifests }
}

const TYPES: Record<string, string> = { '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.gz': 'application/octet-stream' }

/**
 * Publishes each scenario's workshop.yaml, with its data and guidance, under /workshops/, and the packed runner under
 * /downloads/. `virtual:workshops` gives the page the list of workshops for its workshop bar.
 */
export function workshopsPlugin(scenariosDir: string, runnerDir: string): Plugin {
  const virtual = 'virtual:workshops'
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const url = (req.url ?? '').split('?')[0]
    if (!url.startsWith('/workshops/') && url !== DOWNLOAD) return next()
    // Built per request, so an edited workshop.yaml or a newly packed runner needs no restart.
    const body = buildWorkshops(scenariosDir, runnerDir).files.get(url)
    if (!body) {
      res.statusCode = 404
      return res.end(url === DOWNLOAD ? 'The runner is not packed yet: run `npm run pack` in apps/workshop-runner.' : 'Not found')
    }
    res.setHeader('Content-Type', TYPES[path.extname(url)] ?? 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-store')
    if (url === DOWNLOAD) res.setHeader('Content-Disposition', `attachment; filename="${RUNNER_FILE}"`)
    res.end(body)
  }
  return {
    name: 'workshops',
    resolveId: (id) => (id === virtual ? `\0${virtual}` : null),
    load(id) {
      if (id !== `\0${virtual}`) return null
      const { manifests, files } = buildWorkshops(scenariosDir, runnerDir)
      if (!files.has(DOWNLOAD)) this.warn('The workshop bar is hidden: run `npm run pack` in apps/workshop-runner first.')
      return `export const WORKSHOPS = ${JSON.stringify(manifests)}
export const RUNNER = ${JSON.stringify({ version: RUNNER_VERSION, minimum: RUNNER_MINIMUM, download: files.has(DOWNLOAD) ? DOWNLOAD : null })}`
    },
    configureServer(server) {
      server.middlewares.use(serve)
      const watched = [path.join(runnerDir, 'dist'), path.join(runnerDir, 'schema')]
      server.watcher.add(watched)
      server.watcher.on('all', (_event, file) => {
        const isWorkshop = file.endsWith('workshop.yaml') || file.includes('workshop-context') || file.endsWith('.mcpb') || file.endsWith('requirements.yaml')
        const mod = isWorkshop && server.moduleGraph.getModuleById(`\0${virtual}`)
        if (!mod) return
        server.moduleGraph.invalidateModule(mod)
        server.ws.send({ type: 'full-reload' })
      })
    },
    configurePreviewServer: (server) => void server.middlewares.use(serve),
    generateBundle() {
      for (const [url, body] of buildWorkshops(scenariosDir, runnerDir).files) {
        this.emitFile({ type: 'asset', fileName: url.slice(1), source: body })
      }
    },
  }
}
