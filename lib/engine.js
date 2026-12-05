// The capture ENGINE SEAM - wired. Puppeteer-core drives the PINNED chrome
// exec (never a guessed download). One capture pass = one navigation, one
// render: the element map and the id overlay are collected/injected in the
// SAME page instance before the ONE screenshot, so the map can never drift
// from the pixels it annotates (PRD ruling "one capture, many artifacts").
// A cleaner frame rides opts.noOverlay (the --no-overlay flag, creadev
// issue #18): the map still computes from the same evaluate, the overlay
// layer is never created or appended, and the pixels stay annotation-free.
// The flag serves the CANDIDATE lanes (look/spot). The canon lanes (ratify,
// walk, the MCP lane) reach the same mode through the route row's
// `overlay: clean` key (eyestruct#78) - a committed decision that travels
// with the baseline, so a clean canon and its candidate are always cut the
// same way. Absent the key, every lane keeps the annotated default, which
// is why existing canon stays byte-identical.
//
// Exec resolution order (first hit wins, else MISSING_PINNED_BROWSER):
//   1. --browser-exec <path-or-home-rel>  (flag value)
//   2. EYESTRUCT_BROWSER                  (env override)
//   3. pin.browser-exec                   (manifest pin; ~ expands)
//   4. pin.browser-bundle                 (the checksummed vendored bundle -
//                                          beats the machine's cache and the
//                                          refusal; captures run OFFLINE)
//   5. the puppeteer cache this machine already fetched (~/.cache/puppeteer)
//
// Failures are named reason-codes, never stack traces.
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { fail } = require('./reasons')
const bundle = require('./bundle')
const { makeInjectable } = require('./overlay')

function findExec({ argv, pin }) {
  const flagIdx = argv.indexOf('--browser-exec')
  const explicit =
    (flagIdx !== -1 && argv[flagIdx + 1]) ||
    readEnvBrowser() ||
    (pin && pin['browser-exec'])
  if (explicit) {
    const resolved = explicit.startsWith('~')
      ? path.join(os.homedir(), explicit.slice(1))
      : explicit
    if (!fs.existsSync(resolved)) fail('MISSING_PINNED_BROWSER', `browser exec not found: ${resolved}`)
    // A committed pin is reviewed input, but it must still name a real
    // executable file: a directory or a non-executable path is a named
    // refusal here, never a launcher error later.
    let st = null
    try { st = fs.statSync(resolved) } catch { st = null }
    if (!st || !st.isFile()) fail('MISSING_PINNED_BROWSER', `browser exec is not a file: ${resolved}`)
    try { fs.accessSync(resolved, fs.constants.X_OK) } catch { fail('MISSING_PINNED_BROWSER', `browser exec is not executable: ${resolved}`) }
    return resolved
  }
  // The vendored checksummed bundle (issue #4): pin.browser-bundle beats
  // the machine's puppeteer cache and the refusal, so captures run
  // OFFLINE inside the pin. execForPin verifies the integrity marker
  // against the recording; presence alone never earns trust.
  const bundleExec = bundle.execForPin(pin)
  if (bundleExec) return bundleExec
  // Cache discovery: the ui:browsers pattern (~/.cache/puppeteer/chrome/...)
  const cacheRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
  let dirs = []
  try {
    dirs = fs.readdirSync(cacheRoot).sort()
  } catch {
    fail('MISSING_PINNED_BROWSER', `no --browser-exec, EYESTRUCT_BROWSER, pin.browser-exec, and no puppeteer cache at ${cacheRoot}`)
  }
  for (const dir of dirs.reverse()) { // newest version first
    for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const p = path.join(cacheRoot, dir, rel)
      if (fs.existsSync(p)) return p
    }
  }
  fail('MISSING_PINNED_BROWSER', 'puppeteer cache has no usable chrome exec')
}

function readEnvBrowser() {
  // Read dynamically (no static destructuring) so presence, not a baked-in
  // import, decides behavior.
  return (typeof process !== 'undefined' && process.env && process.env.EYESTRUCT_BROWSER) || null
}

function parseViewport(viewport) {
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(viewport || '')
  if (!m) fail('BAD_VIEWPORT', `viewport must be WxH, got "${String(viewport)}"`)
  const w = Number(m[1])
  const h = Number(m[2])
  if (w < 240 || h < 200 || w > 4096 || h > 4096) {
    fail('BAD_VIEWPORT', `viewport out of sane range 240..4096: ${w}x${h}`)
  }
  return { width: w, height: h }
}

/**
 * capture({ url, argv, pin, viewport, theme, region, noOverlay, format,
 *           quality, fullPage }) ->
 *   { png: Buffer, map: [{id, tag, role, rect}], overlayCount, version, exec }
 * map + overlay derive from ONE evaluate on the overlaid DOM (overlay layer
 * is position:fixed, pointer-events:none - layout is untouched, so the pixel
 * evidence and the map come from the same render). With noOverlay the map
 * still computes from that same evaluate; overlayCount is 0 and the PNG is
 * annotation-free (the clean-capture mode, creadev #18). Output format rides
 * opts.format ('webp' with opts.quality, creadev #20 - png stays the default
 * and canon never sets it); full document height rides opts.fullPage
 * (creadev #19 - width stays the viewport's, the in-view map filter lifts so
 * the map covers the document, and fullPage + region refuse rather than
 * compose). The buffer field stays named `png` for the frozen consumer
 * shape; its magic bytes say which format actually painted it.
 *
 * The capture-parameter jail sits BEFORE findExec on purpose: a bad format,
 * a quality on png, or fullPage+region refuses by name without demanding a
 * pinned browser - the same ordering the diff-baseline confinement chose.
 */
function validateCaptureOutput(opts) {
  const format = opts.format == null ? 'png' : opts.format
  if (format !== 'png' && format !== 'webp') {
    fail('BAD_FLAG_VALUE', `output format must be png|webp, got "${String(format)}"`)
  }
  if (opts.quality != null) {
    if (format === 'png') fail('BAD_FLAG_VALUE', `quality only means something to webp - take format webp with it, or drop it (got quality "${String(opts.quality)}" against "${format}")`)
    const n = Number(opts.quality)
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      fail('BAD_FLAG_VALUE', `quality must be an integer 1-100, got "${String(opts.quality)}"`)
    }
  }
  if (opts.fullPage && opts.region) {
    fail('BAD_FLAG_VALUE', 'full-page and region cannot compose - a full document has no region to clip')
  }
  // Stated-empty values refuse here (the shared flag reader resolves them
  // truthfully): `--theme=` / `--region=` used to land as falsy blanks the
  // engine silently answered with its default - an accepted spelling that
  // did nothing, the same lie the UNKNOWN_FLAG round killed. The jail must
  // fire BEFORE findExec, like every other capture-parameter refusal.
  if (opts.region != null && String(opts.region).trim() === '') {
    fail('BAD_FLAG_VALUE', 'region is stated but carries an empty value - give it a selector or drop the flag')
  }
  if (opts.theme != null && String(opts.theme).trim() === '') {
    fail('BAD_FLAG_VALUE', 'theme is stated but carries an empty value - give it dark|light or drop the flag')
  }
  return format
}

/**
 * The shared capture body: settle (opt-in), ONE evaluate that measures and
 * draws the overlay, then ONE screenshot. URL mode and session mode call the
 * same function, so the map can never describe a different render than the
 * pixels.
 */
async function measureAndShoot(page, opts, format) {
  // Opt-in lazy-load settle (issue #27): a page that never scrolls never
  // fetches its `loading="lazy"` images, so a below-fold capture returns
  // blank pixels at any frame extent. This pass walks the document to the
  // bottom (triggering IntersectionObserver + lazy fetches), waits for the
  // images to decode (bounded), then returns to the top so region rects and
  // the full-page frame are measured from the same scroll origin. It is
  // INSTANCE-LANE ONLY (look/spot): the canon lane is viewport-only by
  // design and keeps its fixed-height byte contract.
  let lazyPending = 0
  if (opts.settle) {
    lazyPending = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const doc = document.documentElement
      const step = Math.max(200, Math.floor(window.innerHeight * 0.8))
      for (let y = 0; y <= doc.scrollHeight; y += step) {
        window.scrollTo(0, y)
        await sleep(60)
      }
      window.scrollTo(0, doc.scrollHeight)
      // Wait for lazy images to load, bounded so a genuinely-broken image
      // cannot hang the look forever. decode() rejects on a failed fetch;
      // the timeout is the honest ceiling either way.
      const imgs = [...document.images]
      await Promise.race([
        Promise.all(imgs.map((im) => im.decode().catch(() => {}))),
        sleep(2500),
      ])
      window.scrollTo(0, 0)
      await sleep(60)
      return imgs.filter((im) => !(im.complete && im.naturalWidth > 0)).length
    })
  }

  // ONE evaluate: measure every [id] element, draw the overlay layer, and
  // return the map the overlay was drawn from. No second render, ever.
  // With a region, the map/overlay cover ONLY elements intersecting the
  // region rect (the cheap layer: one region, one question).
  const { map, count, regionRect, chips } = await page.evaluate(makeInjectable((labelLimit, regionSel, clean, fullPage) => {
    const doc = document.documentElement
    // Clean-capture mode (noOverlay): the map still measures the real
    // markup - the [id] elements list below carries no overlay dependence
    // - but the overlay layer is never created, drawn, or appended, so
    // the ONE screenshot that follows is annotation-free.
    const overlay = clean ? null : document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    if (overlay) {
      overlay.id = 'eyestruct-overlay'
      overlay.setAttribute('style', 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483647')
    }
    let all = []
    for (const el of document.querySelectorAll('[id]:not(#eyestruct-overlay)')) {
      const r = el.getBoundingClientRect()
      if (!r.width && !r.height) continue
      all.push({
        id: el.id,
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || null,
        rect: {
          x: Math.round(r.left + (doc.scrollLeft || 0)),
          y: Math.round(r.top + (doc.scrollTop || 0)),
          w: Math.round(r.width),
          h: Math.round(r.height),
        },
        inViewX: r.left + r.width > 0 && r.left < window.innerWidth,
        inViewY: r.top + r.height > 0 && r.top < window.innerHeight,
      })
    }
    let region = null
    if (regionSel) {
      const target = document.querySelector(regionSel)
      if (!target) return { map: [], count: 0, region: null, regionMatched: false }
      const tr = target.getBoundingClientRect()
      region = {
        x: Math.max(0, Math.round(tr.left)),
        y: Math.max(0, Math.round(tr.top)),
        width: Math.round(tr.width),
        height: Math.round(tr.height),
      }
      all = all.filter((e) => {
        const r = e.rect
        const overlapX = Math.min(r.x + r.w, region.x + region.width) > Math.max(r.x, region.x)
        const overlapY = Math.min(r.y + r.h, region.y + region.height) > Math.max(r.y, region.y)
        return overlapX && overlapY
      })
    }
    // Full-page mode lifts the in-view filter: a full document maps every
    // visible [id] element (the 400-draw flood guard still caps the
    // overlay), so the map and the pixels can never cover different
    // fractions of the document (creadev #19's own consideration).
    let out = all
    if (!fullPage) {
      out = all
        .filter((e) => { e.inView = e.inViewX && e.inViewY; return e.inView })
        .map(({ inViewX, inViewY, ...rest }) => rest)
    } else {
      out = all.map(({ inViewX, inViewY, ...rest }) => rest)
    }
    if (!overlay) return { map: out, count: 0, regionRect: region }
    let chips = 0
    for (const e of out) {
      const box = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
      box.setAttribute('x', e.rect.x)
      box.setAttribute('y', e.rect.y)
      box.setAttribute('width', e.rect.w)
      box.setAttribute('height', e.rect.h)
      box.setAttribute('fill', 'none')
      box.setAttribute('stroke', '#ff2f6d')
      box.setAttribute('stroke-width', '2')
      overlay.appendChild(box)
      // The id label rides a filled chip, never bare body-colored text
      // (eyestruct#52): a #root-sized element put a plain pink "#root" at
      // the page's top-left that a vision reader mistook for rendered
      // content. The chip's own background makes it read as an overlay,
      // not as the page. Geometry is monospace-estimated (no getBBox in
      // the fixed overlay layer) and clamped so a long id cannot run off
      // the chip.
      const text = '#' + String(e.id).slice(0, 24)
      const { chipW, chipH, textX, textY } = chipGeometry(text, labelLimit)
      const chip = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
      chip.setAttribute('x', e.rect.x)
      chip.setAttribute('y', e.rect.y)
      chip.setAttribute('width', chipW)
      chip.setAttribute('height', chipH)
      chip.setAttribute('rx', '3')
      chip.setAttribute('fill', '#ff2f6d')
      overlay.appendChild(chip)
      chips++
      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text')
      label.setAttribute('x', e.rect.x + textX)
      label.setAttribute('y', e.rect.y + textY)
      label.setAttribute('fill', '#ffffff')
      label.setAttribute('font-size', String(labelLimit))
      label.setAttribute('font-weight', 'bold')
      label.setAttribute('font-family', 'monospace')
      label.textContent = text
      overlay.appendChild(label)
      if (overlay.children.length > 600) break // context flood guard (box+chip+label per element, same ~200-element cap)
    }
    document.body.appendChild(overlay)
    return { map: out, count: out.length, regionRect: region, chips }
  }), 11, opts.region || null, opts.noOverlay === true, opts.fullPage === true)

  const shotOpts = { type: format }
  if (format === 'webp' && opts.quality != null) shotOpts.quality = Number(opts.quality)
  if (opts.fullPage) shotOpts.fullPage = true
  if (opts.region) {
    if (!regionRect) fail('CROP_TARGET_MISSING', `--region selector matched nothing: ${opts.region}`)
    shotOpts.clip = regionRect
  }
  const png = await page.screenshot(shotOpts)
  return { png, map, overlayCount: count, overlayChips: chips || 0, lazyPending }
}

function loadPuppeteer() {
  try {
    return require('puppeteer-core')
  } catch (err) {
    fail('MISSING_PINNED_BROWSER', `puppeteer-core not loadable (${err.message})`)
  }
}

/**
 * Session mode: CONNECT to a browser that is already running and capture the
 * page as it is now. No launch, no navigation, no close - the host's session
 * is borrowed for one frame and handed back. The map + screenshot still come
 * from the same one-evaluate body URL mode uses (measureAndShoot), and the
 * overlay is removed afterwards so a live page is left as it was found.
 */
async function captureSession(opts, format) {
  // A live session already carries its own authentication; sending headers
  // would be a flag that does nothing (the UNKNOWN_FLAG class by another
  // name), so it refuses by name before connecting.
  if (opts.headers || opts.cookie) {
    fail('BAD_FLAG_VALUE', 'a live session is already authenticated - drop --headers/--cookie (they apply to a launched capture, not a connected page)')
  }
  const theme = opts.theme === 'dark' ? 'dark' : opts.theme === 'light' ? 'light' : null
  if (opts.theme && !theme) fail('BAD_THEME', `theme must be dark|light, got "${opts.theme}"`)
  if (opts.region && opts.region.trim().length > 500) {
    fail('CROP_TOO_BIG', 'region selector over limit; the cheap layer is one element, not a novel')
  }
  const puppeteer = loadPuppeteer()
  const endpoint = String(opts.session)
  let browser
  try {
    browser = await puppeteer.connect(
      /^https?:\/\//.test(endpoint) ? { browserURL: endpoint } : { browserWSEndpoint: endpoint }
    )
  } catch (err) {
    const detail = String((err && err.message) || err).split('\n')[0]
    fail('SESSION_UNREACHABLE', `could not connect to ${endpoint}: ${detail}`)
  }
  let page = null
  try {
    // A browser always carries internal tabs (about:blank, chrome://new-tab);
    // they are not capture targets. Only a real http(s)/file page can be.
    const pages = (await browser.pages()).filter((p) => /^(https?|file):/.test(String(p.url())))
    const target = opts.sessionTarget ? String(opts.sessionTarget) : null
    page = target ? pages.find((p) => String(p.url()).includes(target)) : pages[0]
    if (!page) {
      fail('SESSION_NO_PAGE', target ? `no open page URL contains "${target}"` : 'the session has no http(s) or file:// page to capture')
    }
    // An absent --viewport keeps the session's own size; a stated one is
    // applied (a flag that does nothing is a lie) and the receipt reports
    // whichever frame was actually captured.
    let viewport
    if (opts.viewport) {
      viewport = parseViewport(opts.viewport)
      await page.setViewport(viewport)
    } else {
      const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
      viewport = { width: Number(size.width) || 0, height: Number(size.height) || 0 }
    }
    if (theme) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }])
    const shot = await measureAndShoot(page, opts, format)
    let version = null
    try {
      version = await browser.version()
    } catch {}
    return { ...shot, version, exec: 'session', url: page.url(), viewport: viewport.width + 'x' + viewport.height, authHeaders: 0, headless: null }
  } finally {
    if (page) {
      try {
        await page.evaluate(() => {
          const o = document.getElementById('eyestruct-overlay')
          if (o) o.remove()
        })
      } catch {}
    }
    try { await browser.disconnect() } catch {}
  }
}

async function capture(opts) {
  const format = validateCaptureOutput(opts)
  // A session is a different lifecycle: connect instead of launch, so the
  // capture-parameter jail above still runs first, then the session path
  // owns everything else (no findExec, no pin, no close).
  if (opts.session) return captureSession(opts, format)
  // Auth material is resolved BEFORE findExec: a malformed header file must
  // refuse by name without demanding a pinned browser (the same jail-before-
  // exec order the output flags already follow), and a throw here must never
  // be masked by the launch try/catch below.
  const authPairs = require('./auth').resolveAuth({ headerFile: opts.headers, cookie: opts.cookie, cwd: opts.cwd })
  const execPath = findExec({ argv: opts.argv || [], pin: opts.pin })
  const view = parseViewport(opts.viewport || '1280x800')
  const theme = opts.theme === 'dark' ? 'dark' : opts.theme === 'light' ? 'light' : null
  if (opts.theme && !theme) fail('BAD_THEME', `theme must be dark|light, got "${opts.theme}"`)
  if (opts.region && opts.region.trim().length > 500) {
    fail('CROP_TOO_BIG', 'region selector over limit; the cheap layer is one element, not a novel')
  }

  const puppeteer = loadPuppeteer()

  // The headless mode follows the binary (chrome-headless-shell wants
  // 'shell'), and the capture retries ONCE with the other mode - a frame
  // detach is the one failure a flip can fix (eyestruct#53). The browser's
  // stderr is kept so a failure can carry it.
  const primary = headlessModeFor(execPath)
  const stderr = []
  const attempt = async (headless) => {
    let browser
    try {
      browser = await launchWithSandboxPolicy(puppeteer, execPath, headless, stderr)
      const page = await browser.newPage()
      await page.setViewport(view)
      // Authenticated capture (eyestruct#54): the instance lane may send the
      // headers a signed-in browser would. Set BEFORE the first navigation, so
      // the very first request already carries the session; the canon lane
      // never states these flags, so a baseline can never carry a secret. Only
      // the COUNT travels outward - a value never reaches a log or a --json
      // view.
      if (authPairs.length) await page.setExtraHTTPHeaders(require('./auth').headerObject(authPairs))
      if (theme) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }])
      }
      await page.goto(opts.url, { waitUntil: ['load', 'networkidle2'], timeout: 30000 })
      // SPA settle: 'load' fires before React mounts, so a page that renders
      // client-side would be captured as an empty shell. A short fixed settle
      // keeps process-per-look honest (one short invocation, ~1s extra).
      await new Promise((resolve) => setTimeout(resolve, 900))

      const shot = await measureAndShoot(page, opts, format)
      let version = null
      try {
        version = await browser.version()
      } catch {}
      await browser.close()
      return { ...shot, version, exec: execPath, authHeaders: authPairs.length, headless }
    } catch (err) {
      if (browser) {
        try { await browser.close() } catch {}
      }
      throw err
    }
  }

  // Try the mode the binary wants; retry ONCE with the other only when the
  // failure was a frame detach (the one class a mode flip addresses) - a real
  // refusal (bad selector, blank frame) must never be retried into a lie.
  const modes = captureModes(primary)
  let lastErr = null
  for (let i = 0; i < modes.length; i++) {
    try {
      return await attempt(modes[i])
    } catch (err) {
      // A named refusal from inside the attempt (CROP_TARGET_MISSING, ...) is
      // already the honest answer - never retry it and never re-wrap it as a
      // generic CAPTURE_BLOCKED.
      if (err && err.code) throw err
      lastErr = err
      const more = i < modes.length - 1 && isDetachedFrameError(err)
      if (!more) break
    }
  }
  fail('CAPTURE_BLOCKED', describeCaptureFailure(lastErr, execPath, stderr.join('').trim().split('\n').slice(-3).join('\n')))
}

module.exports = { capture, findExec, parseViewport, launchAttempts, headlessModeFor, captureModes, isDetachedFrameError, describeCaptureFailure }

/**
 * chrome-headless-shell is puppeteer's OLD-headless binary: it is driven with
 * `headless: 'shell'`. Full chrome is driven with `headless: true` (the new
 * headless). Passing `headless: true` to chrome-headless-shell is the
 * "Navigating frame was detached" handshake mismatch eyestruct#53 hit - the
 * old-headless protocol tears the frame down under the new-headless driver, so
 * every capture died. The mode is chosen from the binary name, so a machine
 * that pinned headless-shell captures instead of only failing.
 */
function headlessModeFor(execPath) {
  return /chrome-headless-shell/.test(path.basename(String(execPath))) ? 'shell' : true
}

/**
 * The modes to try, in order: the one the binary wants, then the other ONCE (a
 * frame detach is the one failure a mode flip can fix). Pure and exported, so
 * the retry policy is a test, not a hope.
 */
function captureModes(primary) {
  return primary === 'shell' ? ['shell', true] : [true, 'shell']
}

/** A frame detach is the one failure a headless-mode flip can address. */
function isDetachedFrameError(err) {
  return /navigating frame was detached|detached from target|frame was detached|target closed/i.test(String((err && err.message) || err))
}

/**
 * The CAPTURE_BLOCKED detail: the browser's own message, the binary that
 * failed, the likely detach cause when that is what happened, and the tail of
 * the browser's stderr (a missing font/lib or a segfault is diagnosable here
 * instead of only by poking chrome directly - eyestruct#53).
 */
function describeCaptureFailure(err, execPath, stderrTail) {
  const msg = String((err && err.message) || err)
  const bin = path.basename(String(execPath || 'chrome'))
  const parts = [`${bin}: ${msg}`]
  if (isDetachedFrameError(err)) {
    parts.push('the frame was torn down before capture - chrome-headless-shell is the usual cause; install full chrome (puppeteer browsers install chrome) and point --browser-exec at it')
  }
  if (stderrTail) parts.push(`browser stderr: ${stderrTail.replace(/\s*\n\s*/g, ' | ')}`)
  return parts.join(' - ')
}

/**
 * The sandbox ruling: root keeps --no-sandbox (chrome refuses its own
 * sandbox there anyway); non-root tries WITHOUT the flag first so chrome's
 * own sandbox stays live, and retries ONCE with the flag for containers
 * without namespaces - a world where the fallback silently became the
 * default is what the flag-culture calls a silent downgrade, so the
 * attempts are an exported, testable policy.
 */
function launchAttempts(isRoot) {
  return isRoot ? [true] : [false, true]
}

async function launchWithSandboxPolicy(puppeteer, execPath, headless, stderrSink) {
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0
  const commonArgs = [
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
  ]
  let launchError = null
  for (const noSandbox of launchAttempts(isRoot)) {
    try {
      const browser = await puppeteer.launch({
        executablePath: execPath,
        headless: headless === undefined ? true : headless,
        args: noSandbox ? commonArgs.concat(['--no-sandbox']) : commonArgs,
      })
      // Keep the browser's own stderr (a missing font/lib or a segfault is
      // diagnosable from it) so CAPTURE_BLOCKED can carry it instead of a
      // generic footer (eyestruct#53). process() is absent on some transports
      // - never let diagnostics break a working capture.
      try {
        const proc = typeof browser.process === 'function' ? browser.process() : null
        if (proc && proc.stderr && stderrSink) proc.stderr.on('data', (d) => stderrSink.push(String(d)))
      } catch {}
      return browser
    } catch (err) {
      launchError = err
    }
  }
  throw launchError || new Error('puppeteer.launch returned no browser')
}
