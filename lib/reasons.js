// Named reason-codes + the exit contract. No bare stack traces leave the CLI:
// failures print a NAME and a one-line explanation, in prose and in --json.
//
// fail() THROWS a FailError instead of process.exit: a library must never own
// process lifetime (an in-process caller - a unit test, the future MCP server
// - died with the whole runner otherwise). The CLI boundary converts the
// error into the exit contract; only the boundary exits.
//
// Exit contract (prd-eyes "Design rulings"):
//   0  green, or a result that is fully explained
//   1  drift/refusal with a reason-code
//   2  setup/capability error (missing manifest, missing pinned browser)

'use strict'

const CODES = {
  UNKNOWN_COMMAND: 1,
  UNKNOWN_FLAG: 1,
  MISSING_MANIFEST: 2,
  MISSING_PINNED_BROWSER: 2,
  MISSING_RENDER: 2,
  MISSING_INPUT: 2,
  LEDGER_CORRUPT: 2,
  MANIFEST_CORRUPT: 2,
  UNRECORDED: 1,
  DANGLING_ROW: 1,
  PIN_MISMATCH: 1,
  ADOPT_NOTE_REQUIRED: 1,
  ADOPT_TARGET_NOT_ARTIFACT: 1,
  RASTER_BAD_XML: 1,
  LEDGER_MISSING: 2,
  PACKSTRUCT_MISSING: 2,
  RASTER_TRIVIAL: 1,
  RASTER_CANVAS: 1,
  RASTER_TOO_LARGE: 1,
  WALK_EMPTY: 1,
  CROP_TARGET_MISSING: 1,
  CROP_TOO_BIG: 1,
  BAD_VIEWPORT: 1,
  BAD_THEME: 1,
  BAD_FLAG_VALUE: 1,
  CAPTURE_BLOCKED: 1,
  CAPTURE_TOO_SKELETAL: 1,
  NO_BASELINE: 1,
  ROW_MISSING: 1,
  UNSAFE_TEXT: 1,
  UNSAFE_PATH: 1,
  MCP_POST_MVP: 2,
  SESSION_UNREACHABLE: 2,
  SESSION_NO_PAGE: 1,
}

const REASONS = {
  UNKNOWN_COMMAND: 'not an eyestruct command',
  UNKNOWN_FLAG: 'not a flag this verb knows - a flag that does nothing is a lie, never a silent no-op',
  MISSING_MANIFEST: 'no labs/.eyes/manifest.yml - run `eyestruct init` first',
  MISSING_PINNED_BROWSER: 'the pinned browser is not installed on this machine',
  MISSING_RENDER: 'no raster renderer available (install the optional @resvg/resvg-js package)',
  MISSING_INPUT: 'a stated input file does not exist or is not readable (the LEDGER_MISSING shape, for artifact inputs)',
  LEDGER_CORRUPT: 'the ledger file is not parseable append-only JSON rows',
  LEDGER_MISSING: 'the stated --ledger path does not exist - run init or point at a real ledger file',
  PACKSTRUCT_MISSING: 'packstruct is not installed in this repo - the pack lint lane never downloads one at request time',
  MANIFEST_CORRUPT: 'the manifest does not parse as the pin + route matrix schema',
  UNRECORDED: 'a committed labs/.eyes/ artifact has no ledger row explaining it',
  DANGLING_ROW: 'a ledger row references an artifact that is missing or is not a file (a slot directory explains nothing)',
  PIN_MISMATCH: 'capture ran on a pin other than the manifest baseline pin',
  ADOPT_NOTE_REQUIRED: 'adopt requires --note explaining the change',
  ADOPT_TARGET_NOT_ARTIFACT: 'adopt targets must name capture artifacts, not slots - a slot name (route/view) is a directory the gate can never match; use <slot>/current.png',
  RASTER_BAD_XML: 'the artifact does not parse as strict SVG/XML',
  RASTER_TRIVIAL: 'the artifact rendered to nothing or an implausibly small payload',
  RASTER_CANVAS: 'the SVG declares a render canvas over the raster cap - a giant canvas is an allocation bomb, narrows refused before the renderer loads',
  RASTER_TOO_LARGE: 'the artifact is over the raster byte cap - a giant payload is a parse bomb, refused before the renderer loads',
  WALK_EMPTY: 'the manifest declares no routes to walk - a comment-only file parses as zero routes (the literal routes: header row is required)',
  CROP_TARGET_MISSING: 'the --region selector matched nothing on the page',
  CROP_TOO_BIG: 'the --region selector is over the cheap-layer size cap',
  BAD_VIEWPORT: 'viewport must be WxH within the sane range',
  BAD_THEME: 'theme must be dark|light',
  BAD_FLAG_VALUE: 'the stated flag value is not one this verb takes - the detail names the shape it wants',
  CAPTURE_BLOCKED: 'the pinned browser could not complete the capture',
  CAPTURE_TOO_SKELETAL: 'the capture is implausibly small (a blank frame is not a look)',
  NO_BASELINE: 'no committed baseline to diff against - capture with `look` then `adopt`',
  ROW_MISSING: 'no ledger row carries the stated id - a lookup miss, not a dangling artifact reference',
  UNSAFE_TEXT: 'a text field carries a control character that would poison downstream readers',
  UNSAFE_PATH: 'a ledger artifact path escapes the eyes home - paths are eyes-relative, never absolute, never carrying .. segments',
  MCP_POST_MVP: 'the MCP surface lands after the CLI receipts are proven',
  SESSION_UNREACHABLE: 'the live session endpoint could not be reached - start the browser with remote debugging open, or drop --session',
  SESSION_NO_PAGE: 'no open http(s)/file page in that session is a capture target - --session-target must match one',
}

function emit(code, extra) {
  const reason = REASONS[code] || code
  const line = `eyestruct[${code}]: ${reason}${extra ? ' - ' + extra : ''}`
  return { exit: CODES[code] === undefined ? 1 : CODES[code], code, line }
}

class FailError extends Error {
  constructor(code, extra) {
    const out = emit(code, extra)
    super(out.line)
    this.name = 'FailError'
    this.code = code
    this.exit = out.exit
  }
}

/** Refuse with a named reason-code. Throws; the CLI boundary exits. */
function fail(code, extra) {
  throw new FailError(code, extra)
}

module.exports = { CODES, REASONS, emit, fail, FailError }
