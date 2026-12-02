---
permalink: discussions/announcing-v1.4.0/
layout: default
title: Announcing v1.4.0
description: v1.4.0 captures a page a live browser is already showing, cuts canon without the annotation overlay, names the baseline each walk candidate pairs with, and brings the release posts back into the sitemap.
version: 1.4.0
---

# Announcing v1.4.0

eyestruct is eyes for production agents: capture, diff, adopt, and ratify what a surface actually looks like. v1.4.0 is the session-and-canon cut: the capture surface can address a browser that is already open, a route can cut its canon without the mapping overlay, and `walk` tells you which committed frame it is comparing against. The existing CLI verbs, MCP tools, and schemas keep their names and shapes; the additions are additive, and the reason table gains two codes.

```bash
npm i -g eyestruct
```

## Capture a page a session is already showing

`spot` was URL-only: launch, navigate, screenshot. A session whose state lives in a sequence of interactions - a game client, a canvas, a form you filled in - cannot be addressed by URL, so a consumer had to invent its own capture path. `spot --session <ws-endpoint-or-cdp-url>` now connects to a running browser, picks the page (`--session-target SUB` by URL substring; only real `http(s)`/`file:` pages are targets), and captures the current DOM with the same one-evaluate map and screenshot body URL mode uses.

It leaves the browser as it found it: the overlay element is removed after the shot and the browser is disconnected, never closed. An absent `--viewport` keeps and reports the page's own size; a stated one is applied. `--headers`/`--cookie` refuse, because a live session is already authenticated. The refusals are named: `SESSION_UNREACHABLE` (exit 2) and `SESSION_NO_PAGE` (exit 1). The MCP `spot` tool carries `session`/`session_target`; `url` and `session` are alternatives.

The receipt is a real headless session that mutates the page after load: the capture sees the mutation with `window.__mutations` still standing, which a navigation would have reset.

## Cut canon without the overlay

The element-id overlay is a mapping aid, not part of the page - but it was baked into every committed baseline, so a consumer gating on the page's own pixels had no way to cut canon without it. A route row now carries `overlay: clean` to cut that route's canon (and its walk candidate) with the annotation off. It is a route key, not a flag: canon is a committed artifact, so the decision travels with the route rather than depending on who ran the cut.

`ratify`, `walk`, and the MCP lane all read it through one owner (`manifest.noOverlayFor`), so a candidate can never be cut differently from the canon it pairs with. The vocabulary is exactly `clean` and `annotated`; anything else refuses `MANIFEST_CORRUPT`. Absent the key, every lane keeps the annotated default, so existing canon stays byte-identical.

## `walk --json` names the baseline

`walk` named candidates after the manifest slot while baselines were named after the route, so pairing the two meant re-reading `manifest.yml` and re-deriving the canon directory rule at review time. Each `--json` row now carries `baseline`: the committed `labs/.eyes/<slot>/<view>/current.png` the candidate is meant to be compared against, or `null` when that slot has no committed frame yet - so "nothing to compare" never reads like "compared and identical". The printed line carries the same pairing (`vs <baseline>`, or `(no baseline)`).

## The docs lane catches up

The release posts had gone dark: four versions shipped with no `announcing-vX.Y.Z.md`, and every post that did exist carried a dotted, slashless permalink that Jekyll emitted as an extensionless file, so freestruct never saw it - no sitemap `<loc>`, no og/canonical/JSON-LD tags, even though the page served 200. The posts are backfilled (one per shipped version), every permalink carries the trailing slash, and two tests hold the shape: a source scan that reds on a slashless post, and an engine test over a synthetic `_site` that proves the trailing-slash page is listed while the extensionless one is not. The index is now a release-announcements table, newest first, with the npm publish date and one line on what each release carried.

The npm parity gate also had no teeth: it asked whether *any* surface linked the package, so dropping the link from the docs layout left it green while a nav file still had one. It now checks each named surface on its own and resolves the literal, `site.npm_url`, and `site.title` forms to their source of truth. Two mutation tests prove it bites.

## Upgrading

Nothing in the existing CLI surface, the reason codes, the MCP tools, or the schemas is removed or re-spelled. `spot --session`, `overlay: clean`, and the `walk --json` `baseline` field are additive, and the two session refusals join the reason table. A route that does not set `overlay: clean` keeps the annotated canon it has; a consumer that parses `walk --json` gains a field. The current census: 33 reason codes and 48 pack verdicts.

## Links

- Repo and docs: https://github.com/dhaupin/eyestruct / https://docs.creadev.org/eyestruct
- Release posts: https://docs.creadev.org/eyestruct/discussions
- Changelog: https://github.com/dhaupin/eyestruct/blob/main/CHANGELOG.md
- Issues: https://github.com/dhaupin/eyestruct/issues
