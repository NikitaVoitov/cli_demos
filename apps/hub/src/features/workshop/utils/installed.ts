import { useSyncExternalStore } from 'react'
import { WORKSHOPS } from 'virtual:workshops'
import { useCatalogStore } from '@/store/useCatalogStore'

/** The runner version that opened this site after its install (apps/workshop-runner/server/src/announce.ts). */
const INSTALLED = 'workshop-runner-installed'
/** The demo the visitor was on when they got the extension. */
const DEMO = 'workshop-demo'

const listeners = new Set<() => void>()
/** For private browsing, where nothing can be saved. */
const memory = new Map<string, string>()

function read(key: string) {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null
  } catch {
    return memory.get(key) ?? null
  }
}

function write(key: string, value: string) {
  memory.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {
    // It lasts until the page is closed.
  }
}

export function markInstalled(version: string) {
  write(INSTALLED, version)
  listeners.forEach((listener) => listener())
}

export const rememberDemo = (id: string) => write(DEMO, id)

function subscribe(listener: () => void) {
  // The extension opens a new tab; `storage` tells the ones that were open already.
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** The installed runner version, as far as this browser has been told. */
export const useInstalled = () => useSyncExternalStore(subscribe, () => read(INSTALLED))

/** Handles `/?extension=<version>`: remembers the version and goes back to the demo. Call it before the first render. */
export function receiveInstall() {
  const url = new URL(location.href)
  const version = url.searchParams.get('extension')
  if (version === null) return
  url.searchParams.delete('extension')
  history.replaceState(null, '', url)
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) return
  markInstalled(version)
  const demo = WORKSHOPS.find((w) => w.id === read(DEMO)) ?? WORKSHOPS[0]
  if (demo) useCatalogStore.getState().select(demo.id)
}

export function atLeast(version: string, minimum: string) {
  const [a, b] = [version, minimum].map((v) => v.split('.').map(Number))
  const i = b.findIndex((n, at) => n !== (a[at] ?? 0))
  return i === -1 || (a[i] ?? 0) > b[i]
}
