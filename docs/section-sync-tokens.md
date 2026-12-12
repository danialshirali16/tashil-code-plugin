# Sync Tokens — How It Works (Developer Guide)

Status: Active
Last updated: 2026-12-12
Companion user guide: [`sync-tokens.md`](sync-tokens.md)
Depth doc: [`sync-tokens-architecture.md`](sync-tokens-architecture.md) — the
canonical, detailed reference. This guide is the fast onboarding path; read the
architecture doc when you need the message-protocol byte shapes or the
extension table.

The working tree exports CSS, raw Markdown token lists, flat JSON, W3C DTCG
JSON, SCSS variables/maps, Tailwind theme-extension snippets, and Nested TypeScript objects through one
format dispatcher.

## At a glance

Sync Tokens exports Figma Variable collections in CSS, Markdown, JSON, SCSS,
Tailwind, or Nested TypeScript formats (one file per collection × selected mode). The work splits
into three layers, matching the rest of the plugin:

```text
UI (src/ui.tsx · SyncTokensView)   user picks collections + options
   │  emit PREVIEW_TOKENS / EXPORT_TOKENS
   ▼
Backend (src/main/token-adapter)   reads Figma Variables API → pure model
   │  emit *_TOKENS_RESULT (content + preflight per file)
   ▼
UI (src/ui-controller.ts)           zips files, triggers download
```

**The key rule: the Figma Variables API is only touched in
`src/main/token-adapter.ts`.** Everything that transforms variable data into
output files lives in a pure, Figma-runtime-free module (`src/sync-tokens/`)
that the unit tests exercise directly. This mirrors the `semantic/` layering.

## Module map

| File | Role |
| --- | --- |
| `src/sync-tokens/types.ts` | Pure domain model. Zero `@figma/plugin-typings` imports. Defines `Token`, `TokenValue` (including `easing`, `timing`, and `composed-color` kinds), `EasingValue`, `ComposedColorValue`, `TokenCollection`, `ExportOptions`, `LENGTH_SCOPES`, `ExportFile`. |
| `src/color-profile.ts` | Pure color-space normalization (`normalizeColorToSrgb`). Converts SRGB, Display P3, HSL, HSB, OKLab, and OKLCH sources to sRGB. No Figma typings or runtime APIs; shared by every adapter that exports colors. |
| `src/main/color-profile.ts` | `readDocumentColorProfile()` — defensive reader of `figma.root.documentColorProfile` (`LEGACY` fallback), shared by the shell adapters. |
| `src/sync-tokens/preferences.ts` | Pure domain model and normalization for user export preferences (`TokenExportPreferences`). |
| `src/sync-tokens/serialize.ts` | Pure CSS transforms and value formatting. |
| `src/sync-tokens/serialize-formats.ts` | Format dispatcher plus Markdown, JSON, SCSS, Tailwind, and Nested TypeScript serializers; also creates per-token content hashes and maps `$description` in DTCG JSON. |
| `src/sync-tokens/export-diff.ts` | Pure added/changed/removed/unchanged comparison for export snapshots. |
| `src/sync-tokens/serialize.test.ts` | Unit tests for the serializers. |
| `src/main/token-adapter.ts` | The **only** Sync Tokens file that calls `figma.variables.*`. `generateTokenFiles`, `collectTokens`, `normalizeValue`, `loadTokenCollections`, `previewTokens`, `exportTokens`, `loadTokenExportPreferences`, `saveTokenExportPreferences`. |
| `src/ui-controller.ts` | Holds tab state, owns the message round-trips, packages/downloads results via `deliverTokenFiles`, manages export preferences persistence. |
| `src/ui-download.ts` | `downloadBlob()` — the plugin's only file-download mechanism. |
| `src/views/SyncTokensView.tsx` | The `SyncTokensView` component + third-tab wiring. |
| `src/types.ts` | Message-handler pairs (`LOAD_TOKEN_COLLECTIONS`, `SAVE_TOKEN_EXPORT_PREFERENCES`, `PREVIEW_TOKENS`, `EXPORT_TOKENS`) and their `*_RESULT` partners. |

## The pure core (`src/sync-tokens/`)

This is the part that matters. Each function is small and directly tested:

- **`formatTokenName(raw, style)` / `formatCssTokenName(raw, style)`** — split
  the Figma name on `/` and rejoin per `style`. `style` is one of:
  - `default` — raw Figma name passed through verbatim.
  - a `{case}` × `{separator}` preset — `lower-`/`title-` × `hyphen`/`underscore`/`slash`/`dot`
    (e.g. `lower-hyphen` = `color-text-primary`, `title-dot` = `Color.Text.Primary`).
    The case names how each segment is normalized; the separator joins them.
  Each segment is normalized independently. `formatCssTokenName` then escapes `.`
  and `/` separators at the CSS-identifier boundary. Markdown token lists
  intentionally use `formatTokenName` directly so dot and slash paths remain raw.
  **Shared with Layout:** `src/layout/figma-layout-extractor.ts` imports
  `formatTokenName` and calls it with `'lower-hyphen'` to build `--<name>` CSS
  variable names. Keep the two in agreement so generated CSS variable names match.
- **`formatColor(value, format, alias?)`** — Figma `RGB`/`RGBA` are 0–1 floats;
  converts to `hex`/`rgb`/`rgba`. The `variable` format emits
  `var(--target-name)` using the alias's resolved name; falls back to `rgb()`
  when no alias is available so the export never produces an empty value.
- **`formatNumber(value, token, options)`** — the subtle one. Figma's `FLOAT`
  resolved type carries **no unit**: the same type holds spacing (px), opacity
  (0–1), and font-weight (600). px→rem is therefore gated on
  `token.scopes` intersecting `LENGTH_SCOPES` (defined in `types.ts`):
  `WIDTH_HEIGHT`, `CORNER_RADIUS`, `GAP`, `STROKE_FLOAT`, `FONT_SIZE`,
  `LINE_HEIGHT`, `LETTER_SPACING`, `PARAGRAPH_SPACING`, `PARAGRAPH_INDENT`.
- **`formatDuration(seconds)`, `formatEasing(easing)`,
  `formatComposedColor(value, format)`** — the motion and composed-color
  formatters. A TIMING value is **seconds**; durations below one second emit
  as `ms` (`300ms`), the rest as `s` (`1.5s`). Easing expands to a CSS
  timing function: named Figma easings map to their CSS equivalents, a custom
  cubic bezier emits `cubic-bezier(…)`, `CUSTOM_SPRING` is sampled into
  `linear(…)` (CSS has no spring primitive), and `HOLD` becomes
  `steps(1, end)`. Composed colors multiply the color's own alpha by the
  separately authored opacity, so output carries the **effective** alpha; if
  the requested color format cannot represent alpha (`rgb`), the formatter
  upgrades to `rgba` instead of dropping opacity. The `variable` color format
  keeps the `var(--…)` alias only when composed opacity is effectively 1;
  otherwise it resolves to `rgba()` so the transparency is not lost.
- **`serializeCollection(collection, options)`** — emits the `:root { … }`
  block. Skips tokens whose value serializes to empty (e.g. unresolved
  non-color aliases).

## Value kinds and format shapes

`TokenValue` is no longer only color/number/string/boolean. Figma's motion and
composed-color variables add `easing`, `timing`, and `composed-color` kinds,
and each serializer maps them deliberately:

| Value kind | CSS / SCSS / Tailwind / Markdown / TS | Flat JSON | DTCG JSON |
| --- | --- | --- | --- |
| `easing` | CSS timing function (`ease-in-out`, `cubic-bezier(0.4, 0, 0.2, 1)`, sampled `linear(…)`, `steps(1, end)`) | Structured object `{ type, cubicBezier?: [x1, y1, x2, y2], spring?: { bounce } }` | `$type: "cubicBezier"` with a 4-number `$value` for custom beziers; otherwise `$type: "string"` with the CSS `$value` and `$extensions["com.tashil.easing"]` |
| `timing` | CSS time string; seconds below 1 emit as ms (`300ms`), otherwise seconds (`1.5s`) | `{ "unit": "s", "value": <seconds> }` | `$type: "duration"`, `$value` as `{ "value": <seconds>, "unit": "s" }` |
| `composed-color` | Effective-alpha color: 8-digit hex when translucent, `rgba(…)` when the format needs alpha | `{ color, opacity, colorAlias?, opacityAlias? }` — aliases are target names | `$type: "color"` with the effective hex `$value`; `$extensions["com.tashil.composedColor"]` carries `opacity` and alias names |

All string formats share `formatTokenValue`, so motion and composed-color
tokens still produce valid CSS values for SCSS, Tailwind, Markdown, and Nested
TypeScript. Flat JSON keeps a structured object so the motion type and the
composed-opacity relationship are not lost, and DTCG uses its standard
`cubicBezier`/`duration`/`color` types, reserving
`$extensions` for what DTCG cannot express (named or spring easings, and the
composed opacity relationship). Alias values resolve to the target's value
before formatting.

**Export-compatibility caveat:** the new kinds are additive. Existing color,
number, string, and boolean tokens serialize exactly as before, but a consumer
of flat JSON or DTCG that assumes every token value is a primitive will see
structured objects/arrays for easing, timing, and composed-color tokens. Those
shapes are part of the export contract now — changing them is a breaking
change.

**Documentation Value Items use the String variant for EASING and TIMING.**
`resolveValueItemVariantType` in `src/documentation/figma-canvas-writer.ts`
returns `String` for both kinds because the Value Item component set has no
Easing/Duration variants; the check deliberately precedes the numeric branch so
a TIMING number is not mistaken for a Number token. A TIMING Value Item still
displays the formatted duration (for example `300ms`).

## Color profile policy (sRGB)

Figma document colors are profile-relative: `RGB`/`RGBA` channels are a
projection of the document's color profile, and authored paints, gradient
stops, and effects may also carry a `sourceColor` in SRGB, Display P3, HSL,
HSB, OKLab, or OKLCH. Every color that leaves a Sync Tokens adapter is
normalized to sRGB first:

- `src/color-profile.ts` is the pure normalizer (`normalizeColorToSrgb`); it
  has no Figma imports and compiles under the test project.
- `src/main/color-profile.ts#readDocumentColorProfile()` reads
  `figma.root.documentColorProfile`; an unknown or missing value falls back to
  `LEGACY`, which is treated as sRGB because Figma exposes no original profile
  for legacy files.
- `TokenResolutionContext` carries the profile, and `toColorValue` normalizes
  every color it builds. Colors from a Display P3 document are converted with
  the standard matrix before they reach hex/rgb/rgba or DTCG output.
- `VariableValue` colors stay bare RGB/RGBA: variables carry no `sourceColor`,
  so it is never recovered from a variable value. `sourceColor` is
  metadata/display detail on paints and effects, handled by the adapters that
  read those surfaces.

## The Figma adapter (`src/main/token-adapter.ts`)

`generateTokenFiles(collectionIds, options, isCurrent)` is the shared preview
and export orchestrator. Per selected collection, per selected mode:

1. Loads local variables once with `getLocalVariablesAsync` and builds an id
   map; `collectTokens` reads `collection.variableIds` in stable order.
2. `normalizeValue(raw, resolvedType, context)` turns the `VariableValue` union
   into the pure `TokenValue` (handles `VariableAlias`, `RGB`, `RGBA`, easing
   objects, seconds for `TIMING`, and composed `{ color, opacity }` values;
   alias resolution is recursive; colors are normalized to sRGB against the
   document profile).
3. Builds a `TokenCollection` and calls the format dispatcher,
   `serializeTokenCollection`.
4. Pushes an `ExportFile` with `css`, `declarationCount`,
   `sourceVariableCount`, and non-fatal `warnings`.

## Rules an editor must keep

1. **Figma typings stay out of `src/sync-tokens/`.** It must compile under the
   test project, which has no Figma typings.
2. **Always `*Async`.** `documentAccess: "dynamic-page"` makes the deprecated
   sync Variables API throw. Use `getLocalVariableCollectionsAsync()`,
   `getVariableByIdAsync()`.
3. **Never px→rem without the `LENGTH_SCOPES` check.** A blanket px→rem on
   every FLOAT corrupts opacity and font-weight.
4. **`getCSSAsync()` is a different code path.** The layout extractor consumes
   CSS Figma *already emitted* for a node. Sync Tokens *authors* CSS from
   variable values. Don't conflate them.
5. **Cycles and missing alias targets preserve a `var()` reference and add a
   warning** — never fabricate a fallback value.
6. **Export history is informational and user-local.** Store token hashes in
   `clientStorage`; failure to read or write history must never block export.
7. **Collection search uses the native Figma Textbox.** Keep the controlled
   Sync Tokens collection filter on `Textbox` from `@create-figma-plugin/ui`,
   with the standard search icon and accessible label; do not introduce a
   custom or `SearchTextbox` implementation.
8. **Every exported color goes through `normalizeColorToSrgb`.** Read the
   document profile once per adapter operation with
   `readDocumentColorProfile()` and pass it into `TokenResolutionContext`.
   Never emit raw Display P3 channels, and never expect `sourceColor` on a
   variable value — it lives on paints and effects.
9. **New value kinds may be additive, but their structured shapes are not.**
   Flat JSON and DTCG deliberately expose objects/arrays for easing, timing,
   and composed color. Keep existing primitive output for color/number/string/
   boolean stable; changing the new shapes is a breaking export change.

## Gotchas

- **Two hardcoded arrays of the tab union.** `workflowTab`'s type literal
  (`src/ui.tsx`) and the `tabs` array in `handleTabKeyDown` must stay in sync.
  Adding a fourth tab means updating the union, `tabs`, `tabIds`, **and** the
  rendered button markup.
- **Export settings are persisted per-user in `clientStorage`.** Selected output format,
  color format, naming style, px-to-rem conversion, and root font size persist
  across plugin reopenings; active collection selections remain transient per session.
- **One file per (collection × mode).** A multi-mode collection produces
  one file per mode using the selected format's extension. CSS files use a flat
  `:root {}`. Scoped `[data-theme]` blocks would be a backend change in
  `exportTokens` plus the format dispatcher, not a UI change.
- **Naming controls must fit resized plugin windows.** The five token-name
  choices share the available row width down to the supported 360 px minimum;
  keep the `sync-tokens-name-style` wrapper and its flex-shrink rules when
  changing the control.

## Where to make common changes

| Want | Change |
| --- | --- |
| Another output format | Extend `OutputFormat`, the dispatcher, extension mapping, and serializer snapshot tests. |
| Scoped `[data-theme]` blocks instead of per-mode files | `exportTokens` (one file) + `serializeCollection` (scoped blocks). |
| Persist export settings | `setSharedPluginData` on save; load on tab mount. |
| Type badges in the UI list | Add `types: VariableResolvedType[]` to `TokenCollectionSummary`. |

## Related docs

- [Sync Tokens — How It Works (full architecture)](sync-tokens-architecture.md)
- [Sync Tokens user guide](sync-tokens.md)
- [Section guide index](sections-index.md) · [Development guide](development.md)
