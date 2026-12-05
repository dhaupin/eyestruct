---
permalink: discussions/announcing-v1.5.0/
layout: default
title: Announcing v1.5.0
description: v1.5.0 is the hardening cut - an ESM entry without breaking CJS, a raster byte cap, input refusals in the static server and the bundle extractor, and a validated browser pin.
version: 1.5.0
---

# Announcing v1.5.0

eyestruct is eyes for production agents: capture, diff, adopt, and ratify what a surface actually looks like. v1.5.0 is the hardening cut. The public surface does not move - the verbs, MCP tools, schemas, and reason codes keep their names and shapes - while the lanes that read committed input stop assuming it is well formed. The package gains an ESM entry, `raster` refuses an artifact over a byte cap before the renderer loads, the static server and the bundle extractor refuse malformed input instead of crashing or unpacking it, and a committed `pin.browser-exec` is validated as an executable file. The reason table gains one code.

```bash
npm i -g eyestruct
```

## An ESM entry, without breaking CJS

`import eyestruct from 'eyestruct'` now resolves to `lib/index.mjs`, a wrapper that re-exports the CommonJS surface key for key. The `exports` map carries `import`, `require`, and `default`, so an ESM consumer gets a real module entry and a CJS consumer keeps the path it already had. The implementation stays CommonJS on purpose: the pack campaign loads pack entries with `require()`, and the `node >=18` floor cannot `require(esm)`, so a full `type: module` flip would break the packs before it helped a consumer. A parity test refuses an export that lands in `lib/index.js` without landing in the wrapper, so the two entries cannot drift.

## A byte cap before the renderer loads

The canvas cap already stopped an allocation bomb: an SVG that declares a 200,000-pixel canvas is refused before a renderer can allocate it. A giant file is the other shape of the same attack - a parse bomb - and it reached the renderer because nothing measured the bytes first. `raster` now refuses an artifact over 2 MiB with `RASTER_TOO_LARGE` (exit 1) before the renderer module loads, so the verdict is identical on machines with and without the optional raster dependency. The code rides the `eye-adapter` refusal-grammar carrier case first, and `docs/reasons.md` plus the census move in the same change.

## The server and the extractor refuse instead of crashing

A malformed `_headers` file could make `res.writeHead` throw on every request, which turned a committed file into a denial of service against the loopback server. The parse now refuses at read time (`BAD_FLAG_VALUE` / `UNSAFE_TEXT`) instead of letting the error surface as a crash. `serve-dist` also answers `405` with `Allow: GET, HEAD` for anything that is not a GET or a HEAD, rather than serving the body for a POST or a PUT.

The bundle extractor lists before it unpacks. Absolute, drive-lettered, and `..`-carrying tar entries are refused before extraction, so bsdtar on macOS gets the guard GNU tar already applies. The MCP adopt lane runs the same escape and shape checks as the CLI, so it cannot record a slot-name row the CLI would refuse.

## The committed pin is validated

`pin.browser-exec` names a binary the engine launches. The manifest is trusted because it is reviewed, but a pin that named a directory or a non-executable path failed inside the launcher with a generic error. `findExec` now refuses that path at resolution with `MISSING_PINNED_BROWSER`, before the launch, and `AGENTS.md` records the boundary plainly: point the pin at a browser, never a shell.

## Upgrading

Nothing in the existing CLI surface, the reason codes, the MCP tools, or the schemas is removed or re-spelled. The ESM entry and the `RASTER_TOO_LARGE` refusal are additive; the server, extractor, adopt, and pin changes tighten refusals on input that was already invalid. The current census: 34 reason codes and 48 pack verdicts.

## Links

- Repo and docs: https://github.com/dhaupin/eyestruct / https://docs.creadev.org/eyestruct
- Release posts: https://docs.creadev.org/eyestruct/discussions
- Changelog: https://github.com/dhaupin/eyestruct/blob/main/CHANGELOG.md
- Issues: https://github.com/dhaupin/eyestruct/issues
