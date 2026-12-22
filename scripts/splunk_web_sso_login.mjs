// One-time SSO sign-in to Splunk Web on a stack profile that has no local login (such as MDL), saved as a
// Playwright storage state for the screenshot scripts.
// Usage (from the repo root): CAPTURE_STACK=mdl node scripts/splunk_web_sso_login.mjs
//
// Opens your real Google Chrome with its own profile, so SSO and passkeys work and the identity provider
// sees no automation. Sign in in that window; the session is saved once Splunk Web shows an app page.
// Prints no hostnames.
import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(resolve(root, 'apps/hub/package.json'))
const { chromium } = require('@playwright/test')

const stack = process.env.CAPTURE_STACK
if (!stack) throw new Error('Set CAPTURE_STACK, for example CAPTURE_STACK=mdl')
const secrets = resolve(root, `.captures/ce01/stacks/${stack}/secrets`)
const profile = resolve(root, `.captures/ce01/stacks/${stack}/chrome-profile`)
mkdirSync(profile, { recursive: true })
const base = readFileSync(resolve(secrets, 'web_base'), 'utf8').trim()
const host = new URL(base).hostname

const PORT = 9334
const chrome = spawn(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', `${base}/en-US/app/search/search`],
  { stdio: 'ignore' },
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let browser
for (let i = 0; i < 30 && !browser; i++) {
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)
  } catch {
    await sleep(500)
  }
}
if (!browser) {
  chrome.kill()
  throw new Error('Could not attach to Chrome. Quit every Chrome window started by this script and retry.')
}

const context = browser.contexts()[0]
console.log('Sign in to Splunk Web in the Chrome window and approve any MFA prompt (up to 5 minutes)...')

// Signed in = a tab is on the stack's host, past the login and the identity provider's redirect paths.
const onApp = () =>
  context.pages().some((p) => {
    const u = new URL(p.url())
    return u.hostname === host && /^\/[a-z]{2}-[A-Z]{2}\//.test(u.pathname) && !/\/(account|sis)\//.test(u.pathname)
  })
const deadline = Date.now() + 300000
while (!onApp()) {
  if (Date.now() > deadline) {
    chrome.kill()
    throw new Error('Timed out waiting for sign-in')
  }
  await sleep(1000)
}
await sleep(3000)
await context.storageState({ path: resolve(secrets, 'web-state.json') })
chmodSync(resolve(secrets, 'web-state.json'), 0o600)
console.log(`saved .captures/ce01/stacks/${stack}/secrets/web-state.json`)
await browser.close()
chrome.kill()
