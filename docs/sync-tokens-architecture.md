# Sync Tokens — How It Works (Developer Guide)

Status: Active
Last updated: 2026-12-13
Companion user guide: [`sync-tokens.md`](./sync-tokens.md)

This document is for engineers working on the **Sync Tokens** tab. It covers
the data flow, the module boundaries, the message protocol, and the non-obvious
decisions. Read this before changing anything in the export pipeline.

## At a glance

Sync Tokens exports Figma Variable collections as CSS, Markdown, JSON, SCSS,
Tailwind, or Nested TypeScript files. The work splits cleanly into three layers, matching the rest
of the plugin:

```text
UI (src/ui.tsx)               user picks collections + options
   │  emit PREVIEW_TOKENS / EXPORT_TOKENS
   ▼
Backend (src/main/token-adapter)  reads Figma Variables API → pure domain model
   │  emit *_TOKENS_RESULT (content + preflight data per file)
   ▼
UI (src/ui-controller.ts)     zips the files, triggers a download
```

The key rule: **the Figma Variables API is only touched in
`src/main/token-adapter.ts`**. Everything that transforms variable data into
output files lives in a pure, Figma-runtime-free module (`src/sync-tokens/`)
that the unit tests exercise directly. This mirrors the `semantic/` and
`inspect/` layering.

## Module map

| File | Role |
| --- | --- |
| `src/sync-tokens/types.ts` | Pure domain model. Zero `@figma/plugin-typings` imports. Defines the value kinds, including `easing`, `timing`, and `composed-color` (`EasingValue`, `ComposedColorValue`). |
| `src/color-profile.ts` | Pure sRGB normalization (`normalizeColorToSrgb`): SRGB, Display P3, HSL, HSB, OKLab, and OKLCH sources → sRGB. No Figma typings or runtime APIs; it compiles under the test project and is shared by the token, documentation, and Design Health adapters. |
| `src/main/color-profile.ts` | `readDocumentColorProfile()` — defensive reader of `figma.root.documentColorProfile`; unknown or missing values fall back to `LEGACY`, which is treated as sRGB. |
| `src/sync-tokens/serialize.ts` | Pure transforms: name → CSS ident, color → css, number → rem, duration → CSS time, easing → CSS timing function, composed color → effective-alpha color, collection → `:root {}` block. |
| `src/sync-tokens/serialize-formats.ts` | Format dispatcher (`serializeTokenCollection`) plus the Markdown, flat JSON, DTCG, SCSS, Tailwind, and Nested TypeScript serializers. Owns the structured JSON shapes for the new value kinds. |
| `src/sync-tokens/serialize.test.ts` | Unit tests for the above. |
| `src/main/token-adapter.ts` | The only Sync Tokens file that calls `figma.variables.*`. Maps live Variable objects into the pure domain model, then serializes. |
| `src/ui-controller.ts` | Holds tab state, owns the message round-trips, and **packages/downloads** the result. |
| `src/ui-download.ts` | `downloadBlob()` — `URL.createObjectURL` + synthetic `<a download>`. The plugin's only file-download mechanism. |
| `src/ui.tsx` | The `SyncTokensView` component + third tab wiring. |
| `src/types.ts` | Collection, preview, and export message handler types. |

tsconfig note: new backend files must be added to `tsconfig.json`'s `include`;
UI/view files to `tsconfig.ui.json`; tests to `tsconfig.tests.json`. The pure
core compiles under the test project too (no Figma typings there).

## The message protocol

Sync Tokens uses three request/response pairs, following the same
`@create-figma-plugin/utilities` `emit`/`on` pattern as the rest of the plugin
(see `SCAFFOLD_PROP_MAPPINGS`/`SCAFFOLD_RESULT`). Defined in `src/types.ts`.

### 1. Load the collection list

```text
LOAD_TOKEN_COLLECTIONS  (UI → main, no payload)
LOAD_TOKEN_COLLECTIONS_RESULT  (main → UI)
   { ok, collections?: TokenCollectionSummary[], message? }
```

`TokenCollectionSummary` carries `id`, `name`, `modes[]`, `defaultModeId`, and
`tokenCount` (the length of `collection.variableIds`) — enough to render the
list without shipping token values to the UI.

### 2. Preview

```text
PREVIEW_TOKENS  (UI → main)
   { operationId, collectionIds: string[], options: ExportOptions }

PREVIEW_TOKENS_RESULT  (main → UI)
   { ok, operationId, files?: ExportFile[], message? }
```

Preview runs the production `generateTokenFiles` pipeline without downloading.
The UI bounds the displayed CSS, but the message contains the complete files.

### 3. Export

```text
EXPORT_TOKENS  (UI → main)
   { operationId, collectionIds: string[], options: ExportOptions }

EXPORT_TOKENS_RESULT  (main → UI)
   { ok, operationId, files?: ExportFile[], message? }
```

`ExportFile` contains `name`, `css`, `sourceVariableCount`,
`declarationCount`, and `warnings`. It carries **CSS text, not bytes**. The UI
owns packaging (zip) and download; the backend knows nothing about jszip.

### Correlation / stale guards

Preview and export use an `operationId` the UI generates. The backend tracks
their latest ids independently. If a newer request supersedes an in-flight one,
the late resolve is ignored. This is the same pattern as
`scanComponents`/`latestComponentScanId`.

## The pure core (`src/sync-tokens/`)

This is the part that matters. Each formatter is small and directly tested:

### `formatTokenName(raw, style)` and `formatCssTokenName(raw, style)`

Splits the Figma name on `/` (Figma groups variables with slashes) and rejoins
per the chosen style. Each segment is normalized independently — never the raw
string — so internal camelCase and spaces are handled. Styles: `kebab`, `slash`,
`dot`, `snake`, `pascal`. Pascal preserves path nesting as dotted capitalized
segments. `formatCssTokenName` escapes dot and slash separators at the CSS
identifier boundary; raw Markdown token lists use `formatTokenName` directly.

### `formatColor(value, format, alias?)`

`RGB`/`RGBA` from the Figma API are 0–1 floats; this converts to `hex`/`rgb`/
`rgba`. The `variable` format emits `var(--target-name)` using the alias's
resolved name. When no alias is available and `variable` is requested, it falls
back to `rgb()` so the export never produces an empty/broken value.

### `formatNumber(value, token, options)`

The subtle one. Figma's `FLOAT` resolved type carries **no unit** — the same
type holds spacing (px), opacity (0–1), and font-weight (600). So px→rem is
gated on `token.scopes` intersecting `LENGTH_SCOPES` (defined in `types.ts`):
`WIDTH_HEIGHT`, `CORNER_RADIUS`, `GAP`, `STROKE_FLOAT`, `FONT_SIZE`,
`LINE_HEIGHT`, `LETTER_SPACING`, `PARAGRAPH_SPACING`, `PARAGRAPH_INDENT`.

A blanket px→rem on every FLOAT would corrupt opacity and font-weight. Don't
remove the scope check.

### `formatDuration(seconds)`, `formatEasing(easing)`, `formatComposedColor(value, format)`

These format the value kinds added for Figma's motion and composed-color
variables.

- **TIMING is seconds.** `formatDuration` clamps non-finite and negative input
  to zero, emits values below one second as milliseconds (`300ms`), and
  otherwise as seconds (`1.5s`).
- **Easing becomes a CSS timing function.** Named Figma easings map to their
  CSS equivalents (`EASE_IN` → `ease-in`, `GENTLE` → `cubic-bezier(0.4, 0, 0.2,
  1)`, and so on). `CUSTOM_CUBIC_BEZIER` emits `cubic-bezier(…)` (or `linear`
  when the bezier is absent). `CUSTOM_SPRING` has no CSS primitive, so it is
  sampled into `linear(…)` from the bounce parameter. `HOLD` becomes
  `steps(1, end)`.
- **Composed colors flatten effective alpha.** The effective alpha is the
  color's own alpha multiplied by the separately authored opacity, clamped to
  0–1. A format that cannot carry alpha (`rgb`) is upgraded to `rgba` rather
  than silently dropping the composed opacity. The `variable` format keeps
  `var(--…)` only when the composed opacity is effectively 1; otherwise it
  resolves to `rgba()`.

### `serializeCollection(collection, options)`

Emits the `:root { … }` block. Skips tokens whose value serializes to empty
(e.g. unresolved non-color aliases).

## The Figma adapter (`src/main/token-adapter.ts`)

`generateTokenFiles(collectionIds, options, isCurrent)` is the shared preview
and export orchestrator. Per selected collection, per selected mode:

1. `generateTokenFiles` loads local variables once with
   `getLocalVariablesAsync` and builds an id map. `collectTokens` then reads
   `collection.variableIds` from that map in stable collection order; remote
   or late-bound aliases fall back to `getVariableByIdAsync`. The resolution
   context carries the document color profile read by
   `readDocumentColorProfile()`.
2. `normalizeValue(raw, resolvedType, context)` — turns the `VariableValue`
   union into the pure `TokenValue`. Handles `VariableAlias` (resolves via
   `getVariableByIdAsync`, and if the target is a color, resolves the color
   too), `RGB`, `RGBA`, easing objects (when `resolvedType` is `EASING`),
   numbers for `TIMING` (kept in seconds), and composed `{ color, opacity }`
   values (each slot may itself be a literal or an alias). Every color goes
   through `toColorValue`, which normalizes it to sRGB for the document
   profile.
3. Builds a `TokenCollection` and calls the format dispatcher,
   `serializeTokenCollection`.
4. Pushes an `ExportFile` with CSS, counts, and non-fatal warnings. Collections
   that define multiple modes always include the mode suffix, so filenames stay
   stable as the selection changes.

`loadRawCollectionData` (used by the documentation pipeline) mirrors the same
resolution for its raw-value model: it resolves composed colors locally,
normalizes their colors to sRGB, and stamps each value with `resolvedType` so
downstream code can tell TIMING apart from FLOAT.

**Critical:** `manifest.json` has `documentAccess: "dynamic-page"`, so the
deprecated sync Variables API (`getLocalVariableCollections()`,
`getVariableById()`) **throws**. Always use the `*Async` variants:
`getLocalVariableCollectionsAsync()`, `getVariableByIdAsync()`.

Alias resolution is recursive across color, number, string, boolean, easing,
timing, and composed-color values. Cycles and missing targets preserve a
`var()` reference and add a warning instead of fabricating a fallback value.

### Color profile policy (sRGB)

Figma document colors are profile-relative: `RGB`/`RGBA` channels are a
projection of the document's color profile, and authored paints, gradient
stops, and effects may also carry a `sourceColor` in SRGB, Display P3, HSL,
HSB, OKLab, or OKLCH. Sync Tokens exports sRGB-oriented values, so every color
that leaves the adapter is normalized first:

- `src/color-profile.ts` holds the pure transfer functions and conversions.
  `normalizeColorToSrgb({ color, profile, sourceColor })` prefers
  `sourceColor` when present and otherwise applies the document profile.
  Display P3 is converted with the standard linear-P3 → linear-sRGB matrix;
  `LEGACY` is treated as sRGB because Figma exposes no original profile for
  legacy files. Channels are clamped to 0–1.
- `src/main/color-profile.ts#readDocumentColorProfile()` reads
  `figma.root.documentColorProfile` once per adapter operation. It is
  defensive: older test doubles and legacy files may not expose the field, so
  anything other than `DISPLAY_P3` or `SRGB` becomes `LEGACY`.
- `TokenResolutionContext` carries the profile into `collectTokens` and
  `normalizeValue`; `toColorValue(value, profile)` normalizes every color it
  builds, including colors reached through aliases and composed-color slots.
- **Variables stay RGB/RGBA.** `VariableValue` has no `sourceColor`, so none is
  recovered from a variable value. `sourceColor` is metadata/display detail
  carried by paints, gradient stops, and effects, and is handled by the
  adapters that read those surfaces.

## Packaging & download (`src/ui-controller.ts`)

`deliverTokenFiles(files)` runs on the UI thread (the main thread has no DOM,
so it cannot trigger downloads):

- **One file** → `new Blob([css], {type: 'text/css'})` + `downloadBlob`.
- **Multiple files** → `JSZip`, `generateAsync({type:'blob'})`, downloaded as
  `sync-tokens.zip`.

`downloadBlob` (in `src/ui-download.ts`) creates a synthetic `<a download>`,
clicks it, and revokes the object URL on the next tick. Modeled on
`src/ui-clipboard.ts` — before this feature, the plugin had **no** file-download
mechanism at all.

`jszip` is the one dependency this feature adds. It's pure JS (no network),
compatible with `@create-figma-plugin/build`'s esbuild bundling, and works
under the plugin's `networkAccess.allowedDomains: ["none"]`.

## The UI (`src/ui.tsx`)

`SyncTokensView` is a function component, consistent with the other workflow views.
Local state holds:

- `selected: Set<string>` — checked collection ids
- `modesByCollection: Record<string, Set<string>>` — per-collection selected
  mode ids (multi-select). Empty = use the collection's default mode.
- `aliasModeOverrides` — source collection → source mode → referenced
  collection → explicit target mode. A fallback warning exposes the control
  that writes this mapping, and preview/export share the same option payload.
- the advanced-option fields (`convertPxToRem`, `rootFontSize`, `colorFormat`,
  `nameStyle`, `outputFormat`)

The view is mounted as the third tab. Adding it required generalizing the
`workflowTab` union from `'connect' | 'generate'` to include `'sync-tokens'`,
plus the tab-bar and keyboard-nav (`handleTabKeyDown`) arrays — see the
"two hardcoded arrays" note below.

## Decisions worth knowing

### One file per (collection × mode)

When a collection exports multiple modes, each mode becomes its own output file
(`colors-light.css`, `colors-dark.md`, `colors-dark.scss`, or the corresponding
JSON/TS name).
CSS output remains a flat `:root {}`. The alternative — one file with
`[data-theme="dark"]` scoped blocks — was rejected in favor of simpler per-file
output. If you want scoped output, that's a backend change in `exportTokens` +
the format dispatcher, not a UI change.

### Export options are not persisted

Selections and advanced settings reset when the plugin reopens. There is no
`setSharedPluginData` round-trip for them. Add one if repeat-export workflows
demand it — the persistence pattern already exists for connections.

### Multiple output formats

The pure format dispatcher supports CSS, raw Markdown token lists, flat JSON,
W3C DTCG JSON, SCSS, a Tailwind theme extension, and Nested TypeScript objects. CSS is the compatibility
default; JSON uses hex colors for color tokens to keep its values stable and
tool-friendly. Each generated file also carries hashed token snapshots so the
backend can compare it with the last successful export without storing raw
token values.

### New value kinds and their JSON shapes

Figma's motion and composed-color variables are first-class in the pure model
(`kind: 'easing' | 'timing' | 'composed-color'`). The serializers map them
deliberately:

| Format | Easing | Timing | Composed color |
| --- | --- | --- | --- |
| CSS, SCSS, Tailwind, Markdown, Nested TS | CSS timing-function string | CSS time string (`300ms`, `1.5s`) | Effective-alpha color (`#rrggbbaa`, or `rgba(…)` when alpha must be explicit) |
| Flat JSON | `{ type, cubicBezier?: [x1, y1, x2, y2], spring?: { bounce } }` | `{ unit: "s", value: <seconds> }` | `{ color, opacity, colorAlias?, opacityAlias? }` — aliases are target names |
| DTCG JSON | `$type: "cubicBezier"` with a 4-number `$value` for custom beziers; otherwise `$type: "string"` with the CSS `$value` and `$extensions["com.tashil.easing"]` | `$type: "duration"` with `$value: { value: <seconds>, unit: "s" }` | `$type: "color"` with the effective hex `$value`; `$extensions["com.tashil.composedColor"]` carries `opacity` and alias names |

All string formats share `formatTokenValue`, so motion and composed-color
tokens emit valid CSS in every string format. Flat JSON keeps a structured
object so the motion type and composed-opacity relationship survive; DTCG uses
its standard `cubicBezier`/`duration`/`color` types and reserves `$extensions`
for what DTCG
cannot express (named or spring easings, and the composed-opacity
relationship). Alias values resolve to the target's value before formatting.

**Compatibility caveat:** the new kinds are additive. Color, number, string,
and boolean output is unchanged, but a consumer of flat JSON or DTCG that
expects every token value to be a primitive will receive objects/arrays for
these kinds. Treat those shapes as part of the export contract.

**Documentation Value Items use the String variant for EASING and TIMING.**
`resolveValueItemVariantType` in `src/documentation/figma-canvas-writer.ts`
returns `String` for both kinds because the Value Item component set has no
Easing/Duration variants; the check deliberately precedes the numeric branch so
a TIMING number is not treated as a Number token. The Value Item display uses
the formatted duration (for example `300ms`), and `TokenDocValue` carries
`resolvedType: 'EASING' | 'TIMING'` plus the structured easing for other
consumers.

## Gotchas

- **Two hardcoded arrays of the tab union.** `workflowTab`'s type literal
  (`ui.tsx:61`) and the `tabs` array in `handleTabKeyDown` must stay in sync.
  Adding a fourth tab means updating both, plus the `tabIds` lookup.
- **Figma typings are only in the backend project.** Don't import
  `@figma/plugin-typings` types into `src/sync-tokens/` — it must stay pure so
  the test project (which has no Figma typings) can compile it.
- **The deprecated sync Variables API throws under dynamic-page.** Always
  `*Async`.
- **FLOAT has no unit.** Never px→rem without the `LENGTH_SCOPES` check.
- **`getCSSAsync` is unrelated.** The `inspect/` CSS pipeline consumes CSS that
  Figma *already emitted* for a node. Sync Tokens *authors* CSS from variable
  values. Different code paths, don't conflate.
- **Colors are profile-relative.** Never emit raw `RGB`/`RGBA` channels;
  normalize through `normalizeColorToSrgb` with the document profile read by
  `readDocumentColorProfile()`. `sourceColor` is paint/effect metadata and is
  never recovered from a variable value.
- **The new value kinds have structured JSON shapes.** Flat JSON and DTCG
  intentionally differ from the string formats for easing, timing, and
  composed color. Don't "simplify" them back to strings — that breaks
  consumers who rely on the structured output.

## Extending it

Common requests and where they land:

| Want | Change |
| --- | --- |
| Another output format | Extend `OutputFormat`, the dispatcher, filename extension mapping, and serializer snapshot tests. |
| Scoped `[data-theme]` blocks instead of per-mode files | `exportTokens` (one file) + `serializeCollection` (scoped blocks). |
| Persist export settings | `setSharedPluginData` on save; load on tab mount. |
| Another motion value kind | Extend `ResolvedTokenValue`, `normalizeValue`/`normalizeResolvedValue`, every serializer's value switch, and the documentation Value Item fallback. |
| Type badges in the UI | Backend already sends `tokenCount`; add a `types: VariableResolvedType[]` to `TokenCollectionSummary` from `collection.variableIds`. |
