// eyestruct walk - every route x viewport x theme in the manifest, one pass.
// Walk reuses the look capture per route; a base URL join is required unless
// each manifest path is already absolute. Proof images, not prose claims.
// Candidates land in labs/.eyes-candidates/ (disposable, session-burned);
// baselines stay adopt's job.

'use strict'

const fs = require('fs')
const path = require('path')
const manifest = require('./manifest')
const { flagValue } = require('./flags')
const { captureSurface } = require('./serve')
const { fail } = require('./reasons')
const { runPool } = require('./pool')
const { slotDir } = require('./ratify')

// The candidate-name rule, exported: the ratify lane's drift-bootstrap
// copies these files into slots WITHOUT retyping the slug expression here
// (a lane that re-derives engine naming is doc drift by another name).
// The slot-name substance (the khf-wp contract, eyestruct#12): the path
// slug is the DEFAULT naming, and a manifest route row may override it
// with `slot:` - so a canon whose slots are named for the page (`home`)
// and a pipeline whose candidates name the path (`root`) never need a
// manual rename step between them. The parser carries the field through
// (unknown key: value rides the row untouched); this function is the
// ONLY reader, so the override is one truth, stated once.
function candidateName(route) {
  const slug = route.slot || (route.path === '/' ? 'root' : route.path.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, ''))
  return `walk__${slug}_${route.view}_${route.theme}.png`
}

// The collision guard (the walk-lap clobber round, 2026-11-05): a candidate
// name keys on path-slug + view + theme, so two route rows that differ ONLY
// by viewport (`/` at 1280x800 and 1920x1080, same view/theme) - or whose
// slugs normalize alike (`/a/b` and `/a-b`) - name ONE file. The walk wrote
// both captures to it and receipted two rows for one frame: a silent clobber
// and a receipt that explained a capture the file did not hold. The naming
// itself is a compatibility contract (the root default is pinned; khf-wp run
// roots read it), so the fix is a refusal, never a rename: an ambiguous
// manifest refuses MANIFEST_CORRUPT before any capture, naming both rows and
// the file they collide on. Shared by the CLI walk and the MCP walk tool so
// the class dies in both lanes.
function assertUniqueCandidates(routes) {
  const seen = new Map()
  for (const route of routes) {
    const name = candidateName(route)
    const prior = seen.get(name)
    if (prior) {
      fail(
        'MANIFEST_CORRUPT',
        `route rows ${JSON.stringify(prior)} and ${JSON.stringify({ path: route.path, view: route.view, theme: route.theme, viewport: route.viewport })} ` +
          `both name the candidate "${name}" - add a distinct slot:, view:, theme:, or viewport: (a route that differs only by viewport collides)`
      )
    }
    seen.set(name, { path: route.path, view: route.view, theme: route.theme, viewport: route.viewport })
  }
}

// The baseline a candidate is meant to be compared against (eyestruct#114):
// resolved through ratify.slotDir, the named canon-slot reader, so walk never
// re-derives the directory rule. Null when the slot has no committed baseline
// yet - a first-run row is not a mismatch, and a consumer reading `null` can
// tell "nothing to compare" from "compared and identical".
//
// Read the two names carefully, because they are NOT the same namespace:
// candidateName defaults `/` to `root` (the khf-wp run-root contract, pinned)
// while slotDir defaults it to `home` (the canon directory), and a row's
// `slot:` override names the CANDIDATE only. So a row carrying
// `slot: chapter-i` walks to `walk__chapter-i_*` and still pairs with
// `chapters-performative-identity/desktop-1280/current.png`. That divergence
// is deliberate and documented in both functions - this field exists so a
// consumer reads the pairing instead of guessing it, not to make the two
// names agree.
function baselineFor(m, route, cwd) {
  // m.file is absolute (manifest.read resolves it), so the baseline is built
  // the same way ratify builds it and only THEN made cwd-relative - joining
  // cwd onto an already-absolute path silently doubles the prefix.
  const abs = path.join(path.dirname(m.file), slotDir(route), 'current.png')
  if (!fs.existsSync(abs)) return null
  const rel = path.relative(cwd, abs)
  return rel.startsWith('..') ? abs : rel
}

function run(ctx) {
  const m = manifest.read(ctx.cwd, ctx)
  if (!m.routes.length) fail('WALK_EMPTY')
  // Refuse an ambiguous matrix before the engine loads (a browserless box owes
  // the same refusal), so walk never writes two captures to one file.
  assertUniqueCandidates(m.routes)

  const candDir = path.join(ctx.cwd, 'labs/.eyes-candidates')
  fs.mkdirSync(candDir, { recursive: true })

  // The capture surface: a stated http(s) <base-url>, or --serve DIR standing
  // up the baked tree itself (the same readiness promise ratify rides). The
  // pool body runs AFTER the surface resolves, so a --serve tree is listening
  // before the first capture - never a sleep.
  return captureSurface({ cwd: ctx.cwd, argv: ctx.argv, verb: 'walk', urlRe: /^(https?:\/\/)/ }).then((surface) => {
    const base = surface.url
    let engine
    try {
      engine = require('./engine')
    } catch {
      return surface.close().then(() => fail('MISSING_PINNED_BROWSER'))
    }

    // The capture body, one route: unchanged from the serial loop it replaces.
    // The header's promise, now the code's promise too: a route row whose path
    // is already absolute is captured AS STATED (joining an absolute URL onto
    // the base used to produce a mangled garbage URL).
    const captureRoute = (route) => {
      const url = /^(https?:\/\/)/i.test(route.path) ? route.path : (base.endsWith('/') ? base.slice(0, -1) : base) + route.path
      return engine
        .capture({
          url,
          argv: ctx.argv,
          pin: m.pin,
          viewport: route.viewport,
          theme: route.theme,
          headers: flagValue(ctx.argv, '--headers'),
          cookie: flagValue(ctx.argv, '--cookie'),
          cwd: ctx.cwd,
          // eyestruct#78: walk's candidate must be cut the same way its canon
          // is, or a clean baseline can never pair and every row reads DIFFERS
          // forever. Same route-row decision, read through the one owner.
          noOverlay: manifest.noOverlayFor(route),
        })
        .then((cap) => {
          const file = path.join('labs/.eyes-candidates', candidateName(route))
          fs.writeFileSync(path.join(ctx.cwd, file), cap.png)
          return { route, file, baseline: baselineFor(m, route, ctx.cwd), bytes: cap.png.length, mapped: cap.map.length }
        })
    }

    // --concurrency (crashtest#83's isolated-row lever, ported): race the
    // captures N-wide, each still its own process-per-look. runPool writes
    // results back at the ORIGINAL index, so completion order never reorders
    // the rows or the printed output - the walk stays deterministic per commit.
    // The default is 1 (the old serial loop, byte-for-byte).
    const limit = flagValue(ctx.argv, '--concurrency')
    return runPool(m.routes, limit == null ? 1 : Number(limit), captureRoute)
      .then((rows) => {
        if (ctx.json) process.stdout.write(JSON.stringify({ walked: rows.length, rows }, null, 2) + '\n')
        else {
          for (const r of rows) {
            // The pairing rides the printed line too: `vs <baseline>` when the
            // slot has a committed frame, `no baseline` when it does not, so a
            // reader never has to re-derive the canon dir rule by hand.
            const vs = r.baseline ? ` vs ${r.baseline}` : ' (no baseline)'
            process.stdout.write(`walk: ${r.route.path} ${r.route.view} ${r.route.theme} -> ${r.file} (${r.bytes}B, ${r.mapped} element(s))${vs}\n`)
          }
          process.stdout.write(`walk: ${rows.length} capture(s) in labs/.eyes-candidates/\n`)
        }
        return 0
      })
      .finally(() => surface.close())
  })
}

module.exports = { run, candidateName, assertUniqueCandidates, baselineFor }
