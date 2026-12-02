// labs/.eyes/manifest.yml - the pin + route matrix. Strict subset of YAML that
// this module writes and reads, so the file stays hand-editable and the
// parser stays deterministic (no schema drift from a third-party YAML lib):
//
//   pin:
//     browser-image: ghcr.io/fleet/pinned-chromium:2026-10
//     renderer: resvg@2.6.2
//   routes:
//     - path: /          view: desktop-1280  theme: dark  viewport: 1280x800
//     - path: /settings  view: desktop-1280  theme: light viewport: 1280x800
//
// Reads: manifest missing -> MISSING_MANIFEST (exit 2); shape wrong ->
// MANIFEST_CORRUPT (exit 2). Captures MUST read the pin and refuse on a pin
// other than the baseline (PIN_MISMATCH, exit 1).

'use strict'

const fs = require('fs')
const path = require('path')
const { fail } = require('./reasons')

function manifestPath(cwd, flags) {
  return path.resolve(cwd, flags.manifest || 'labs/.eyes/manifest.yml')
}

function parsePin(text) {
  const pin = {}
  const m = text.match(/^pin:\s*\n((?:\s{2}.+\n?)+)?/m)
  if (m && m[1]) {
    for (const line of m[1].split('\n')) {
      if (!line.trim()) continue
      const kv = line.trim().match(/^([\w-]+):\s*(.+)$/)
      if (!kv) fail('MANIFEST_CORRUPT', `pin row not key: value -> "${line.trim()}"`)
      pin[kv[1]] = kv[2].trim()
    }
  }
  if (!pin['browser-image']) fail('MANIFEST_CORRUPT', 'pin.browser-image is required')
  if (!pin.renderer) fail('MANIFEST_CORRUPT', 'pin.renderer is required')
  return pin
}

function parseRoutes(text) {
  const routes = []
  const idx = text.search(/^routes:/m)
  if (idx === -1) return routes
  const body = text.slice(idx)
  for (const line of body.split('\n').slice(1)) {
    if (!line.trim() || line.startsWith('routes:')) continue
    if (!/^\s{2}-\s/.test(line)) break // first non-route row ends the list
    // Scan key: value pairs directly; spacing is cosmetic, not syntax.
    // (A 2+-space split once made 'theme: light viewport: 1024x768'
    // unreadable when columns happened to be one space apart.)
    const row = {}
    for (const kv of line.trim().slice(2).matchAll(/([\w-]+):\s*(\S+)/g)) {
      row[kv[1]] = kv[2]
    }
    if (!row.path || !row.view || !row.theme || !row.viewport) {
      fail('MANIFEST_CORRUPT', `route row needs path/view/theme/viewport -> "${line.trim()}"`)
    }
    // The slot jail (2026-11-01): a `slot:` value becomes part of a FILE
    // name in the candidates dir and a CANON slot key, so anything with
    // pathometas (/, .., separators) is a shape violation, not a name -
    // the parser refuses it before any writer can act on it. Page names
    // only: [word characters and dashes].
    if (row.slot && !/^[\w-]+$/.test(row.slot)) {
      fail('MANIFEST_CORRUPT', `route row slot must be a page name ([word chars and dashes]) -> "${row.slot}"`)
    }
    // The same jail for view: and theme: (the walk-name traversal round,
    // 2026-11-05): both are interpolated into the candidate FILE name
    // (walk.candidateName -> `walk__<slug>_<view>_<theme>.png`) and the canon
    // slot DIR (ratify.slotDir -> `<slug>/<view>`), so `view: ../../x` writes
    // a capture outside labs/.eyes-candidates/ and a ratify baseline outside
    // labs/.eyes/. The slot: jail above guarded only slot:; view:/theme: were
    // the unguarded halves of the same file-name contract. Page-name shape
    // only - the real values (desktop-1280, tablet-1024-light, dark, light)
    // all pass, and the refusal names the field before any writer runs.
    for (const k of ['view', 'theme']) {
      if (!/^[\w-]+$/.test(row[k])) {
        fail('MANIFEST_CORRUPT', `route row ${k} must be a page name ([word chars and dashes]) -> "${row[k]}"`)
      }
    }
    // The tolerance-profile carrier jail (eyestruct#11 T-T1/T-T5, 2026-10-29):
    // the per-slot profile is ONE token naming all three bounds (`strict` or
    // `channel:<0-255>,pixels:<0-1>,bbox:<WxH>`); the grammar jail lives in
    // lib/tolerance.js and runs at EVERY read surface. A spaced profile
    // leaks its fragments as phantom keys (`channel:`/`pixels:`/`bbox:`),
    // so those shapes refuse here before the parser can miss them.
    for (const k of Object.keys(row)) {
      if (k === 'channel' || k === 'pixels' || k === 'bbox') {
        fail(
          'MANIFEST_CORRUPT',
          `route row leaks a tolerance fragment as key "${k}" - the profile is ONE token, no spaces:
               tolerance: channel:4,pixels:1e-5,bbox:96x320 -> "${line.trim()}"`
        )
      }
    }
    if (row.tolerance) require('./tolerance').parse(row.tolerance)
    // The overlay carrier (eyestruct#78): `overlay: clean` says this route's
    // canon is cut WITHOUT the element-id annotation. It is a per-route
    // capture semantic like `tolerance:`, not a CLI flag, for two reasons:
    // canon is a committed artifact (the decision must live with the route,
    // not with whoever ran the cut), and every canon reader - ratify, walk,
    // and the MCP lane - must agree or a candidate can never pair with a
    // clean baseline. Anything but the two named words refuses here, before
    // any lane can act on it.
    if (row.overlay && row.overlay !== 'clean' && row.overlay !== 'annotated') {
      fail('MANIFEST_CORRUPT', `route row overlay must be "clean" or "annotated" -> "${row.overlay}"`)
    }
    routes.push(row)
  }
  return routes
}

function read(cwd, flags) {
  const file = manifestPath(cwd, flags)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    fail('MISSING_MANIFEST', file)
  }
  return { file, pin: parsePin(text), routes: parseRoutes(text) }
}

/** Seed-written on `eyestruct init`; hand-editable after. */
function write(cwd, flags, { browserImage, renderer, routes, browserBundle }) {
  const rows = (routes && routes.length ? routes : [
    { path: '/', view: 'desktop-1280', theme: 'dark', viewport: '1280x800' },
  ])
    .map((r) => `  - path: ${r.path}  view: ${r.view}  theme: ${r.theme}  viewport: ${r.viewport}`)
    .join('\n')
  const bundleRow = browserBundle ? `  browser-bundle: ${browserBundle}\n` : ''
  const text =
    `pin:\n  browser-image: ${browserImage || 'UNSET-edit-me'}\n  renderer: ${renderer || 'UNSET-edit-me'}\n${bundleRow}routes:\n${rows}\n`
  const file = manifestPath(cwd, flags)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  return file
}

// The clean-capture reader, THE one owner of the route-row decision
// (eyestruct#78). `overlay: clean` is the only value that turns the annotation
// off; absent or `annotated` keeps today's default. Canon readers (ratify,
// walk, the MCP lane) call THIS - a lane that re-derived `route.overlay ===
// 'clean'` inline would be a second owner of a capture semantic, and the whole
// point of the key is that every lane agrees on the frame.
function noOverlayFor(route) {
  return route.overlay === 'clean'
}

module.exports = { manifestPath, read, write, noOverlayFor }
