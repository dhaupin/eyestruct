'use strict'

// tests/session-spot.test.js - the live-session capture lane (eyestruct#121).
//
// `spot --session <ws-endpoint>` CONNECTS to a browser that is already
// running and captures the page as it is now: no launch, no navigation, no
// close. The browser-free cases (flag jail, auth refusal, dead endpoint) run
// everywhere; the real-session cases run where a chrome exists and skip with
// the reason otherwise (the eye-spa-dist dogfood pattern).
//
// The load-bearing assertion is the MUTATION: the page is changed from the
// outside after load, and the capture must see the mutated state. A capture
// that navigated would reload the page and lose window.__mutations - so the
// flag surviving the capture is the proof that no navigation happened.

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')

const REPO = path.resolve(__dirname, '..')
const BIN = path.join(REPO, 'bin', 'eyestruct.js')
const reasons = require('../lib/reasons')
const { TOOLS } = require('../lib/mcp')
const bin = fs.readFileSync(BIN, 'utf8')

function run(args, cwd) {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, stdout, stderr: '' }
  } catch (err) {
    return { code: err.status, stdout: String(err.stdout || ''), stderr: String(err.stderr || '') }
  }
}

function eyesHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyestruct-session-'))
  run(['init'], dir)
  return dir
}

function chromePath() {
  if (process.env.EYESTRUCT_BROWSER && fs.existsSync(process.env.EYESTRUCT_BROWSER)) return process.env.EYESTRUCT_BROWSER
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']) {
    if (fs.existsSync(p)) return p
  }
  const cache = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
  try {
    for (const dir of fs.readdirSync(cache).sort().reverse()) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = path.join(cache, dir, rel)
        if (fs.existsSync(p)) return p
      }
    }
  } catch {}
  return null
}

const CHROME = chromePath()
// The engine is CommonJS and loads puppeteer-core with require(); that works
// on node >= 20.19 (require(ESM)). On an older floor it refuses by name, so
// the live cases skip there with the reason rather than pretending.
let PUPPETEER_OK = false
try { require('puppeteer-core'); PUPPETEER_OK = true } catch {}
const liveSkip = !CHROME
  ? 'no chrome on this machine - set EYESTRUCT_BROWSER to run the live-session cases'
  : (!PUPPETEER_OK ? 'puppeteer-core is ESM-only and this node cannot require() it (needs >= 20.19); the CJS engine refuses it the same way' : false)

function launch(dir) {
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', '--user-data-dir=' + path.join(dir, 'profile'),
  ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
  return new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => reject(new Error('chrome never printed its DevTools endpoint: ' + buf)), 30000)
    chrome.stderr.on('data', (d) => {
      buf += String(d)
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf)
      if (m) {
        clearTimeout(timer)
        resolve({ chrome, ws: m[1] })
      }
    })
    chrome.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error('chrome exited before its DevTools endpoint (code ' + code + ')'))
    })
  })
}

function puppeteer() {
  return require('puppeteer-core')
}

// Chrome's renderer/zygote children outlive the parent and keep writing the
// profile; kill the whole group (detached launch) and wait, then retry the
// rmdir. Cleanup is best-effort: a temp dir must never turn a green assertion
// red.
function killChrome(chrome) {
  return new Promise((resolve) => {
    if (!chrome || chrome.exitCode !== null) return resolve()
    const done = () => resolve()
    chrome.once('exit', done)
    try { process.kill(-chrome.pid, 'SIGKILL') } catch { try { chrome.kill('SIGKILL') } catch {} }
    setTimeout(done, 5000)
  })
}

function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }) } catch {}
}

test('session flags are on the spot allowlist and the MCP schema', () => {
  assert.ok(/'--session'/.test(bin.match(/spot: \[[^\]]*\]/)[0]), 'spot must allow --session')
  assert.ok(/'--session-target'/.test(bin.match(/spot: \[[^\]]*\]/)[0]), 'spot must allow --session-target')
  const spot = TOOLS.find((t) => t.name === 'spot')
  assert.ok(spot.inputSchema.properties.session, 'the spot tool must carry session')
  assert.ok(spot.inputSchema.properties.session_target, 'the spot tool must carry session_target')
  assert.ok(spot.inputSchema.anyOf, 'spot must accept url OR session, not demand both')
})

test('session refusals: a target without a session, and auth flags on a live session', () => {
  const dir = eyesHome()
  try {
    const t = run(['spot', '--session-target', 'x'], dir)
    assert.equal(t.code, 1)
    assert.match(t.stderr, /BAD_FLAG_VALUE/)
    assert.match(t.stderr, /--session-target needs --session/)

    const a = run(['spot', '--session', 'ws://127.0.0.1:1', '--headers', 'x.txt'], dir)
    assert.equal(a.code, 1)
    assert.match(a.stderr, /already authenticated/)

    const bad = run(['spot', '--session', 'ws://127.0.0.1:1', '--format', 'jpeg'], dir)
    assert.equal(bad.code, 1)
    assert.match(bad.stderr, /BAD_FLAG_VALUE/, 'the capture jail must fire before the connect')
  } finally {
    cleanup(dir)
  }
})

test('session refusals: a dead endpoint is SESSION_UNREACHABLE at exit 2', { skip: PUPPETEER_OK ? false : 'puppeteer-core is not require()-able on this node' }, () => {
  const dir = eyesHome()
  try {
    const dead = run(['spot', '--session', 'ws://127.0.0.1:1', '--json'], dir)
    assert.equal(dead.code, 2, 'a dead endpoint is a setup/capability failure')
    assert.match(dead.stderr, /SESSION_UNREACHABLE/)
    assert.match(dead.stderr, /could not connect to ws:\/\/127\.0\.0\.1:1/)
  } finally {
    cleanup(dir)
  }
})

test('live session: the capture sees a mutation made after load, and the page is not navigated', { skip: liveSkip }, async () => {
  const dir = eyesHome()
  let chrome = null
  let browser = null
  try {
    const page = path.join(dir, 'page.html')
    fs.writeFileSync(page, `<!doctype html><html><body style="margin:0;background:#fff">
<div id="state" style="font:32px monospace;padding:24px">BEFORE</div>
<script>
  setTimeout(function () {
    document.getElementById('state').textContent = 'AFTER-MUTATION'
    window.__mutations = 1
  }, 300)
</script>
</body></html>`)
    const launched = await launch(dir)
    chrome = launched.chrome
    browser = await puppeteer().connect({ browserWSEndpoint: launched.ws })
    const live = await browser.newPage()
    await live.goto('file://' + page)
    await live.waitForFunction('window.__mutations === 1', { timeout: 15000 })

    const out = run(['spot', '--session', launched.ws, '--json'], dir)
    assert.equal(out.code, 0, out.stderr)
    const view = JSON.parse(out.stdout)
    assert.equal(view.exec, 'session')
    assert.equal(view.session, true)
    assert.equal(view.url, 'file://' + page)
    assert.ok(view.bytes >= 1024, 'a real frame, not a blank one')
    assert.ok(view.elementsMapped >= 1, 'the map covers the live DOM')
    assert.match(view.viewport, /^\d+x\d+$/)

    const after = await live.evaluate(() => ({
      mutations: window.__mutations,
      text: document.getElementById('state').textContent,
      overlay: !!document.getElementById('eyestruct-overlay'),
      url: location.href,
    }))
    assert.equal(after.url, 'file://' + page, 'the capture must not navigate the live page')
    assert.equal(after.mutations, 1, 'a navigation would have reset the mutation flag')
    assert.equal(after.text, 'AFTER-MUTATION')
    assert.equal(after.overlay, false, 'the overlay must be removed from the live page')
  } finally {
    if (browser) { try { browser.disconnect() } catch {} }
    await killChrome(chrome)
    cleanup(dir)
  }
})

test('live session: --session-target picks the tab, and no match refuses by name', { skip: liveSkip }, async () => {
  const dir = eyesHome()
  let chrome = null
  let browser = null
  try {
    fs.writeFileSync(path.join(dir, 'one.html'), '<!doctype html><body><div id="one">ONE</div></body>')
    fs.writeFileSync(path.join(dir, 'two.html'), '<!doctype html><body><div id="two">TWO</div></body>')
    const launched = await launch(dir)
    chrome = launched.chrome
    browser = await puppeteer().connect({ browserWSEndpoint: launched.ws })
    const one = await browser.newPage()
    await one.goto('file://' + path.join(dir, 'one.html'))
    const two = await browser.newPage()
    await two.goto('file://' + path.join(dir, 'two.html'))

    const out = run(['spot', '--session', launched.ws, '--session-target', 'two.html', '--json'], dir)
    assert.equal(out.code, 0, out.stderr)
    const view = JSON.parse(out.stdout)
    assert.equal(view.url, 'file://' + path.join(dir, 'two.html'), 'the target must pick the second tab')
    assert.equal(view.elementsMapped, 1)

    const miss = run(['spot', '--session', launched.ws, '--session-target', 'nope.html'], dir)
    assert.equal(miss.code, 1)
    assert.match(miss.stderr, /SESSION_NO_PAGE/)
    assert.match(miss.stderr, /nope\.html/)
  } finally {
    if (browser) { try { browser.disconnect() } catch {} }
    await killChrome(chrome)
    cleanup(dir)
  }
})

test('live session: a browser with no page refuses SESSION_NO_PAGE', { skip: liveSkip }, async () => {
  const dir = eyesHome()
  let chrome = null
  try {
    const launched = await launch(dir)
    chrome = launched.chrome
    const res = run(['spot', '--session', launched.ws], dir)
    assert.equal(res.code, 1)
    assert.match(res.stderr, /SESSION_NO_PAGE/)
    assert.equal(reasons.CODES.SESSION_NO_PAGE, 1)
  } finally {
    await killChrome(chrome)
    cleanup(dir)
  }
})
