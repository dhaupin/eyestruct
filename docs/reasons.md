---
permalink: reasons/
layout: default
title: Reason codes
description: Every named refusal eyestruct can emit - the 0-1-2 exit contract, the full reason-code table, and how failures print. No bare stack traces ever leave the CLI.
---

# Reason codes

Failures never improvise: every nonzero exit prints a NAME and a one-line explanation, in prose and in `--json`. The shape is always the same:

```text
eyestruct[CODE]: one-line explanation - extra context when the CLI has it
```

The exit contract has three levels:

| exit | meaning |
|-------|-----------|
| `0` | green, or a result fully explained |
| `1` | drift or refusal with a reason-code |
| `2` | setup or capability trouble (missing manifest, missing pinned browser) |

Inside the library, `fail()` throws; only the CLI boundary owns the process and converts the error into the exit contract. That is why an in-process caller (the MCP server, the test battery) dies with a named error instead of killing the whole runner.

## Capability and setup (exit 2)

| code | one-line meaning |
|--------|--------------------|
| `MISSING_MANIFEST` | no `labs/.eyes/manifest.yml` - run `eyestruct init` first |
| `MANIFEST_CORRUPT` | the manifest does not parse as the pin + route matrix schema |
| `LEDGER_CORRUPT` | the ledger file is not parseable append-only JSON rows |
| `LEDGER_MISSING` | the stated `--ledger` path does not exist - run init or point at a real ledger file |
| `MISSING_PINNED_BROWSER` | the pinned browser is not installed on this machine |
| `MISSING_RENDER` | no raster renderer available (install the optional @resvg/resvg-js package) |
| `MISSING_INPUT` | a stated input file does not exist or is not readable (the `LEDGER_MISSING` shape, for artifact inputs) |
| `PACKSTRUCT_MISSING` | packstruct is not installed in this repo - the pack lint lane never downloads one at request time |
| `MCP_POST_MVP` | the MCP surface lands after the CLI receipts are proven |
| `SESSION_UNREACHABLE` | the live session endpoint could not be reached - start the browser with remote debugging open, or drop `--session` |

## Drift and refusals (exit 1)

| code | one-line meaning |
|--------|--------------------|
| `UNKNOWN_COMMAND` | not an eyestruct command |
| `UNKNOWN_FLAG` | not a flag this verb knows - a flag that does nothing is a lie, never a silent no-op |
| `UNRECORDED` | a committed `labs/.eyes/` artifact has no ledger row explaining it |
| `DANGLING_ROW` | a ledger row references an artifact that is missing or is not a file (a slot directory explains nothing) |
| `ADOPT_TARGET_NOT_ARTIFACT` | adopt targets name captures, never slots - a route/slot name is a directory the gate can never match; the row must name the capture itself (`<slot>/current.png`) |
| `PIN_MISMATCH` | capture ran on a pin other than the manifest baseline pin |
| `ADOPT_NOTE_REQUIRED` | adopt requires `--note` explaining the change |
| `UNSAFE_TEXT` | a text field carries a control character that would poison downstream readers |
| `UNSAFE_PATH` | a ledger artifact path escapes the eyes home - paths are eyes-relative, never absolute, never carrying `..` segments |
| `NO_BASELINE` | no committed baseline to diff against - capture with `look` then `adopt` |
| `ROW_MISSING` | no ledger row carries the stated id - a lookup miss, not a dangling artifact reference |
| `BAD_FLAG_VALUE` | the stated flag value is not one this verb takes - the detail names the shape it wants (an empty value, a non-enum format, a webp-only quality, an uncomposeable pair) |
| `BAD_VIEWPORT` | viewport must be WxH within the sane range |
| `BAD_THEME` | theme must be dark or light |
| `CAPTURE_BLOCKED` | the pinned browser could not complete the capture - the detail names the binary, the browser's own message, and (when the frame detached) the chrome-headless-shell hint, with a tail of the browser's stderr (eyestruct #53) |
| `CAPTURE_TOO_SKELETAL` | the capture is implausibly small (a blank frame is not a look) |
| `SESSION_NO_PAGE` | no open http(s)/file page in that session is a capture target - `--session-target` must match one |
| `CROP_TARGET_MISSING` | the `--region` selector matched nothing on the page |
| `CROP_TOO_BIG` | the `--region` selector is over the cheap-layer size cap |
| `RASTER_BAD_XML` | the artifact does not parse as strict SVG or XML |
| `RASTER_CANVAS` | the SVG declares a render canvas over the raster cap - a giant canvas is an allocation bomb, refused before the renderer loads |
| `RASTER_TOO_LARGE` | the artifact is over the raster byte cap - a giant payload is a parse bomb, refused before the renderer loads |
| `RASTER_TRIVIAL` | the artifact rendered to nothing or an implausibly small payload |
| `WALK_EMPTY` | the manifest declares no routes to walk - a comment-only file parses as zero routes (the literal routes: header row is required) |

## Triage cheat sheet

| you saw | likely cause | next move |
|-----------|----------------|---------------|
| `UNRECORDED` | pixels changed without an `adopt` row | run `look` + `diff`, then `adopt --note` for the real change |
| `ADOPT_TARGET_NOT_ARTIFACT` | adopt took the slot, not the capture | append `<slot>/current.png`; the slot alone is a directory no row can explain (creadev bootstrap receipt) |
| `DANGLING_ROW` | the row explains a file git no longer has | restore the file or rewrite history through the ledger, never past it |
| `LEDGER_CORRUPT` / `MANIFEST_CORRUPT` | truncation or a bad merge | fix the file from git; the reader never guesses past a bad row |
| `UNSAFE_PATH` | a hand-edited or hostile ledger row aims gate/diff outside the eyes home | rewrite the artifact path eyes-relative; the reader refuses, it never resolves escapes |
| `MISSING_PINNED_BROWSER` | machine has no pinned chrome | install the manifest's `pin.browser-image` version; full chrome (`puppeteer browsers install chrome`) is the reliable choice for `spot`/`look` - chrome-headless-shell is driven with old headless and can frame-detach (eyestruct #53) |
| `PACKSTRUCT_MISSING` | packstruct devDep missing | `npm i -D packstruct@<exact>` |

This page mirrors `lib/reasons.js` - the CODES + REASONS tables it emits from. Disagreement means the page is stale and the lib wins.

## The stability law for this table

The code set freezes at 1.0.0 under the same rule the CLI verbs and the MCP tools carry: additive-first within 1.x (a new code is a minor bump plus a row here in the same commit), never a removal or a re-spelled semantic inside 1.x - those ride 2.0. The exit contract (0 green and explained / 1 drift and refusal / 2 setup and capability) is frozen for the life of 1.x. The count census in the battery compares any hand-copy code count against `Object.keys(CODES).length`, so the stale drift class cannot re-form here either.
