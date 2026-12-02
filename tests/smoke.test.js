// Behavior-only smoke for the browserless spine: exit contract, ledger
// semantics, gate rules, raster honesty. Fixtures are temp dirs; no network,
// no browser. Run: npm test

'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const BIN = path.join(__dirname, '..', 'bin', 'eyestruct.js')

function run(argv, cwd) {
  let out
  try {
    out = { stdout: execFileSync(process.execPath, [BIN, ...argv], { cwd, encoding: 'utf8' }), code: 0 }
  } catch (err) {
    out = { stdout: err.stdout || '', stderr: err.stderr || '', code: err.status }
  }
  return out
}

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'eyestruct-test-'))
}

test('unknown command exits 1 with a named reason, not a stack trace', () => {
  const dir = tmpdir()
  const r = run(['frobnicate'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /eyestruct\[UNKNOWN_COMMAND\]/)
  assert.ok(!/at /.test(r.stderr), 'no stack trace')
})

test('gate refuses honestly without a manifest (exit 2)', () => {
  const dir = tmpdir()
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 2)
  assert.match(r.stderr, /eyestruct\[MISSING_MANIFEST\]/)
})

test('seed the default repo state in the manifest + empty ledger', () => {
  const dir = tmpdir()
  const r = run(['init', '--browser-image', 'test-image:1', '--renderer', 'resvg@2.6.2'], dir)
  assert.strictEqual(r.code, 0)
  const text = fs.readFileSync(path.join(dir, 'labs/.eyes', 'manifest.yml'), 'utf8')
  assert.match(text, /browser-image: test-image:1/)
  assert.match(text, /routes:/)
  assert.strictEqual(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8').trim(), '[]')
})

test('the init flag trap: a flag cannot occupy the next flag\'s value slot (BAD_FLAG_VALUE, nothing written)', () => {
  const dir = tmpdir()
  const r = run(['init', '--browser-image', '--renderer', 'r:1'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(r.stderr, /--renderer/)
  assert.strictEqual(fs.existsSync(path.join(dir, 'labs/.eyes', 'manifest.yml')), false, 'the refusal must not leave a pin behind')
})

test('unknown trailing flags refuse by name (UNKNOWN_FLAG, the interface-honesty lid) - a flag that does nothing is a lie', () => {
  const dir = tmpdir()
  run(['init'], dir)
  // `gate --freeze` used to exit 0, silently running without the typo.
  const r = run(['gate', '--freeze'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /eyestruct\[UNKNOWN_FLAG\]/)
  assert.match(r.stderr, /--freeze/)
  assert.match(r.stderr, /not a flag the gate verb knows/)
  // Joined form normalizes to the same refusal.
  const joined = run(['gate', '--bogus=1'], dir)
  assert.strictEqual(joined.code, 1)
  assert.match(joined.stderr, /eyestruct\[UNKNOWN_FLAG\]/)
  // Known flag + correct verb still runs clean (no false refusals).
  const clean = run(['gate', '--json'], dir)
  assert.strictEqual(clean.code, 0)
})

test('a flag is stated once (BAD_FLAG_VALUE on repeats), and trailing --help/--version do their job', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const dup = run(['ledger', 'list', '--ledger', 'a.json', '--ledger', 'b.json'], dir)
  assert.strictEqual(dup.code, 1)
  assert.match(dup.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(dup.stderr, /--ledger is stated more than once/)
  const help = run(['gate', '--help'], dir)
  assert.strictEqual(help.code, 0)
  assert.match(help.stdout, /eyestruct v/)
  const ver = run(['gate', '--version'], dir)
  assert.strictEqual(ver.code, 0)
  assert.strictEqual(ver.stdout.trim(), require('../package.json').version)
})

test('adopt refuses a flag occupying the --note slot (ADOPT_NOTE_REQUIRED, no row)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['adopt', 'home/c.png', '--note', '--wave'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /ADOPT_NOTE_REQUIRED/)
  const rows = JSON.parse(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8'))
  assert.strictEqual(rows.length, 0, 'no row written with a flag as its note')
})

test('--no-overlay is a known clean-capture flag (creadev #18): accepted at the flag lid, fed to the engine', () => {
  // Hermetic shape: with a pinned-browser path that cannot exist, the verb
  // must run PAST the flag lid and refuse on engine grounds
  // (MISSING_PINNED_BROWSER, exit 2) - never UNKNOWN_FLAG (exit 1), which
  // doubled as proof that the flag rides the look/spot allowlists.
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['look', 'file:///nonexistent.html', '--no-overlay', '--browser-exec', path.join(dir, 'no-chrome'), '--viewport', '800x600'], dir)
  assert.match(r.stderr, /eyestruct\[MISSING_PINNED_BROWSER\]/)
  assert.match(r.stderr, /no-chrome/)
  assert.ok(!/UNKNOWN_FLAG/.test(r.stderr), `the clean-capture flag refused at the lid:\n${r.stderr}`)
  // spot carries the same flag through the same gate.
  const s = run(['spot', 'file:///nonexistent.html', '--no-overlay', '--browser-exec', path.join(dir, 'no-chrome'), '--viewport', '800x600'], dir)
  assert.match(s.stderr, /eyestruct\[MISSING_PINNED_BROWSER\]/)
  assert.ok(!/UNKNOWN_FLAG/.test(s.stderr), `the clean-capture flag refused at the lid on spot:\n${s.stderr}`)
})

test('--headers/--cookie are known auth flags (eyestruct #54): accepted at the lid, refused before any browser demand', () => {
  const dir = tmpdir()
  run(['init'], dir)
  // A missing header file refuses MISSING_INPUT (exit 2) - and it does so
  // BEFORE the browser is demanded, so a bad file never needs a pinned
  // browser to say its name (the jail-before-exec order).
  const missing = run(['look', 'file:///nonexistent.html', '--headers', path.join(dir, 'no-hdrs'), '--browser-exec', path.join(dir, 'no-chrome')], dir)
  assert.strictEqual(missing.code, 2)
  assert.match(missing.stderr, /eyestruct\[MISSING_INPUT\]/)
  assert.ok(!/UNKNOWN_FLAG/.test(missing.stderr), `the auth flag refused at the lid:\n${missing.stderr}`)
  assert.ok(!/MISSING_PINNED_BROWSER/.test(missing.stderr), 'the auth jail must sit before the browser demand')
  // A malformed header line refuses by name, still before the browser.
  const hdrs = path.join(dir, 'hdrs')
  fs.writeFileSync(hdrs, 'not a header\n')
  const bad = run(['look', 'file:///nonexistent.html', '--headers', hdrs, '--browser-exec', path.join(dir, 'no-chrome')], dir)
  assert.strictEqual(bad.code, 1)
  assert.match(bad.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.ok(!/MISSING_PINNED_BROWSER/.test(bad.stderr), 'a malformed header file must refuse before the browser demand')
  // --cookie alone rides the lid and reaches the engine (which then fails on
  // the missing browser), proving the flag is on the look/spot allowlists.
  const ck = run(['spot', 'file:///nonexistent.html', '--cookie', 'sess=abc', '--browser-exec', path.join(dir, 'no-chrome')], dir)
  assert.match(ck.stderr, /eyestruct\[MISSING_PINNED_BROWSER\]/)
  assert.ok(!/UNKNOWN_FLAG/.test(ck.stderr), `--cookie refused at the lid:\n${ck.stderr}`)
})

test('capture output options refuse by name before any browser demand (creadev #19/#20, the shared jail)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  // format is a closed enum - anything else says its name.
  const f = run(['look', 'file:///nonexistent.html', '--format', 'jpeg'], dir)
  assert.strictEqual(f.code, 1)
  assert.match(f.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(f.stderr, /output format must be png\|webp, got "jpeg"/)
  // quality is webp-only: PNG + quality refuses instead of silently ignoring.
  const q = run(['look', 'file:///nonexistent.html', '--quality', '82'], dir)
  assert.strictEqual(q.code, 1)
  assert.match(q.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(q.stderr, /quality only means something to webp/)
  // quality without 1..100 integer-ness refuses.
  const qb = run(['look', 'file:///nonexistent.html', '--format', 'webp', '--quality', 'nah'], dir)
  assert.strictEqual(qb.code, 1)
  assert.match(qb.stderr, /quality must be an integer 1-100/)
  // fullPage and region cannot compose - one refuses rather than ordering chaos.
  const fr = run(['look', 'file:///nonexistent.html', '--full-page', '--region', '#x'], dir)
  assert.strictEqual(fr.code, 1)
  assert.match(fr.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(fr.stderr, /full-page and region cannot compose/)
  // spot refuses by the same jail (shared engine, never a copy).
  const sf = run(['spot', 'file:///nonexistent.html', '--format', 'jpeg'], dir)
  assert.strictEqual(sf.code, 1)
  assert.match(sf.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  // The valid shapes run PAST the lid to the engine's browser refusal.
  const ok = run(['look', 'file:///nonexistent.html', '--full-page', '--format', 'webp', '--quality', '82', '--browser-exec', path.join(dir, 'no-chrome')], dir)
  assert.match(ok.stderr, /eyestruct\[MISSING_PINNED_BROWSER\]/)
  assert.ok(!/UNKNOWN_FLAG/.test(ok.stderr), `the output flags refused at the lid:\n${ok.stderr}`)
})

test('joined flag spellings honor their values and stated-empties refuse (the shared flag reader, the one-writer kill of the silent-default lie)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  // The gate ACCEPTS the joined spelling for every value flag; before the
  // shared reader, the private hand-copied readers lost the value and
  // silently answered the default - `--format=jpeg` captured PNG while
  // claiming jpeg. Now the value reaches the engine jail by name.
  const joinedBad = run(['look', 'file:///nonexistent.html', '--format=jpeg'], dir)
  assert.strictEqual(joinedBad.code, 1)
  assert.match(joinedBad.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(joinedBad.stderr, /output format must be png\|webp, got "jpeg"/)
  const joinedQ = run(['look', 'file:///nonexistent.html', '--quality=82'], dir)
  assert.strictEqual(joinedQ.code, 1)
  assert.match(joinedQ.stderr, /quality only means something to webp/)
  // Stated-empty both spellings refuse at the capture jail.
  const themeEmpty = run(['look', 'file:///nonexistent.html', '--theme='], dir)
  assert.strictEqual(themeEmpty.code, 1)
  assert.match(themeEmpty.stderr, /theme is stated but carries an empty value/)
  // Separated stated-blank (' ') is caught by the flag LID itself (the
  // token '--region ' is not a known flag) - the joined empty spelling is
  // the shape that used to bypass and needs the jail.
  const regionEmpty = run(['look', 'file:///nonexistent.html', '--region='], dir)
  assert.strictEqual(regionEmpty.code, 1)
  assert.match(regionEmpty.stderr, /region is stated but carries an empty value/)
  // A joined value that WORKS reaches the right refusal path too: the
  // joined --against escape must refuse UNSAFE_PATH (not the old silent
  // default, which answered NO_BASELINE against the manifest's first route).
  const joinedEscape = run(['diff', 'file:///nonexistent.html', '--against=../evil.png'], dir)
  assert.strictEqual(joinedEscape.code, 1)
  assert.match(joinedEscape.stderr, /eyestruct\[UNSAFE_PATH\]/)
  assert.match(joinedEscape.stderr, /evil\.png/)
  // The bin-side GLOBAL value spellings ride the same reader (trailing,
  // the documented form - the LEADING window still wants separated, its
  // exact-match refusal is the anti-reorder lid). ledger is green on the
  // empty seeded tree, so the joined override must land on the STATED path
  // explicitly: LEDGER_MISSING carries the stated filename, proving the
  // value crossed the shared reader into ctx.
  const joinedLedger = run(['ledger', 'list', '--ledger=judge.json'], dir)
  assert.strictEqual(joinedLedger.code, 2)
  assert.match(joinedLedger.stderr, /eyestruct\[LEDGER_MISSING\]/)
  assert.match(joinedLedger.stderr, /judge\.json/)
})

test('ledger show without an id is a shape refusal, and a wrong id is ROW_MISSING (not DANGLING_ROW)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const noId = run(['ledger', 'show'], dir)
  assert.strictEqual(noId.code, 1)
  assert.match(noId.stderr, /UNKNOWN_COMMAND/)
  assert.match(noId.stderr, /row id/)
  const miss = run(['ledger', 'show', 'row-9999'], dir)
  assert.strictEqual(miss.code, 1)
  assert.match(miss.stderr, /eyestruct\[ROW_MISSING\]/)
  assert.ok(!/DANGLING_ROW/.test(miss.stderr), 'a lookup miss must not borrow the dangling-artifact name')
})

test('gate passes on a fully explained seeded tree', () => {
  const dir = tmpdir()
  run(['init', '--browser-image', 't:1', '--renderer', 'r:1'], dir)
  fs.mkdirSync(path.join(dir, 'labs/.eyes', 'home', 'desktop-1280'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'labs/.eyes', 'home', 'desktop-1280', 'current.png'), 'not-a-real-png-but-file-exists')
  const ledger = path.join(dir, 'labs/.eyes', 'ledger.json')
  fs.writeFileSync(
    ledger,
    JSON.stringify([{ id: 'row-0001', ts: 1, agent: 't', commit: 'c', artifact: 'home/desktop-1280/current.png', type: 'look', note: 'seed' }]) + '\n',
  )
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 0, 'should pass with rows - got: ' + r.stderr)
  assert.match(r.stdout, /all explained/)
})

test('gate fails on an unexplained artifact (exit 1, UNRECORDED)', () => {
  const dir = tmpdir()
  run(['init', '--browser-image', 't:1', '--renderer', 'r:1'], dir)
  fs.mkdirSync(path.join(dir, 'labs/.eyes', 'home', 'desktop-1280'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'labs/.eyes', 'home', 'desktop-1280', 'current.png'), 'x')
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /eyestruct\[UNRECORDED\]/)
  assert.match(r.stderr, /current\.png/)
})

test('gate fails on a dangling ledger row (exit 1)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const ledger = path.join(dir, 'labs/.eyes', 'ledger.json')
  fs.writeFileSync(
    ledger,
    JSON.stringify([{ id: 'row-0001', ts: 1, agent: 't', commit: 'c', artifact: 'ghost/current.png', type: 'look', note: 'x' }]) + '\n',
  )
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /DANGLING_ROW/)
})

test('corrupt ledger is a capability error (exit 2), never guessed past', () => {
  const dir = tmpdir()
  run(['init'], dir)
  fs.writeFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), '{not json')
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 2)
  assert.match(r.stderr, /eyestruct\[LEDGER_CORRUPT\]/)
})

test('adopt without --note is refused (ADOPT_NOTE_REQUIRED)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['adopt', 'home/desktop-1280/current.png'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /ADOPT_NOTE_REQUIRED/)
})

test('adopt with --note writes an unratified proposal row', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['adopt', 'home/desktop-1280/current.png', '--note', 'rebuilt nav'], dir)
  assert.strictEqual(r.code, 0)
  assert.match(r.stdout, /proposed .* \(ratified:false\)/)
  const rows = JSON.parse(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8'))
  assert.strictEqual(rows.length, 1)
  assert.strictEqual(rows[0].ratified, false)
  assert.strictEqual(rows[0].type, 'adopt')
})

// The creadev bootstrap receipt (eyestruct#17): `adopt <route/view>` was
// the form the OLD help taught, and it wrote rows naming slot DIRECTORIES -
// fs.existsSync true, the gate satisfied while pointing at the wrong kind
// of thing, the real capture UNRECORDED behind a row explaining nothing.
// The write side refuses the shape; these legs hold the refusal, the dir-
// with-a-png-name edge, and the gate's truthful dangling check forever.
test('adopt refuses the slot form the old help taught (ADOPT_TARGET_NOT_ARTIFACT, no row)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  fs.mkdirSync(path.join(dir, 'labs/.eyes', 'home/desktop-1280-dark'), { recursive: true })
  const r = run(['adopt', 'home/desktop-1280-dark', '--note', 'the form the old help taught'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /ADOPT_TARGET_NOT_ARTIFACT/)
  assert.match(r.stderr, /current\.png/, 'the refusal names the fix, not just the crime')
  const rows = JSON.parse(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8'))
  assert.strictEqual(rows.length, 0, 'the refused write must not land a row')
})

test('adopt refuses a png-named directory too (lstat truth, not extension truth alone)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  fs.mkdirSync(path.join(dir, 'labs/.eyes', 'home/fake.png'), { recursive: true })
  const r = run(['adopt', 'home/fake.png', '--note', 'a directory wearing a capture name'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /ADOPT_TARGET_NOT_ARTIFACT/)
})

test('gate refuses a legacy slot-directory row as DANGLING_ROW (a slot is not a live artifact)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  fs.mkdirSync(path.join(dir, 'labs/.eyes', 'home/desktop-1280-dark'), { recursive: true })
  const ledger = [
    { id: 'row-0001', ts: 1, agent: 'legacy', commit: 'x', artifact: 'home/desktop-1280-dark', type: 'adopt', note: 'hand-written before the write-time refusal', ratified: false },
  ]
  fs.writeFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), JSON.stringify(ledger, null, 2))
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /DANGLING_ROW/)
})

test('adopt note content comes through in list', () => {
  const dir = tmpdir()
  run(['init'], dir)
  run(['adopt', 'r/c.png', '--note', 'font change semantics'], dir)
  const r = run(['ledger', 'list'], dir)
  assert.match(r.stdout, /font change semantics/)
})

test('adopt --wave writes ONE wave row over N slots, gate counts each artifact explained', () => {
  const dir = tmpdir()
  run(['init', '--browser-image', 't:1', '--renderer', 'r:1'], dir)
  for (const slot of ['home/desktop-1280/dark', 'settings/tablet-1024/light']) {
    fs.mkdirSync(path.join(dir, 'labs/.eyes', slot), { recursive: true })
    fs.writeFileSync(path.join(dir, 'labs/.eyes', slot, 'current.png'), 'x')
  }
  const r = run(['adopt', 'home/desktop-1280/dark/current.png', 'settings/tablet-1024/light/current.png', '--wave', '--note', 'font bump re-rendered both waves'], dir)
  assert.strictEqual(r.code, 0, 'wave adopt should pass - got: ' + r.stderr)
  const rows = JSON.parse(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8'))
  assert.strictEqual(rows.length, 1, 'one wave row, not an N-row echo')
  assert.strictEqual(rows[0].type, 'wave')
  assert.strictEqual(rows[0].artifacts.length, 2)
  const g = run(['gate'], dir)
  assert.strictEqual(g.code, 0, 'both wave artifacts explained - got: ' + g.stderr)
  const list = run(['ledger', 'list'], dir)
  assert.match(list.stdout, /font bump/)

  // The wave chasing rule: a wave row's artifacts must exist on disk.
  const ghost = structuredClone(rows)
  ghost[0].artifacts.push('ghost/current.png')
  fs.writeFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), JSON.stringify(ghost, null, 2) + '\n')
  const g2 = run(['gate'], dir)
  assert.strictEqual(g2.code, 1)
  assert.match(g2.stderr, /DANGLING_ROW/)
})

test('gate enumerates a wide drift with the cap: the count stays exact, the fold-out names stay in the ledger', () => {
  const dir = tmpdir()
  run(['init', '--browser-image', 't:1', '--renderer', 'r:1'], dir)
  const rows = []
  for (let i = 0; i < 25; i++) rows.push({ id: `ghost-row-${String(i).padStart(2, '0')}`, ts: Date.now(), agent: 'x', commit: 'x', type: 'adopt', artifact: `ghost${i}/current.png`, note: 'x' })
  fs.writeFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), JSON.stringify(rows, null, 2) + '\n')
  const g = run(['gate'], dir)
  assert.strictEqual(g.code, 1)
  assert.match(g.stderr, /DANGLING_ROW/)
  // Funnel honesty: the count is exact, the enumeration is capped - a big
  // ledger must not pour megabytes of names into one CI log line.
  assert.match(g.stderr, /\[25, showing first 20\]/)
  assert.match(g.stderr, /ghost-row-07/)
  assert.ok(!/ghost-row-2[0-9]/.test(g.stderr), 'rows past the cap must not be enumerated - the ledger is where they live')
})

test('diff --against escapes: the baseline stays eyes-relative (UNSAFE_PATH, no browser demanded)', () => {
  const dir = tmpdir()
  const r = run(['init', '--browser-image', 't:1', '--renderer', 'r:1'], dir)
  assert.strictEqual(r.code, 0)
  // An escape attempt must refuse BY NAME before the engine ever loads -
  // the same confinement the ledger reader and the MCP toolDiff carry.
  const up = run(['diff', 'https://example.com', '--against', '../../outside.png'], dir)
  assert.strictEqual(up.code, 1)
  assert.match(up.stderr, /UNSAFE_PATH/)
  const abs = run(['diff', 'https://example.com', '--against', '/etc/hosts'], dir)
  assert.strictEqual(abs.code, 1)
  assert.match(abs.stderr, /UNSAFE_PATH/)
})

test('UNSAFE_PATH: a ledger row that escapes the eyes home is refused on read (exit 1, named)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const ledger = path.join(dir, 'labs/.eyes', 'ledger.json')
  fs.writeFileSync(
    ledger,
    JSON.stringify([{ id: 'row-0001', ts: 1, agent: 't', commit: 'c', artifact: '../outside/steal.png', type: 'look', note: 'x' }]) + '\n',
  )
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /eyestruct\[UNSAFE_PATH\]/)
  assert.match(r.stderr, /outside\/steal\.png/)
})

test('UNSAFE_PATH: adopt refuses an escaping adopt target on write (exit 1, named)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  for (const bad of ['../outside.png', '/etc/passwd']) {
    const r = run(['adopt', bad, '--note', 'escape attempt'], dir)
    assert.strictEqual(r.code, 1, `escaping artifact ${bad} must be refused`)
    assert.match(r.stderr, /eyestruct\[UNSAFE_PATH\]/)
    const rows = JSON.parse(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8'))
    assert.strictEqual(rows.length, 0, 'the refusal must not leave a row behind')
  }
})

test('UNSAFE_PATH: a wave row carrying an escaping artifact rides the same guard', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const ledger = path.join(dir, 'labs/.eyes', 'ledger.json')
  fs.writeFileSync(
    ledger,
    JSON.stringify([{ id: 'row-0001', ts: 1, agent: 't', commit: 'c', type: 'wave', note: 'x', artifacts: ['ok/current.png', '..//escape'] }]) + '\n',
  )
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /UNSAFE_PATH/)
})

test('a wave row without a useable artifacts array is a corrupt ledger (exit 2)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const ledger = path.join(dir, 'labs/.eyes', 'ledger.json')
  fs.writeFileSync(ledger, JSON.stringify([{ id: 'row-0001', ts: 1, agent: 't', commit: 'c', type: 'wave', note: 'x' }]) + '\n')
  const r = run(['gate'], dir)
  assert.strictEqual(r.code, 2)
  assert.match(r.stderr, /LEDGER_CORRUPT/)
  const rJson = run(['gate', '--json'], dir)
  assert.strictEqual(rJson.code, 2)
})

test('raster refuses honestly without a renderer (exit 2), never fake-passes', () => {
  const dir = tmpdir()
  const stone = path.join(__dirname, '..', 'horcrux', 'magpie-p_mirror-eyes-2026.svg')
  const r = run(['raster', stone], dir)
  // Either a renderer is present (0) or the named refusal (2) - never
  // a silent pass or a stack trace.
  if (r.code === 0) assert.match(r.stdout, /raster OK/)
  else {
    assert.strictEqual(r.code, 2)
    assert.match(r.stderr, /MISSING_RENDER/)
  }
})

// The RASTER_BAD_XML receipt needs sight: the invalid-XML verdict is
// detected by the render attempt itself, so a renderer-less machine can
// only refuse MISSING_RENDER - asserting exit 1 there would be a guessed
// verdict, exactly what the battery refuses to do. Honest skip, same
// doctrine as the browser-class skips.
function rendererAvailable() {
  try {
    require.resolve('@resvg/resvg-js')
    return true
  } catch {
    return false
  }
}
const maybeRenderer = rendererAvailable() ? test : test.skip

// The RASTER_CANVAS receipt is INPUT-stage: the declared-size guard fires
// before the renderer module loads, so the leg is always-runnable - the
// refusal is never machine-dependent (the MISSING_RENDER doctrine, applied
// at the new cap).
test('RASTER_CANVAS: an SVG declaring a giant render canvas is refused by name before any renderer loads', () => {
  const dir = tmpdir()
  const bomb = path.join(dir, 'bomb.svg')
  fs.writeFileSync(bomb, '<svg xmlns="http://www.w3.org/2000/svg" width="200000" height="200000"><rect width="10" height="10"/></svg>')
  const r = run(['raster', bomb], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /RASTER_CANVAS/)
  assert.match(r.stderr, /declares a canvas of 200,000 x 200,000 px/)
  assert.match(r.stderr, /12,000 px per dimension/)
  const area = path.join(dir, 'area.svg')
  fs.writeFileSync(area, '<svg xmlns="http://www.w3.org/2000/svg" width="11000" height="11000"></svg>')
  const ra = run(['raster', area], dir)
  assert.strictEqual(ra.code, 1)
  assert.match(ra.stderr, /RASTER_CANVAS/)
  const tiny = path.join(dir, 'tiny.svg')
  fs.writeFileSync(tiny, '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"></svg>')
  const rt = run(['raster', tiny], dir)
  // The cap's question is only the declared size: a sane canvas passes the
  // guard whatever the honest downstream verdict is (an empty plate still
  // refuses RASTER_TRIVIAL on a renderer-present machine, pinned by the
  // honesty legs - the cap must never brush it, and never brush them).
  assert.ok(!/RASTER_CANVAS/.test(rt.stderr))
})

maybeRenderer('raster catches invalid XML with a named code (the unrenderable-stone receipt)', () => {
  const dir = tmpdir()
  const bad = path.join(dir, 'bad.svg')
  fs.writeFileSync(bad, '<svg note="<in-attr>"></svg>not-xml')
  const r = run(['raster', bad], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /RASTER_BAD_XML/)
})

test('MISSING_INPUT: a stated input that does not exist is a named refusal (exit 2), not the internal-error fallback', () => {
  const dir = tmpdir()
  const r = run(['raster', path.join(dir, 'ghost.svg')], dir)
  assert.strictEqual(r.code, 2)
  assert.match(r.stderr, /eyestruct\[MISSING_INPUT\]/)
  assert.match(r.stderr, /ghost\.svg/)
  assert.ok(!/internal error/.test(r.stderr), 'never the generic fallback anymore')
})

test('MISSING_INPUT: a stated input that is a directory refuses by name too', () => {
  const dir = tmpdir()
  const r = run(['raster', dir], dir)
  assert.strictEqual(r.code, 2)
  assert.match(r.stderr, /eyestruct\[MISSING_INPUT\]/)
})

test('--help prints usage and exits 0', () => {
  const r = run(['--help'], tmpdir())
  assert.strictEqual(r.code, 0)
  assert.match(r.stdout, /eyestruct v/)
})

test("C1 carry: leading global flags dispatch the verb (issue #3's probe receipts, as tests)", () => {
  const dir = tmpdir()
  run(['init'], dir)
  const manifest = path.join(dir, 'labs/.eyes', 'manifest.yml')

  const frontGate = run(['--manifest', manifest, 'gate'], dir)
  assert.strictEqual(frontGate.code, 0, 'leading --manifest dispatches gate - got: ' + frontGate.stderr)
  assert.match(frontGate.stdout, /gate:/)

  const jsonFront = run(['--json', 'ledger', 'list'], dir)
  assert.strictEqual(jsonFront.code, 0, 'leading --json dispatches ledger list - got: ' + jsonFront.stderr)

  const missing = run(['--manifest', '/no/such/c1-probe.yml', 'gate'], dir)
  assert.strictEqual(missing.code, 2, 'leading flags resolve the manifest by name, same exit class as the postfix shape')
  assert.match(missing.stderr, /eyestruct\[MISSING_MANIFEST\]/)

  const bogus = run(['--bogus', 'gate'], dir)
  assert.strictEqual(bogus.code, 1)
  assert.match(bogus.stderr, /eyestruct\[UNKNOWN_COMMAND\]/)

  const noVerb = run(['--manifest', 'gate'], dir)
  assert.strictEqual(noVerb.code, 1)
  assert.match(noVerb.stderr, /no verb followed the leading flags/)

  const joinedEmpty = run(['--ledger=', 'gate'], dir)
  assert.strictEqual(joinedEmpty.code, 1)
  assert.match(joinedEmpty.stderr, /eyestruct\[UNKNOWN_COMMAND\]/)

  const helpAfter = run(['--json', '--help'], dir)
  assert.strictEqual(helpAfter.code, 0)
  assert.match(helpAfter.stdout, /eyestruct v/)
})

test('--version is a leading global: package.json stays the single version truth', () => {
  const dir = tmpdir()
  run(['init'], dir)

  const bare = run(['--version'], dir)
  assert.strictEqual(bare.code, 0, 'got: ' + bare.stderr)
  assert.match(bare.stdout.trim(), /^\d+\.\d+\.\d+$/, 'a bare dotted semver, nothing else - got: ' + JSON.stringify(bare.stdout))

  const pkg = require('../package.json')
  assert.strictEqual(bare.stdout.trim(), pkg.version, 'the printed version equals package.json exactly (the manifest-pin lesson, one truth source)')

  // A trailing verb after --version is fine, like --help passthrough.
  const withVerb = run(['--version', 'gate'], dir)
  assert.strictEqual(withVerb.code, 0)
  assert.match(withVerb.stdout.trim(), /^\d+\.\d+\.\d+$/)

  // The hostile leading-token window still refuses everything else.
  const bogus = run(['--bogus-version', 'gate'], dir)
  assert.strictEqual(bogus.code, 1)
  assert.match(bogus.stderr, /eyestruct\[UNKNOWN_COMMAND\]/)
})

// -- The self-serve capture surface (ratify/walk --serve). Browserless
// legs: the refusal grammar and the resolution promise, which is what a
// consumer CI binds to before a single pixel is shot.

test('--serve is a known flag on ratify/walk (the lid), and the surface choice refuses by name', () => {
  const dir = tmpdir()
  run(['init'], dir)
  // Both a <base-url> and --serve DIR is two surfaces for one run: refused
  // BAD_FLAG_VALUE before any browser is demanded.
  const both = run(['ratify', 'http://localhost:9/', '--serve', 'dist'], dir)
  assert.strictEqual(both.code, 1)
  assert.match(both.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(both.stderr, /either a <base-url> or --serve DIR, not both/)
  assert.ok(!/UNKNOWN_FLAG/.test(both.stderr), `--serve refused at the lid:\n${both.stderr}`)
  // Neither surface: the named shape refusal, not a silent no-op.
  const neither = run(['ratify'], dir)
  assert.strictEqual(neither.code, 1)
  assert.match(neither.stderr, /eyestruct\[UNKNOWN_COMMAND\]/)
  assert.match(neither.stderr, /needs a <base-url> serving the pinned surface \(or --serve DIR/)
  // walk carries the same grammar.
  const walkNeither = run(['walk'], dir)
  assert.strictEqual(walkNeither.code, 1)
  assert.match(walkNeither.stderr, /eyestruct\[UNKNOWN_COMMAND\]/)
  assert.ok(!/UNKNOWN_FLAG/.test(walkNeither.stderr), `--serve refused at the lid on walk:\n${walkNeither.stderr}`)
})

test('--serve DIR resolves the baked tree and refuses a missing one by name (MISSING_INPUT, before any browser)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const missing = run(['ratify', '--serve', path.join(dir, 'no-such-tree')], dir)
  assert.strictEqual(missing.code, 2)
  assert.match(missing.stderr, /eyestruct\[MISSING_INPUT\]/)
  assert.ok(!/MISSING_PINNED_BROWSER/.test(missing.stderr), 'the dir jail must sit before the browser demand')
  // An empty --serve value refuses BAD_FLAG_VALUE at the lid (the shared
  // value-flag guard), never a silent default to web/dist.
  const empty = run(['walk', '--serve='], dir)
  assert.strictEqual(empty.code, 1)
  assert.match(empty.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
  assert.match(empty.stderr, /--serve carries an empty value/)
})

test('serve verb: the banner carries the REAL port and SIGINT shuts down cleanly (exit 0)', async () => {
  // The pre-1.1.2 shape read `.port`/`.close` off createServer's PENDING
  // promise: the banner said `http://127.0.0.1:undefined` and Ctrl-C threw
  // `start.close is not a function`. Both are pinned here against a real
  // served tree (a baked dist with one file).
  const dir = tmpdir()
  const dist = path.join(dir, 'dist')
  fs.mkdirSync(dist, { recursive: true })
  fs.writeFileSync(path.join(dist, 'index.html'), '<h1>home</h1>')
  const { spawn } = require('node:child_process')
  const child = spawn(process.execPath, [BIN, 'serve', 'dist', '--json'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
  let buf = ''
  child.stdout.on('data', (c) => (buf += c))
  await new Promise((res) => child.stdout.on('data', res))
  const view = JSON.parse(buf.slice(0, buf.lastIndexOf('}') + 1))
  assert.match(view.serving, /^http:\/\/127\.0\.0\.1:\d+$/, `the banner must carry a real port, got ${view.serving}`)
  assert.ok(!/undefined/.test(view.serving), 'the pending-promise bug would print port:undefined')
  // SIGINT is a clean shutdown: exit 0, no `start.close is not a function`.
  const exited = new Promise((res) => child.on('exit', (code) => res(code)))
  child.kill('SIGINT')
  const code = await exited
  assert.strictEqual(code, 0, 'SIGINT must exit 0 (the shutdown crash exited 1)')
})

test('serve verb: a SIGINT the instant the banner lands still exits 0 (the handler is armed before the banner)', async () => {
  // The banner is the ONLY way a caller learns the port, so a caller that
  // signals on reading it must find the handler ALREADY in place. Arming
  // the handler AFTER the write leaves a window where the signal lands on
  // the OS default disposition and the process dies with a non-zero code
  // (measured: 59/60 banner-triggered SIGINTs killed the process pre-fix).
  // The node18 CI floor lost that race often enough to flake the
  // prepublishOnly gate and block a real publish (eyestruct#102). Signalling
  // in the same tick the first stdout byte arrives is the tightest window a
  // consumer can hit; it must exit 0, every time. A handful of rounds keeps
  // the guard from being a one-shot coin-flip without slowing the suite.
  const { spawn } = require('node:child_process')
  for (let round = 0; round < 5; round++) {
    const dir = tmpdir()
    const dist = path.join(dir, 'dist')
    fs.mkdirSync(dist, { recursive: true })
    fs.writeFileSync(path.join(dist, 'index.html'), '<h1>home</h1>')
    const child = spawn(process.execPath, [BIN, 'serve', 'dist', '--json'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] })
    const result = await new Promise((res) => {
      child.stdout.once('data', () => child.kill('SIGINT'))
      child.on('exit', (code, signal) => res({ code, signal }))
    })
    assert.strictEqual(result.code, 0, `round ${round}: a banner-triggered SIGINT must exit 0, got code=${result.code} signal=${result.signal}`)
    assert.strictEqual(result.signal, null, `round ${round}: the handler must swallow the signal, not the OS default (signal=${result.signal})`)
  }
})

// -- Wired engine seam (the pinned browser landed). These use the exec the
// machine already has cached; if it is absent the tests skip honestly.
const engine = require('../lib/engine')

function browserAvailable() {
  try {
    engine.findExec({ argv: [], pin: {} })
    return true
  } catch {
    return false
  }
}

const FIXTURE = 'file://' + path.join(__dirname, 'fixtures', 'look-fixture.html')

const maybeBrowser = browserAvailable() ? test : test.skip

maybeBrowser('look captures real pixels + element map from ONE pass', async () => {
  const cap = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600' })
  assert.ok(cap.png.length > 1024, 'non-skeletal frame')
  assert.strictEqual(Buffer.from(cap.png).toString('ascii', 1, 4), 'PNG')
  const ids = cap.map.map((e) => e.id).sort()
  assert.deepStrictEqual(ids, ['hero', 'ledger-card', 'search'])
  for (const e of cap.map) {
    assert.ok(e.rect.w > 0 && e.rect.h > 0, `#rect on ${e.id}`)
  }
})

maybeBrowser('region crop returns the cheap layer only', async () => {
  const cap = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', region: '#search' })
  const ids = cap.map.map((e) => e.id)
  assert.ok(ids.includes('search'))
  assert.ok(!ids.includes('hero'), 'full-frame artifacts do not flood a region look')
})

maybeBrowser('noOverlay gives the clean frame: same map, zero overlay labels, pixels unannotated (creadev #18)', async () => {
  const dirty = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600' })
  const clean = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', noOverlay: true })
  // The map still computes from the same measure - identical elements.
  assert.deepStrictEqual(
    clean.map.map((e) => e.id).sort(),
    dirty.map.map((e) => e.id).sort(),
    'the element map must not depend on the overlay being drawn')
  // Honest counts: the clean pass draws zero overlay labels (in the dirty
  // pass, count == mapped by construction).
  assert.strictEqual(clean.overlayCount, 0, 'a clean frame draws no overlay labels')
  assert.strictEqual(dirty.overlayCount, dirty.map.length)
  // The pixels actually differ - the annotation layer was really out.
  assert.ok(!clean.png.equals(dirty.png), 'the clean PNG must not be byte-identical to the overlaid one on this fixture')
  // Region + clean compose (the cheap layer stays the cheap layer).
  const cleanRegion = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', region: '#search', noOverlay: true })
  assert.strictEqual(cleanRegion.overlayCount, 0)
  assert.strictEqual(cleanRegion.map.length, 1)
})

maybeBrowser('every overlay label rides a filled chip, never bare body-colored text (eyestruct#52)', async () => {
  const cap = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600' })
  assert.ok(cap.map.length > 0, 'the fixture maps at least one [id] element')
  // One chip per drawn label: the id text is never a bare stamp on the page.
  assert.strictEqual(cap.overlayChips, cap.overlayCount, 'each overlay label must ride a chip')
  assert.strictEqual(cap.overlayChips, cap.map.length)
  // A clean frame draws neither chip nor label.
  const clean = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', noOverlay: true })
  assert.strictEqual(clean.overlayChips, 0)
})

maybeBrowser('webp output: RIFF magic, quality honored, identical map (creadev #20)', async () => {
  const pngCap = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600' })
  const webpCap = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', format: 'webp', quality: 82 })
  assert.strictEqual(webpCap.png.toString('latin1', 0, 4), 'RIFF', 'a webp capture must carry the RIFF container magic')
  assert.strictEqual(pngCap.png.toString('ascii', 1, 4), 'PNG')
  assert.deepStrictEqual(webpCap.map.map((e) => e.id).sort(), pngCap.map.map((e) => e.id).sort(), 'format is an output wheel, never a map branch')
  // Quality is an encoder arg, not a silent no-op: the extreme values must
  // move the bytes (lossless q=100 vs the sharpest lossy q=1).
  const q100 = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', format: 'webp', quality: 100 })
  const q1 = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', format: 'webp', quality: 1 })
  assert.ok(!q100.png.equals(q1.png), 'quality was accepted but changed nothing')
})

maybeBrowser('full-page output: document taller than the viewport, map lifted past the fold (creadev #19)', async () => {
  const flat = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600' })
  const tall = await engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', fullPage: true })
  const ihdrHeight = (buf) => buf.readUInt32BE(20) // PNG IHDR height, bytes 20-24
  assert.strictEqual(ihdrHeight(flat.png), 600, 'the default frame is exactly the viewport')
  assert.ok(ihdrHeight(tall.png) > 600, `full-page height should exceed the viewport (600), got ${ihdrHeight(tall.png)}`)
  assert.strictEqual(tall.png.readUInt32BE(16), 800, 'width stays the viewport width')
  // The in-view filter lifts: the full-page map covers at least everything
  // the flat pass mapped, and includes the pixels below the fold.
  assert.ok(tall.map.length >= flat.map.length, 'the map must not shrink on a taller frame')
  assert.strictEqual(tall.map.length, flat.map.length, 'the fixture ids all sit above the fold, so both passes map the same set - the lift is proven by the pass never dropping one')
  // fullPage + region composes refuse, even after the browser is live.
  await assert.rejects(
    () => engine.capture({ url: FIXTURE, argv: [], pin: {}, viewport: '800x600', region: '#search', fullPage: true }),
    /BAD_FLAG_VALUE/)
})

maybeBrowser('look verb writes a candidate and leaves the ledger untouched', async () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['look', FIXTURE, '--viewport', '800x600'], dir)
  assert.strictEqual(r.code, 0)
  const cands = fs.readdirSync(path.join(dir, 'labs/.eyes-candidates')).filter((f) => f.endsWith('.png'))
  assert.strictEqual(cands.length, 1)
  assert.deepStrictEqual(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8').trim(), '[]')
})

// -- The walk concurrency lane (crashtest#83's isolated-row lever, ported).
// Hermetic half: the pool's order/limit contract and the named refusal, no
// browser. Browser half (below): a real multi-route walk raced N-wide writes
// the same candidates the serial walk would, in the same order.

test('runPool: results land at the ORIGINAL index however completion interleaves (order is never completion order)', async () => {
  const { runPool } = require('../lib/pool')
  // Reverse-order completion: item 0 finishes LAST. The result array must
  // still read [a, b, c] - the determinism law a walk's rows/candidates need.
  const delays = [30, 15, 1]
  const rows = await runPool(['a', 'b', 'c'], 3, (x, i) => new Promise((r) => setTimeout(() => r(`${x}:${i}`), delays[i])))
  assert.deepStrictEqual(rows, ['a:0', 'b:1', 'c:2'])
  // The limit is honored: with width 1, never more than one in flight.
  let inFlight = 0
  let peak = 0
  await runPool([1, 2, 3, 4, 5], 2, async () => {
    inFlight++
    peak = Math.max(peak, inFlight)
    await new Promise((r) => setTimeout(r, 5))
    inFlight--
  })
  assert.ok(peak <= 2, `pool exceeded its limit (peak ${peak})`)
  assert.ok(peak >= 2, 'the pool must actually run concurrent work at width 2')
})

test('runPool: a non-integer or sub-1 concurrency refuses BAD_FLAG_VALUE, never improvises', async () => {
  const { runPool } = require('../lib/pool')
  for (const bad of [0, -1, 2.5, NaN]) {
    await assert.rejects(() => runPool([1], bad, () => 1), /BAD_FLAG_VALUE/, `concurrency ${bad} must refuse`)
  }
})

test('walk: --concurrency is a walk-only flag, screened by name (canon stays viewport-only)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  // A verb that does not know --concurrency refuses it BY NAME - the
  // interface-honesty gate, so an accepted spelling never does nothing.
  const onGate = run(['gate', '--concurrency', '4'], dir)
  assert.strictEqual(onGate.code, 1)
  assert.match(onGate.stderr, /eyestruct\[UNKNOWN_FLAG\]/)
  // A stated-empty value is a bad flag value, not "use the default".
  const empty = run(['walk', 'http://localhost:1', '--concurrency='], dir)
  assert.strictEqual(empty.code, 1)
  assert.match(empty.stderr, /eyestruct\[BAD_FLAG_VALUE\]/)
})

// The walk candidate-collision guard (the clobber round, 2026-11-05): a
// candidate name keys on path-slug + view + theme, so a route row that
// differs from another ONLY by viewport names the same file. The walk used
// to write both captures to it and receipt two rows for one frame - a silent
// clobber. The guard refuses the ambiguous matrix BEFORE any capture (so a
// browserless box owes the same refusal), naming both rows and the file.
test('walk: an ambiguous candidate name refuses MANIFEST_CORRUPT before any capture', () => {
  const { candidateName, assertUniqueCandidates } = require('../lib/walk.js')
  const { FailError } = require('../lib/reasons.js')
  // Two rows, one view/theme, differing only by viewport - a common responsive
  // matrix. Same candidate name by construction (viewport is not in the key).
  const a = { path: '/', view: 'desktop-1280', theme: 'dark', viewport: '1280x800' }
  const b = { path: '/', view: 'desktop-1280', theme: 'dark', viewport: '1920x1080' }
  assert.equal(candidateName(a), candidateName(b), 'the collision premise: viewport is not in the name')
  assert.throws(() => assertUniqueCandidates([a, b]), (e) => e instanceof FailError && e.code === 'MANIFEST_CORRUPT')
  // The slug-normalization collision too: /a/b and /a-b normalize to one slug.
  const c = { path: '/a/b', view: 'v', theme: 'dark' }
  const d = { path: '/a-b', view: 'v', theme: 'dark' }
  assert.throws(() => assertUniqueCandidates([c, d]), (e) => e instanceof FailError && e.code === 'MANIFEST_CORRUPT')
  // Distinct view or theme is enough to disambiguate - no false refusal.
  assert.doesNotThrow(() => assertUniqueCandidates([a, { ...a, view: 'mobile-390' }, { ...a, theme: 'light' }]))

  // End to end through the CLI: the refusal lands before the engine loads
  // (browserless box), names the colliding file, and writes no candidate.
  const dir = tmpdir()
  run(['init'], dir)
  const m = path.join(dir, 'labs/.eyes', 'manifest.yml')
  const text = fs.readFileSync(m, 'utf8').replace(/routes:\n[\s\S]*$/, [
    'routes:',
    '  - path: /  view: desktop-1280  theme: dark  viewport: 1280x800',
    '  - path: /  view: desktop-1280  theme: dark  viewport: 1920x1080',
  ].join('\n') + '\n')
  fs.writeFileSync(m, text)
  const r = run(['walk', 'http://localhost:1', '--json'], dir)
  assert.strictEqual(r.code, 2, 'a corrupt matrix is a setup-class refusal: ' + r.stderr)
  assert.match(r.stderr, /eyestruct\[MANIFEST_CORRUPT\]/)
  assert.match(r.stderr, /walk__root_desktop-1280_dark\.png/)
  assert.ok(!fs.existsSync(path.join(dir, 'labs/.eyes-candidates')), 'no candidate dir is even created on refusal')
})

// -- The lazy-load settle pass (issue #27). Instance-lane only: a page that
// never scrolls never fetches its below-fold lazy images, so a capture comes
// back blank at any extent. --settle walks the document, waits, returns to top.

const LAZY_FIXTURE = 'file://' + path.join(__dirname, 'fixtures', 'lazy-fixture.html')
const LAZY_BROKEN = 'file://' + path.join(__dirname, 'fixtures', 'lazy-broken.html')

// Mean luminance of the whole frame, 0-255. A loaded #ff2f6d-on-#1b1b3a disc
// in the capture drops the mean well below a blank #f5f1e8 plate. Uses the
// repo's own zero-dep PNG decoder (the same one the tolerance lane compares
// with) rather than adding a dependency.
const { decodePng } = require('../lib/tolerance')

function meanLuma(png) {
  const p = decodePng(Buffer.from(png))
  assert.ok(p, 'capture decodes as an RGBA8 PNG')
  let sum = 0
  for (let i = 0; i < p.data.length; i += 4) {
    sum += 0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2]
  }
  return sum / (p.data.length / 4)
}

maybeBrowser('--settle loads below-fold lazy content a non-scrolling capture misses (issue #27)', async () => {
  const flat = await engine.capture({ url: LAZY_FIXTURE, argv: [], pin: {}, viewport: '800x600', fullPage: true })
  const settled = await engine.capture({ url: LAZY_FIXTURE, argv: [], pin: {}, viewport: '800x600', fullPage: true, settle: true })
  // Without settle the below-fold plate is blank: the flat frame is all
  // background, so its mean luminance sits far above the settled frame that
  // carries the loaded dark disc.
  assert.strictEqual(settled.lazyPending, 0, 'after settle the lazy image has loaded')
  assert.ok(meanLuma(settled.png) < meanLuma(flat.png) - 5, `settled frame carries the loaded disc's darker pixels (flat ${meanLuma(flat.png).toFixed(1)} vs settled ${meanLuma(settled.png).toFixed(1)})`)
})

maybeBrowser('--settle returns to the top so the region rect is measured from the scroll origin (issue #27)', async () => {
  const cap = await engine.capture({ url: LAZY_FIXTURE, argv: [], pin: {}, viewport: '800x600', region: '#top', settle: true })
  const ids = cap.map.map((e) => e.id)
  assert.ok(ids.includes('top'), 'the top region still resolves after a settle pass')
  // The clipped frame is the small #top box, not a scrolled-away slice: a
  // never-returned scroll would have clipped a blank strip of the spacer.
  const ihdrHeight = (buf) => buf.readUInt32BE(20)
  assert.ok(ihdrHeight(cap.png) < 200, `#top clip stays small after settle, got ${ihdrHeight(cap.png)}`)
})

maybeBrowser('--settle names an unfetchable image instead of returning a silent blank (issue #27)', async () => {
  const cap = await engine.capture({ url: LAZY_BROKEN, argv: [], pin: {}, viewport: '800x600', fullPage: true, settle: true })
  assert.ok(cap.lazyPending >= 1, 'the broken image is reported as still unloaded after settle')
})

maybeBrowser('--settle is a known instance-lane flag: accepted at the lid, fed to the engine (issue #27)', () => {
  const dir = tmpdir()
  // Accepted at the flag lid (never UNKNOWN_FLAG); with no browser it fails
  // later at MISSING_PINNED_BROWSER (exit 2) - the same honesty the clean-
  // capture flag test pins.
  const r = run(['look', 'file:///nonexistent.html', '--settle', '--browser-exec', path.join(dir, 'no-chrome'), '--viewport', '800x600'], dir)
  assert.ok(!/UNKNOWN_FLAG/.test(r.stderr), `--settle refused at the lid on look:\n${r.stderr}`)
  const s = run(['spot', 'file:///nonexistent.html', '--settle', '--browser-exec', path.join(dir, 'no-chrome'), '--viewport', '800x600'], dir)
  assert.ok(!/UNKNOWN_FLAG/.test(s.stderr), `--settle refused at the lid on spot:\n${s.stderr}`)
  // The canon lane never carries it: walk/ratify refuse it by name.
  const w = run(['walk', 'http://localhost:1', '--settle'], dir)
  assert.match(w.stderr, /eyestruct\[UNKNOWN_FLAG\]/, 'walk must refuse --settle (canon is viewport-only by design)')
})

maybeBrowser('diff without a baseline refuses with a named code (exit 1)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['diff', FIXTURE], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /eyestruct\[NO_BASELINE\]/)
})

test('engine refuses honestly when the exec resolution finds nothing', () => {
  assert.throws(() => engine.findExec({ argv: ['--browser-exec', '/no/such/chrome'], pin: {} }), (err) => {
    return /MISSING_PINNED_BROWSER|browser exec not found/.test(err.message)
  })
})

// -- The bundle lane (issue #4): sha256-anchored, one unpack, verified on use.

const bundleLib = require('../lib/bundle')

function makeBundleTarball(fixtures) {
  const dir = tmpdir()
  const name = Object.keys(fixtures)[0]
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
  for (const [rel, body] of Object.entries(fixtures)) {
    fs.writeFileSync(path.join(dir, rel), body)
  }
  const gz = path.join(dir, 'bundle.tgz')
  const t = spawnSync('tar', ['-czf', gz, '-C', dir, name], { encoding: 'utf8' })
  assert.strictEqual(t.status, 0, 'tar must pack the fixture bundle: ' + t.stderr)
  return gz
}

test('bundle lane: install records bundle@<sha16>, the engine resolves it before the cache, and reuse is receipted', () => {
  const cache = tmpdir()
  const gz = makeBundleTarball({ 'chrome-linux64/chrome': '#!/bin/sh\necho fake-chrome', 'chrome-linux64/chrome2': 'not-an-exec' })
  const prev = process.env.EYESTRUCT_BUNDLE_CACHE
  process.env.EYESTRUCT_BUNDLE_CACHE = cache
  try {
    const dir = tmpdir()
    const r = run(['init', '--browser-bundle', gz], dir)
    assert.strictEqual(r.code, 0, 'got: ' + r.stderr)
    assert.match(r.stdout, /installed bundle\.tgz/)
    assert.match(r.stdout, /exec.*chrome-linux64\/chrome/, 'the shallowest chrome is the receipt')
    const manifest = fs.readFileSync(path.join(dir, 'labs/.eyes', 'manifest.yml'), 'utf8')
    const mm = /browser-bundle: bundle@([0-9a-f]{16})/.exec(manifest)
    assert.ok(mm, 'the pin carries bundle@<sha16>:\n' + manifest)

    const exec = engine.findExec({ argv: [], pin: { 'browser-bundle': 'bundle@' + mm[1] } })
    assert.strictEqual(fs.existsSync(exec), true, 'the resolved exec exists')
    assert.ok(exec.includes(path.join(cache, mm[1])), 'the exec resolves inside the checksummed cache dir')

    // Idempotent: a second install with the same tarball reuses the cache
    // dir (receipt says so) and never re-unpacks - and init preserves the
    // route matrix it did not seed (the bundle-seed CI step's live need).
    const beforeManifest = fs.readFileSync(path.join(dir, 'labs/.eyes', 'manifest.yml'), 'utf8')
    const r2 = run(['init', '--browser-bundle', gz], dir)
    assert.strictEqual(r2.code, 0, 'got: ' + r2.stderr)
    assert.match(r2.stdout, /reused bundle\.tgz/)
    const afterManifest = fs.readFileSync(path.join(dir, 'labs/.eyes', 'manifest.yml'), 'utf8')
    assert.match(afterManifest, /^pin:\n  browser-image: UNSET-edit-me/m, 'the pin is preserved, not reset to nothing')
    assert.match(afterManifest, /^routes:/m, 'the route matrix survives a bundle-only re-seed')
    assert.strictEqual(
      afterManifest.slice(0, afterManifest.indexOf('browser-bundle:')),
      beforeManifest.slice(0, beforeManifest.indexOf('browser-bundle:')),
      'everything before the bundle row is byte-identical through a bundle-only re-init',
    )
  } finally {
    if (prev === undefined) delete process.env.EYESTRUCT_BUNDLE_CACHE
    else process.env.EYESTRUCT_BUNDLE_CACHE = prev
  }
})

test('bundle lane: tampered integrity marker refuses by name; a chrome-less bundle is a capability truth', () => {
  const cache = tmpdir()
  const gz = makeBundleTarball({ 'chrome-linux/chrome': 'fake twice' })
  const prev = process.env.EYESTRUCT_BUNDLE_CACHE
  process.env.EYESTRUCT_BUNDLE_CACHE = cache
  try {
    const dir = tmpdir()
    const r = run(['init', '--browser-bundle', gz], dir)
    assert.strictEqual(r.code, 0, 'got: ' + r.stderr)
    const prefix = /browser-bundle: bundle@([0-9a-f]{16})/.exec(
      fs.readFileSync(path.join(dir, 'labs/.eyes', 'manifest.yml'), 'utf8'))[1]

    // The cache is tampered: marker now disagrees with the recording.
    fs.writeFileSync(path.join(cache, prefix, bundleLib.MARKER), 'f'.repeat(64) + '\n')
    assert.throws(
      () => engine.findExec({ argv: [], pin: { 'browser-bundle': 'bundle@' + prefix } }),
      (err) => /MISSING_PINNED_BROWSER|integrity marker/.test(err.message),
    )

    // A malformed pin recording is a manifest truth, never a guessed exec.
    assert.throws(() => engine.findExec({ argv: [], pin: { 'browser-bundle': 'nonsense' } }), (err) => /MANIFEST_CORRUPT/.test(err.message))
  } finally {
    if (prev === undefined) delete process.env.EYESTRUCT_BUNDLE_CACHE
    else process.env.EYESTRUCT_BUNDLE_CACHE = prev
  }
})

test('bundle lane: a chrome SYMLINK in the archive is refused - the executor can only be a regular file', () => {
  const prev = process.env.EYESTRUCT_BUNDLE_CACHE
  process.env.EYESTRUCT_BUNDLE_CACHE = tmpdir()
  try {
    const dir = tmpdir()
    fs.mkdirSync(path.join(dir, 'chrome-linux64'), { recursive: true })
    fs.symlinkSync('/bin/true', path.join(dir, 'chrome-linux64', 'chrome'), 'file')
    fs.writeFileSync(path.join(dir, 'chrome-linux64', 'wrapper.sh'), 'placeholder')
    const gz = path.join(dir, 'symlink-bundle.tgz')
    const t = spawnSync('tar', ['-czf', gz, '-C', dir, 'chrome-linux64'], { encoding: 'utf8' })
    assert.strictEqual(t.status, 0)
    const r = run(['init', '--browser-bundle', gz], dir)
    assert.strictEqual(r.code, 2, 'got: ' + r.stderr)
    assert.match(r.stderr, /eyestruct\[MISSING_PINNED_BROWSER\]/)
    assert.match(r.stderr, /no chrome exec/)
  } finally {
    if (prev === undefined) delete process.env.EYESTRUCT_BUNDLE_CACHE
    else process.env.EYESTRUCT_BUNDLE_CACHE = prev
  }
})

test('bundle lane: a missing tarball is MISSING_INPUT, a chrome-less archive is a named capability refusal', () => {
  const prev = process.env.EYESTRUCT_BUNDLE_CACHE
  process.env.EYESTRUCT_BUNDLE_CACHE = tmpdir()
  try {
    const dir = tmpdir()
    const r = run(['init', '--browser-bundle', '/no/such/bundle.tgz'], dir)
    assert.strictEqual(r.code, 2)
    assert.match(r.stderr, /eyestruct\[MISSING_INPUT\]/)

    const plain = tmpdir()
    fs.writeFileSync(path.join(plain, 'not-chrome.txt'), 'x')
    const gz = path.join(plain, 'plain.tgz')
    spawnSync('tar', ['-czf', gz, '-C', plain, 'not-chrome.txt'], { encoding: 'utf8' })
    const r2 = run(['init', '--browser-bundle', gz], plain)
    assert.strictEqual(r2.code, 2)
    assert.match(r2.stderr, /eyestruct\[MISSING_PINNED_BROWSER\]/)
    assert.match(r2.stderr, /no chrome exec/)
  } finally {
    if (prev === undefined) delete process.env.EYESTRUCT_BUNDLE_CACHE
    else process.env.EYESTRUCT_BUNDLE_CACHE = prev
  }
})

test('bundle lane: the fd pin - a path swap after open cannot change the bytes the install receipts', () => {
  const prev = process.env.EYESTRUCT_BUNDLE_CACHE
  process.env.EYESTRUCT_BUNDLE_CACHE = tmpdir()
  try {
    const gzA = makeBundleTarball({ 'chrome-linux64/chrome': 'fake-chrome-from-the-opened-tarball' })

    // A genuine second tarball: same shape, genuinely different bytes.
    const other = tmpdir()
    fs.mkdirSync(path.join(other, 'chrome-linux64'), { recursive: true })
    fs.writeFileSync(path.join(other, 'chrome-linux64', 'chrome'), 'evil-chrome-never-extracted')
    const gzB = path.join(other, 'b.tgz')
    const tb = spawnSync('tar', ['-czf', gzB, '-C', other, 'chrome-linux64'], { encoding: 'utf8' })
    assert.strictEqual(tb.status, 0)
    assert.notStrictEqual(fs.readFileSync(gzA).toString('hex'), fs.readFileSync(gzB).toString('hex'),
      'the two tarballs must differ - otherwise the leg proves nothing (sanity)')

    // The classic hash-then-extract race panel, staged deterministically:
    // open A once, THEN swap the directory entry to B's inode. The old order
    // would hash A and extract B; the fd pin feeds tar the A file description
    // end to end, so the cache can only ever carry A's bytes.
    const fd = fs.openSync(gzA, 'r')
    fs.renameSync(gzB, gzA)
    const r = bundleLib.installOpen(fd, gzA)
    assert.strictEqual(path.basename(r.exec), 'chrome', 'the install receipt points at the exec')
    assert.strictEqual(fs.readFileSync(r.exec, 'utf8'), 'fake-chrome-from-the-opened-tarball',
      'the extracted bytes are the OPENED tarball, not the swapped one')
    assert.match(r.sha, /^[0-9a-f]{64}$/)

    // The swapped-in tarball installs under ITS OWN checksum when installed
    // from its new path (the rename moved it there) - the cache dirs stay
    // checksum-isolated (the same isolation the pack ledgers verify), so no
    // mixed receipt can exist.
    const rb = bundleLib.install(gzA)
    assert.notStrictEqual(rb.sha, r.sha, 'the swapped-in bytes hash differently from the opened ones')
    assert.strictEqual(fs.readFileSync(rb.exec, 'utf8'), 'evil-chrome-never-extracted')
  } finally {
    if (prev === undefined) delete process.env.EYESTRUCT_BUNDLE_CACHE
    else process.env.EYESTRUCT_BUNDLE_CACHE = prev
  }
})

test('bundle lane: sha256Fd lives on positioned reads - one fd can hash, then extract, without an offset jump', () => {
  const gz = makeBundleTarball({ 'chrome-linux64/chrome': 'offset-invariant-fixture' })
  const fd = fs.openSync(gz, 'r')
  try {
    const h1 = bundleLib.sha256Fd(fd)
    const h2 = bundleLib.sha256Fd(fd)
    assert.strictEqual(h2, h1, 'a second pass over the fd sees byte 0 again - the shared offset never advanced')
    assert.strictEqual(bundleLib.sha256File(gz), h1, 'the fd hash matches the path hash byte for byte')
  } finally {
    fs.closeSync(fd)
  }
})

test('engine rejects a malformed viewport with a named code', () => {
  assert.throws(() => engine.parseViewport('wide'), /BAD_VIEWPORT/)
  assert.throws(() => engine.parseViewport('10x10'), /BAD_VIEWPORT/)
})

test('sandbox policy: root keeps --no-sandbox, non-root tries chrome\'s own sandbox first with one named retry', () => {
  assert.deepStrictEqual(engine.launchAttempts(true), [true], 'root: flag on from the start')
  assert.deepStrictEqual(engine.launchAttempts(false), [false, true], 'non-root: sandbox live first, flag as the fallback')
})

test('mcp: a bare null frame is refused by a named -32600 reply, and the server keeps answering', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const { responses } = callMcp(dir, [
    null,
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
  ])
  const refusal = responses.find((m) => m.error)
  assert.ok(refusal, 'the null frame gets a JSON-RPC error reply, not a dead server')
  assert.strictEqual(refusal.error.code, -32600)
  const census = responses.find((m) => m.id === 2)
  assert.ok(census && census.result.tools.length > 0, 'the server is still alive after the hostile frame')
})

test('mcp: tools/call without a params object is a named -32602 refusal, not a crash', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const { responses } = callMcp(dir, [
    { jsonrpc: '2.0', id: 9, method: 'tools/call' },
    { jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} },
  ])
  const refusal = responses.find((m) => m.id === 9)
  assert.strictEqual(refusal.result.isError, true)
  assert.match(refusal.result.content[0].text, /params object/)
  const census = responses.find((m) => m.id === 10)
  assert.ok(census && census.result.tools.length > 0, 'the server survived the paramless call')
})

test('mcp: a frame bomb (bytes without a newline) is refused by a named -32700 reply at the buffer cap, and the process drops (bounded, never an OOM)', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const { spawnSync } = require('node:child_process')
  // 2 MiB of no-newline 'a' - double the transport cap. The honest refusal
  // is a named -32700 reply and a bounded process drop; the old behavior was
  // unbounded string growth (an OOM the newline-delimited contract never
  // asked for). The triple check: named reply, exit 1 (a refusal drop, not
  // clean EOF), and the whole spawn finishes fast (spawnSync only returns
  // once the child closed - a hang would time out the suite instead).
  const r = spawnSync(process.execPath, [BIN, 'mcp'], { cwd: dir, input: 'a'.repeat(2 * 1024 * 1024), encoding: 'utf8' })
  const lines = String(r.stdout || '').trim().split('\n').filter(Boolean)
  const refusal = lines.length ? JSON.parse(lines[lines.length - 1]) : null
  assert.ok(refusal && refusal.error, 'the flood gets a JSON-RPC error reply, not silence or an OOM kill')
  assert.strictEqual(refusal.error.code, -32700)
  assert.match(refusal.error.message, /newline buffer cap/)
  assert.strictEqual(r.status, 1, 'the transport drops as a named refusal (exit 1), not a clean EOF (exit 0)')
  // The SAME byte count framed as newline-delimited garbage stays the old,
  // bounded behavior - per-line parse-error replies, clean EOF. The cap is a
  // message-size bound, never a byte-count limit.
  const framed = spawnSync(process.execPath, [BIN, 'mcp'], { cwd: dir, input: ('a'.repeat(65536) + '\n').repeat(32), encoding: 'utf8' })
  const framedLines = String(framed.stdout || '').trim().split('\n').filter(Boolean)
  assert.ok(framedLines.length > 0, 'framed hostile lines still get their per-line refusals')
  assert.strictEqual(framed.status, 0, 'EOF after framed lines is still a clean transport end')
})

maybeBrowser('look refuses a theme outside dark|light with a named code', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r = run(['look', FIXTURE, '--theme', 'sepia'], dir)
  assert.strictEqual(r.code, 1)
  assert.match(r.stderr, /BAD_THEME/)
})

// -- MCP surface: same call surface, JSON-RPC over stdio. Framing tests,
// not transport worship: handshake, tool census, silent notifications,
// named reasons as tool errors, and stdout capture (a CLI print inside the
// transport would arrive as a parse error on the client).

function callMcp(cwd, messages) {
  const { spawnSync } = require('node:child_process')
  const stdin = messages.map((m) => JSON.stringify(m) + '\n').join('')
  const r = spawnSync(process.execPath, [BIN, 'mcp'], { cwd, input: stdin, encoding: 'utf8' })
  const responses = []
  for (const line of String(r.stdout || '').trim().split('\n')) {
    if (!line) continue
    responses.push(JSON.parse(line))
  }
  return { responses, code: r.status }
}

maybeBrowser('mcp: handshake + tool census + named reason as tool error', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const { responses } = callMcp(dir, [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'adopt', arguments: { artifact: 'home/x.png' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ledger_list', arguments: {} } },
  ])
  const init = responses.find((m) => m.id === 1)
  assert.strictEqual(init.result.serverInfo.name, 'eyestruct')
  assert.ok(init.result.capabilities.tools)
  const census = responses.find((m) => m.id === 2)
  const names = census.result.tools.map((t) => t.name)
  for (const expected of ['look', 'diff', 'adopt', 'ratify', 'gate', 'raster', 'walk', 'ledger_list', 'ledger_show']) {
    assert.ok(names.includes(expected), `tool ${expected} missing from census`)
  }
  const adoptNoNote = responses.find((m) => m.id === 3)
  assert.strictEqual(adoptNoNote.result.isError, true)
  assert.match(adoptNoNote.result.content[0].text, /ADOPT_NOTE_REQUIRED/)
  const ledger = responses.find((m) => m.id === 4)
  assert.ok(!ledger.result.isError, 'happy-path tool calls never set isError')
  assert.strictEqual(JSON.parse(ledger.result.content[0].text).length, 0)
})

maybeBrowser('mcp: gate output is captured, never written raw into the transport', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const { responses } = callMcp(dir, [
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'gate', arguments: {} } },
  ])
  const gate = responses.find((m) => m.id === 7)
  assert.ok(!gate.result.isError)
  const text = JSON.parse(gate.result.content[0].text)
  assert.strictEqual(text.code, 0)
  assert.match(String(text.gate.verdict || ''), /all explained/)
})

maybeBrowser('ratify cuts the canon the route row asks for, and walk pairs with it (eyestruct#78)', async () => {
  const dir = tmpdir()
  run(['init'], dir)
  const mfile = path.join(dir, 'labs/.eyes', 'manifest.yml')
  const eyes = path.join(dir, 'labs/.eyes')
  // walk and ratify both want an http(s) surface or --serve; the fixture is
  // one page, so stand it up as a served tree rather than hand-rolling a server.
  const dist = path.join(dir, 'dist')
  fs.mkdirSync(dist, { recursive: true })
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'look-fixture.html'), path.join(dist, 'index.html'))

  // One route, cut with the annotation off, via the committed key.
  fs.writeFileSync(
    mfile,
    fs.readFileSync(mfile, 'utf8').replace(/- path: \/  /, '- path: /  overlay: clean  ')
  )

  const w = run(['walk', '--serve', 'dist', '--viewport', '800x600'], dir)
  assert.strictEqual(w.code, 0, w.stderr)
  const cand = path.join(dir, 'labs/.eyes-candidates')
  const cleanCand = fs.readFileSync(path.join(cand, fs.readdirSync(cand).find((f) => f.endsWith('.png'))))

  // The clean candidate must differ from the annotated default on this
  // fixture (the overlay really is pixels), or the rest proves nothing.
  const dirty = await engine.capture({ url: 'file://' + path.join(dist, 'index.html'), argv: [], pin: {}, viewport: '800x600' })
  assert.ok(!cleanCand.equals(Buffer.from(dirty.png)), 'the clean walk candidate is byte-identical to an annotated frame - the key did not reach the engine')

  // Install that candidate as canon and let ratify reproduce it. A route
  // reading `overlay: clean` must reproduce its OWN frame byte-identically;
  // if ratify ignored the key it would capture annotated pixels and read
  // DIFFERS forever, which is exactly the trap #78 describes.
  const slot = path.join(eyes, 'home', 'desktop-1280')
  fs.mkdirSync(slot, { recursive: true })
  fs.writeFileSync(path.join(slot, 'current.png'), cleanCand)
  const r = run(['ratify', '--serve', 'dist', '--viewport', '800x600'], dir)
  assert.strictEqual(r.code, 0, `ratify could not reproduce its own clean canon:\n${r.stdout}\n${r.stderr}`)
  assert.ok(!/DIFFERS/.test(r.stdout + r.stderr), 'a clean canon read DIFFERS against itself')

  // And the pairing the walk row advertises is the file ratify just proved.
  const wj = JSON.parse(run(['walk', '--serve', 'dist', '--viewport', '800x600', '--json'], dir).stdout)
  assert.strictEqual(wj.rows[0].baseline, path.join('labs/.eyes', 'home', 'desktop-1280', 'current.png'))
  fs.rmSync(dir, { recursive: true, force: true })
})

maybeBrowser('ratify: byte-identical slots ride append-only rows; drift is named, never edited', () => {
  const dir = tmpdir()
  run(['init'], dir)
  const r1 = run(['look', FIXTURE, '--viewport', '800x600'], dir)
  assert.strictEqual(r1.code, 0)
  const cand = fs.readdirSync(path.join(dir, 'labs/.eyes-candidates')).find((f) => f.endsWith('.png'))
  const slotDir = path.join(dir, 'labs/.eyes')
  // tamper: a DIFFERENT baseline must be un-verifiable, not auto-adopted
  fs.writeFileSync(path.join(slotDir, 'hand-write-tampered.png'), Buffer.alloc(2048, 7))
  run(['adopt', 'hand-write-tampered.png', '--note', 'a tampered canon row the pinned env cannot reproduce'], dir)
  const r = run(['ratify', 'file:///nowhere.anchor'], dir)
  // The manifest's seeded route path (/) does not resolve on file:// ->
  // capture fails per-surface; what must hold is that NOTHING was ratified
  // and the exit contract named the drift, with the ledger append-only.
  assert.ok([0, 1].includes(r.code))
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'labs/.eyes', 'ledger.json'), 'utf8'))
  assert.ok(!ledger.some((row) => row.type === 'ratify'), 'ratify must not forge proof rows for drifted canon')
})

// The walk concurrency lane's browser half: a real multi-route walk raced
// N-wide must land the SAME candidates, in the SAME order, as the serial
// walk - process-per-look holds (each capture its own browser), and the
// pool only schedules WHO runs next, never HOW a capture runs.
//
// The fixture is served from a SEPARATE process: run() is execFileSync, so
// an in-process server would be starved by the blocked event loop and every
// capture would time out. A spawned static server keeps answering.
function spawnStaticServer(root) {
  const { spawn } = require('node:child_process')
  return new Promise((resolve, reject) => {
    const srv = spawn(process.execPath, ['-e', [
      "const http=require('http'),fs=require('fs'),path=require('path')",
      "const root=process.argv[1]",
      "const s=http.createServer((req,res)=>{const f=path.join(root,req.url==='/'?'index.html':req.url);fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end()}res.writeHead(200,{'content-type':'text/html'});res.end(d)})})",
      "s.listen(0,'127.0.0.1',()=>process.stdout.write(String(s.address().port)))",
    ].join(';'), root], { stdio: ['ignore', 'pipe', 'inherit'] })
    let buf = ''
    srv.stdout.on('data', (d) => {
      buf += d
      const n = Number(buf.trim())
      if (Number.isInteger(n) && n > 0) resolve({ port: n, close: () => srv.kill() })
    })
    srv.on('error', reject)
  })
}

maybeBrowser('walk --serve: the verb stands up the baked tree itself and captures every route (no external server, no sleep)', async () => {
  // The consumer receipt (creadev's eyes-ratify): the CI hand-rolled
  // `http-server dist & sleep 3`, and a cold npx install raced the sleep.
  // --serve removes the shape entirely: the verb owns the tree, waits on
  // the readiness promise, and captures against the real loopback URL.
  const served = fs.mkdtempSync(path.join(os.tmpdir(), 'eyestruct-serve-'))
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'look-fixture.html'), path.join(served, 'index.html'))
  try {
    const dir = tmpdir()
    run(['init'], dir)
    const m = path.join(dir, 'labs/.eyes', 'manifest.yml')
    const text = fs.readFileSync(m, 'utf8').replace(/routes:\n[\s\S]*$/, [
      'routes:',
      '  - path: /  view: desktop-1280  theme: dark  viewport: 800x600',
      '  - path: /  view: mobile-390   theme: dark  viewport: 800x600',
    ].join('\n') + '\n')
    fs.writeFileSync(m, text)
    // The served tree is the fixture dir; --serve resolves it and listens.
    const r = run(['walk', '--serve', served, '--json'], dir)
    assert.strictEqual(r.code, 0, 'walk --serve should succeed: ' + r.stderr)
    const rows = JSON.parse(r.stdout).rows
    assert.strictEqual(rows.length, 2, 'both routes must be captured')
    for (const row of rows) {
      assert.ok(fs.readFileSync(path.join(dir, row.file)).length > 0, `${row.file} must hold real bytes`)
    }
  } finally {
    fs.rmSync(served, { recursive: true, force: true })
  }
})

maybeBrowser('walk: --concurrency races the captures but the rows stay original-order and byte-stable', async () => {
  const served = fs.mkdtempSync(path.join(os.tmpdir(), 'eyestruct-walk-'))
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'look-fixture.html'), path.join(served, 'index.html'))
  const server = await spawnStaticServer(served)
  try {
    const dir = tmpdir()
    run(['init'], dir)
    // Seed a small manifest with three routes against the served fixture.
    // Two themes on the same path exercise the x-theme axis too.
    const base = `http://127.0.0.1:${server.port}`
    const m = path.join(dir, 'labs/.eyes', 'manifest.yml')
    const text = fs.readFileSync(m, 'utf8').replace(/routes:\n[\s\S]*$/, [
      'routes:',
      '  - path: /  view: desktop-1280  theme: dark  viewport: 800x600',
      '  - path: /  view: desktop-1280  theme: light viewport: 800x600',
      '  - path: /  view: mobile-390   theme: dark  viewport: 800x600',
    ].join('\n') + '\n')
    fs.writeFileSync(m, text)

    const serial = run(['walk', base, '--concurrency', '1', '--json'], dir)
    assert.strictEqual(serial.code, 0, 'serial walk should succeed: ' + serial.stderr)
    const serialRows = JSON.parse(serial.stdout).rows
    assert.strictEqual(serialRows.length, 3, 'three seeded routes must be walked')
    const serialBytes = serialRows.map((r) => fs.readFileSync(path.join(dir, r.file)))

    // Wipe the candidates and re-walk raced 3-wide.
    fs.rmSync(path.join(dir, 'labs/.eyes-candidates'), { recursive: true, force: true })
    const raced = run(['walk', base, '--concurrency', '3', '--json'], dir)
    assert.strictEqual(raced.code, 0, 'raced walk should succeed: ' + raced.stderr)
    const racedRows = JSON.parse(raced.stdout).rows

    // Same rows, same order - the pool writes results back at the original index.
    assert.deepStrictEqual(racedRows.map((r) => r.file), serialRows.map((r) => r.file), 'raced walk reordered the candidates')
    // Same pixels: process-per-look means each capture is independent, so
    // racing must not change a single byte of any candidate.
    racedRows.forEach((r, i) => {
      assert.ok(fs.readFileSync(path.join(dir, r.file)).equals(serialBytes[i]), `candidate ${r.file} differs between serial and raced`)
    })
  } finally {
    server.close()
    fs.rmSync(served, { recursive: true, force: true })
  }
})
