declare module '*.yaml' {
  const data: unknown
  export default data
}

declare module '*.md' {
  const html: string
  export default html
}

declare module 'virtual:workshops' {
  export const WORKSHOPS: import('../../../workshop-runner/shared/types').WorkshopManifest[]
  /** `download` is null until the runner has been packed. */
  export const RUNNER: { version: string; minimum: string; download: string | null }
}
