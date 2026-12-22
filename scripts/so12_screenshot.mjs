// Captures the deployed SO-12 dashboard for the Splunk Web pane (viewport only, no browser chrome).
// Usage (from apps/hub): CAPTURE_STACK=mdl node ../../scripts/so12_screenshot.mjs [dashboard]
// Needs a fresh session from scripts/splunk_web_sso_login.mjs. Prints no hostnames.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(resolve(root, 'apps/hub/package.json'))
const { chromium } = require('@playwright/test')

const stack = process.env.CAPTURE_STACK ?? 'mdl'
const name = process.argv[2] ?? 'demo_fraud_investigation'
const secrets = resolve(root, `.captures/ce01/stacks/${stack}/secrets`)
const base = readFileSync(resolve(secrets, 'web_base'), 'utf8').trim()
const out = resolve(root, 'scenarios/so-12-fraud-ato-investigation/artifacts/dashboard.png')

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' })
const context = await browser.newContext({
  storageState: resolve(secrets, 'web-state.json'),
  viewport: { width: 1440, height: 1220 },
  deviceScaleFactor: 1.5,
  ignoreHTTPSErrors: true,
  colorScheme: 'dark',
})
const page = await context.newPage()
await page.goto(`${base}/en-US/app/search/${name}`, { waitUntil: 'commit', timeout: 90000 })
await page.waitForLoadState('load', { timeout: 120000 }).catch(() => {})
await page.waitForTimeout(3000)
if (!new URL(page.url()).pathname.includes(`/app/search/${name}`)) {
  throw new Error('Splunk Web session expired; rerun splunk_web_sso_login.mjs')
}

const panels = page.locator('[aria-label^="Visualization "]')
await panels.first().waitFor({ timeout: 180000 })
// The stack loads slowly: every panel needs data text beyond its title, and none may show an error.
await page.waitForFunction(
  () => {
    const els = [...document.querySelectorAll('[aria-label^="Visualization "]')]
    return els.length >= 4 && els.every((e) => e.innerText.trim().length > 40 && !/risky|error/i.test(e.innerText))
  },
  null,
  { timeout: 300000, polling: 5000 },
)
await page.waitForTimeout(4000)
const labels = await panels.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
await page.mouse.move(0, 0)
// The Cloud Control and Splunk Cloud headers show the stack host and the signed-in user, so crop below them.
const top = 146
await page.screenshot({ path: out, clip: { x: 0, y: top, width: 1440, height: 1220 - top } })
console.log(`saved ${out.replace(root + '/', '')} · ${labels.length} panels: ${labels.join(', ')}`)
await browser.close()
