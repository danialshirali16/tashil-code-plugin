# Figma Update Audit — October–December 2026

Status: Final audit and implementation
Last updated: 2026-12-12

This audit answers one question: **which Figma updates landed after Tashil Code's last
update, and which of them should the project be built with?** The recommendations were
implemented in the working tree on 2026-12-12;
[Implementation status](#implementation-status-2026-12-12) records what landed and the
verification results.

- **Last project commit:** 2026-10-02T18:31:01+03:30 (`4685075`).
- **Audit date:** 2026-12-12.
- **Strict window:** 2026-10-02 → 2026-12-12.
- **Audit baseline:** `@figma/plugin-typings@1.130.0` (published 2026-06-24), which was
  pinned exactly in `package.json:83`; `@create-figma-plugin/*@4.0.3`;
  `@figma/eslint-plugin-figma-plugins@1.0.0`. The implementation now pins 1.143.0.

## Baseline project shape

One manifest, `editorType: ["figma","dev"]`, `capabilities: ["codegen"]`,
`documentAccess: "dynamic-page"`, `networkAccess.allowedDomains: ["none"]`, no
`permissions` block. Design mode runs the tabbed UI behind the hard gate at
`src/main.ts:87`; Dev Mode runs only `figma.codegen.on('generate')`
(`src/main/codegen-adapter.ts:43-44`). Variable reads are local-only.

There are two rings to consider:

1. **Strict window** — changes dated after 2026-10-02.
2. **Pending since the typings baseline** — typings 1.131.0–1.140.0 landed after the
   1.130.0 pin but before the last commit. They were unadopted at audit time and are
   adopted by the 1.143.0 upgrade; they are reported separately here because they sit
   outside the strict window.

## Bottom line

1. **The three in-window Plugin API updates are narrow.** Update 141 (color spaces /
   `sourceColor`, 2026-10-15) exposes a color-export correctness problem: profile-relative
   channels are written as sRGB hex/rgba in DISPLAY_P3 documents. Update 142 (3D transforms,
   2026-11-12) is beta and exposes silent transform loss that predates it. Update 143
   (effect/layout-grid null semantics, 2026-11-18) has no call site in this project.
2. **The larger gap is the pinned typings.** The skipped 131–140 ring contains the changes
   that actually affect Tashil: `getCSSAsync` restored (1.136), `SPACE_EVENLY` /
   `SPACE_AROUND` (1.137), EASING/TIMING variables (1.133), composed
   colors/`COLOR_OPACITY` (1.139), and text-wrap/variable-font fidelity (1.134/1.138).
3. **Product releases are context, not API work.** The Figma agent in Dev Mode (2026-11-19),
   code layers / Specs open beta (2026-10-15), and MCP prototype editing (2026-12-10) do
   not change `figma.codegen` or the plugin API used here.

## Implementation status (2026-12-12)

The adoption plan recorded below is implemented in the working tree (uncommitted). The
plugin manifest is untouched, and the 3D surface is detection-only: no beta
`transform3d` / `scene3d` output is emitted.

- **Typings:** `@figma/plugin-typings` is 1.143.0 in `package.json` and
  `package-lock.json`. `manifest.json` is unchanged because `figma-plugin` did not
  change.
- **Layout:** `SPACE_EVENLY` / `SPACE_AROUND` map to `justify-content: space-evenly` /
  `space-around` on horizontal and vertical frames. Rotation, non-identity
  `relativeTransform`, `transform3d`, and `scene3d` emit an `unsupported-transform`
  diagnostic and count toward omitted declarations instead of being silently dropped.
  `textWrapStyle` `BALANCE` / `PRETTY` emits `text-wrap` only when Figma CSS omits it;
  `font-variation-settings` passes through from Figma CSS. Vertical `layoutWrap: 'WRAP'`
  was already covered by the axis-agnostic extractor/emitter and the existing vertical
  fixture; no change was needed.
- **Color:** the new pure `src/color-profile.ts` normalizes SRGB, Display-P3, HSL, HSB,
  OKLAB, and OKLCH to sRGB, and the new `src/main/color-profile.ts` reads
  `figma.root.documentColorProfile` defensively. Token export, token docs, effect docs,
  and Design Health normalize document-profile colors to sRGB. Design Health
  deliberately does not mix authored `sourceColor` into exact-match comparisons;
  composed colors resolve to effective RGBA; `COLOR_OPACITY` remains a separate channel
  and is never treated as node opacity.
- **Values:** `EASING`, `TIMING`, and composed color are first-class in
  `src/sync-tokens/types.ts`. CSS, SCSS, Tailwind, Markdown, and Nested TypeScript emit
  valid strings; flat JSON uses structured objects; DTCG uses `cubicBezier` / `duration`
  / `color` with `$extensions` for easing and composed-color detail. TIMING is exported
  in seconds and composed colors flatten effective alpha. Token docs and the canvas
  Value Item use the String fallback for EASING/TIMING and show composed alpha;
  typography specs include font variation axes.
- **Feature removal (2026-12-13):** Code Connect and Inspect Code were removed. Dev
  Mode now emits React code, references, notes, variant logic, text content, and
  multi-selection TSX without Layout/Style CSS blocks; the Design-mode code-preview
  tab and its accessibility checks are gone.
- **Tests:** added for color normalization, layout, serializers, the token adapter, token
  docs, the canvas writer, and typography. After the 2026-12-13 feature-removal
  follow-up (Code Connect and Inspect Code removed), the suite is 834 tests across
  49 files, all passing.
- **Verification:** see [Verification](#verification). Typecheck, test, lint, build, and
  bundle checks pass; the manifest is unchanged.

## Updates in the strict window

| Date | Change | Tashil impact | Recorded priority |
| --- | --- | --- | --- |
| 2026-10-05 | Typings 1.141.0 | Shader effect/paint `propertyMetadata`; no shader surface | Skip |
| 2026-10-15 | Plugin Update 141 | Paints, gradient stops, and effects carry `sourceColor` (SRGB, DISPLAY_P3, HSL, HSB, OKLAB, OKLCH); RGB stays profile-projected | **P1 color-profile policy** |
| 2026-10-16 | Typings 1.142.0 | `RGBWithColorSpace` / `RGBAWithColorSpace`, `sourceColor` | Part of P0 typings |
| 2026-11-12 | Plugin Update 142 (beta) | `transform3d`, `transformOrigin`, `scene3d`; docs note `preserve3d` can make opacity/effects/clipsContent visually inert | **P2 detection/diagnostic**; do not emit beta transforms |
| 2026-11-18 | Plugin Update 143 | Passing `null` to `setBoundVariableForEffect` / `setBoundVariableForLayoutGrid` clears only that field | **No action now**; hard constraint if effect/grid auditing is added |
| 2026-11-19 | Typings 1.143.0 | 3D types; adds required `scene3d` / `transform3d` mixin members to frame/instance/group/slide nodes | **P0 typings target** |
| 2026-11-19 | Product: Figma agent in Dev Mode | Version comparison, code snippets, bulk asset links | Context only; no plugin integration hook |
| 2026-12-10 | Product: prototype/MCP + motion variables | External agents edit prototypes; motion variables for duration/easing/delay | Reinforces EASING/TIMING relevance; no plugin API |

Typings version numbers do **not** map 1:1 to Plugin Update numbers. Update 141's
`sourceColor` ships in typings 1.142.0; Update 142's 3D surface ships in 1.143.0; Update
143's runtime fix is absent from the typings entirely.

## Updates pending since the typings baseline

| Typings | Date | Change | Tashil impact | Recorded priority |
| --- | --- | --- | --- | --- |
| 1.131.0 | 2026-07-16 | Video export (`MP4`/`GIF`/`WEBM`) | No video surface | Skip |
| 1.132.0 | 2026-07-29 | Motion playhead position | No motion surface | Skip |
| 1.133.0 | 2026-08-06 | `EASING`/`TIMING` resolved types; `MotionEasing` in `VariableValue` | Direct values dropped; TIMING exported unitless and docs label it FLOAT | **P1 value-loss fix** |
| 1.134.0 | 2026-08-14 | `textWrapStyle` (`AUTO`/`BALANCE`/`PRETTY`) | Not read by Layout; `getCSSAsync` may pass it through | P2 verify first |
| 1.135.0 | 2026-08-24 | Typings maintenance | None | Skip |
| 1.136.0 | 2026-08-27 | `getCSSAsync` restored to public typings (missing in 1.134/1.135) | Sets the minimum safe target; the repo also declares it structurally | **P0 upgrade floor** |
| 1.137.0 | 2026-08-31 | `SPACE_EVENLY` / `SPACE_AROUND` on `primaryAxisAlignItems` | Layout emits **no** `justify-content` for these frames (browser default flex-start); affects Dev Mode output | **P1 fix** |
| 1.138.0 | 2026-09-03 | Variable fonts (`FontNameInput`, `variationSettings`, `getFontFamilyVariationAxes`) | Docs typography ignores axes; `getCSSAsync` may pass through | P2 verify first |
| 1.139.0 | 2026-09-23 | `VariableComposedColor`, `COLOR_OPACITY` | Composed colors dropped; docs show `[object Object]`; Design Health drops them | **P1 value-loss fix** |
| 1.140.0 | 2026-09-30 | Custom animation styles; vertical `layoutWrap: 'WRAP'` | Layout already reads wrap axis-agnostically and vertical WRAP is covered by the existing fixture; animation styles have no surface | P2 test / P3 skip |

## Recorded adoption plan (implemented)

These are the priorities recorded before implementation. The 2026-12-12 working tree
executes the P0–P2 items; the subsections retain the decisions that guided the
implementation. P3 remains an explicit skip.

### P0 — Upgrade typings to 1.143.0 (isolated change)

- `package.json` and `package-lock.json` now pin `@figma/plugin-typings` 1.143.0 (the
  exact pin is kept). No `figma-plugin` change was needed, so `manifest.json` is
  byte-identical.
- 1.143.0 is npm latest (2026-11-19) and covers the whole window plus 1.140. The minimum
  floor for `getCSSAsync` is 1.136.0; 1.134/1.135 omit it, so the upgrade skipped
  straight to 1.143.0.
- Risk addressed: 1.143.0 adds required `scene3d: Scene3d | null` / `transform3d` members
  through mixins on frame/instance/group/slide nodes. The test doubles already cast
  through `unknown`; all four typecheck contexts pass.
- Verification: `npm ci`, `npm run typecheck` (four configs), `npm test`, `npm run lint`,
  `npm run build`, `npm run check:bundle`, then `git diff --exit-code -- manifest.json`.

### P1 — Map `SPACE_EVENLY` / `SPACE_AROUND`

- `src/layout/types.ts`: `JustifyContent` now includes `'space-evenly' | 'space-around'`.
- `src/layout/figma-layout-extractor.ts`: the two Figma values map to those CSS values.
- `src/layout/styled-components-emitter.ts` already emitted any non-`flex-start` value, so
  no emitter change was needed; before this change those frames received no
  `justify-content` declaration at all.
- `src/layout/fixtures.ts` accepts both values, and `src/layout/react-layout.test.ts`
  covers horizontal `SPACE_EVENLY` and vertical `SPACE_AROUND`.
- The supported-node matrix in `docs/layout-composer-decisions.md` is updated in the same
  change.

### P1 — Add a document color-profile / `sourceColor` policy

**Decision: normalize exports to sRGB.** `sourceColor` is retained only as
metadata/display detail.

Implemented as the pure `src/color-profile.ts` (SRGB, Display-P3, HSL, HSB, OKLAB,
OKLCH) plus the `src/main/color-profile.ts` document-profile reader, wired through token
export, token docs, effect docs, and Design Health.

- This was a correctness issue at audit time, not only a new-API nicety. The docs describe
  paint RGB channels as "the projection for the current document color profile", but the
  repo's `colorToHex` (`design-health-adapter.ts:1466-1479`), token docs
  (`token-doc-model.ts:337-347`), effect docs (`doc-adapter.ts:153-156`), and default
  `colorFormat: 'hex'` (`sync-tokens/preferences.ts:12`) wrote those channels as sRGB
  hex/rgba/DTCG. In a DISPLAY_P3 document those values were written as if they were sRGB,
  which is incorrect or at least ambiguous.
- Read `figma.root.documentColorProfile` (`'LEGACY' | 'SRGB' | 'DISPLAY_P3'`, already in
  1.130.0) and normalize exported colors to sRGB. Keep Design Health matching on projected
  RGB for internal consistency; use `sourceColor` only as metadata/display detail, not as
  a second export color space. Design Health deliberately does not mix authored
  `sourceColor` into exact-match comparisons.
- With typings 1.142+, read the optional `sourceColor` on `SolidPaint.color`,
  gradient-stop colors, and shadow/noise effect colors. Feature-detect because it is
  optional and absent on legacy paints. Variable values remain plain `RGB`/`RGBA`, so
  token export cannot recover authored wide-gamut intent from variables.
- Keep pure structural color types Figma-free (they live in `src/color-profile.ts`). The
  matching core (`parseHexColor`/`colorDistance`, `token-audit.ts:665-693`) only needs to
  change if the comparison policy changes.
- Tests added: sRGB pass-through and alpha, Display-P3, HSL, HSB, OKLCH, and
  authored-`sourceColor` preference in `src/color-profile.test.ts`; a Display-P3
  token-export case in `src/main.test.ts`. Effect-style and mixed-paint checks remain
  manual (see [Verification](#verification)).

### P1 — Stop silent loss for EASING/TIMING and composed colors

- Typings/model: `VariableResolvedType` (`src/sync-tokens/types.ts`) and the mirrored
  union in `src/design-health/token-audit.ts` include `EASING`/`TIMING`; pure structural
  `EasingValue` and `ComposedColorValue` shapes live in `src/sync-tokens/types.ts`, and
  the adapter's resolved-type union now includes the new types.
- Token adapter: `normalizeValue`/`normalizeResolvedValue` return structured
  `easing`/`timing`/`composed-color` values. Alias values are still preserved as `var()`
  with an unresolved-alias warning; that path is unchanged.
- **Decision: full structured support.** Structured DTCG/JSON values for duration,
  easing, and composed color are implemented across every serializer, `TokenDocValue`,
  and the Value Item component set. The Value Item set has no Easing/Duration variants,
  so it uses the String fallback and shows composed alpha.
- **Superseded behavior:** TIMING exports in seconds instead of unitless FLOAT; direct
  EASING and composed values are no longer dropped or stringified.
- Token docs: `formatDocValue` formats easing strings, TIMING as seconds, and composed
  colors as effective RGBA with `composedOpacity`; values are no longer `[object Object]`.
- Design Health: composed colors resolve to effective RGBA with the widened
  `TokenCandidateInput` type. Do **not** map `COLOR_OPACITY` to node opacity; they are
  different channels.
- Export compatibility: these are user-facing value changes. Note them in release notes
  and consider an export-format version if the shape changes again.

### P2 — Follow-ups (implemented)

- **Transform/3D fidelity:** `describeUnsupportedTransform` in
  `src/layout/figma-layout-extractor.ts` checks `rotation`, non-identity
  `relativeTransform`, `transform3d`, and `scene3d`, then emits an `unsupported-transform`
  warning that counts toward omitted declarations. Transform CSS is still not emitted;
  the stable diagnostic is the chosen output, and 3D stays detection-only because the
  API is beta. `transformOrigin` is not checked separately: it changes output only
  alongside a transform that is already detected.
- **textWrapStyle / variable fonts:** the extractor emits `text-wrap: balance|pretty`
  only when Figma CSS omits it (no duplicate declaration), and
  `font-variation-settings` passes through from Figma CSS. Layout fixtures/tests cover
  both, and typography specs include font variation axes from
  `fontName.variationSettings`.
- **Vertical WRAP:** already covered by the axis-agnostic extractor and the existing
  vertical fixture in `src/layout/react-layout.test.ts`. No fix was needed.

### P3 / explicit skips

- **Update 143 unbind:** no call sites. If effect/layout-grid auditing is added later,
  never pass `null` on a client that may predate 143; read the bindings, clear, and rebind
  the other fields, or restrict unbind to known-current clients. There is no runtime
  feature detect.
- **Video export (131), motion playhead (132), typings maintenance (135), custom animation
  styles (140), shader metadata (1.141.0):** no surface.
- **Pre-existing but unadopted (not Oct–Dec updates):** `permissions: ["teamlibrary"]`,
  `createNodeFromJSXAsync`, `figma.createTable` (FigJam-only), dev resources, annotations,
  `descriptionMarkdown`, `getStyleConsumersAsync`, `InstanceNode.scaleFactor` swap guard.
  These are separate product/consent decisions and should not be bundled into this update
  work.

## Recorded decisions

1. **Scope:** audit + implementation. The audit recorded the priorities; the 2026-12-12
   working tree implements them (typings, layout, color, and value-model changes) without
   a manifest change.
2. **Color policy:** normalize non-sRGB exports to sRGB; keep `sourceColor` as
   metadata/display detail. Implemented in `src/color-profile.ts` and the adapters.
3. **Value-model depth:** full structured DTCG/composed-color support. Implemented across
   the serializers, token docs, and canvas Value Items.

## Files touched by the implementation

- `package.json`, `package-lock.json` — typings 1.143.0. `manifest.json` is unchanged.
- `src/color-profile.ts` (new), `src/main/color-profile.ts` (new) — pure color-space
  normalization and the document-profile reader.
- `src/layout/types.ts`, `src/layout/figma-layout-extractor.ts`,
  `src/layout/generate-layout.ts`, `src/layout/fixtures.ts`,
  `src/layout/react-layout.test.ts` — justify mapping, transform diagnostics, text wrap,
  and fixtures. `src/layout/styled-components-emitter.ts` needed no change because it
  already emits any non-`flex-start` justify value.
- `src/main/design-health-adapter.ts`, `src/design-health/token-audit.ts`,
  `src/documentation/token-doc-model.ts`, `src/main/doc-adapter.ts`,
  `src/documentation/figma-canvas-writer.ts`, `src/documentation/markdown-emitter.ts`,
  `src/documentation/types.ts` — color policy, composed colors, value formatting
  (including TIMING units in doc tables), and typography variation axes.
- `src/sync-tokens/types.ts`, `src/sync-tokens/serialize.ts`,
  `src/sync-tokens/serialize-formats.ts`, `src/main/token-adapter.ts` — value model and
  structured serializer output.
- `tsconfig.json`, `tsconfig.tests.json` — include the pure color module in the plugin
  and pure-test contexts.

The matching guides are updated in the same change: `docs/development.md` (module table),
`docs/layout-composer-decisions.md` (justify values, transform diagnostics, paragraph
wrap, variable fonts) and `docs/section-layout.md` (diagnostic rule),
`docs/section-sync-tokens.md` and `docs/sync-tokens-architecture.md` (new value types,
color policy, export-format compatibility), `docs/section-design-health.md` (color
profile/matching, composed colors), `docs/section-documentation.md` (value variants,
color policy), and `docs/sections-index.md`.

## Verification

```sh
npm ci
npm run typecheck   # tsconfig.json, tsconfig.ui.json, tsconfig.tests.json, tsconfig.plugin-tests.json
npm test
npm run lint
npm run build
npm run check:bundle
git diff --exit-code -- manifest.json
```

Current results (2026-12-12): `npm run typecheck` passes in all four configs; `npm test`
passes 834 tests across 49 files; `npm run lint` passes; `npm run build` passes;
`npm run check:bundle` passes with `build/main.js` at 223.92 KB / 500 KB and `build/ui.js`
at 4039.23 KB / 8192 KB. `manifest.json` is unchanged.

Manual checks before release: a DISPLAY_P3 document (token docs, effect docs, Design
Health values against Figma's Dev Mode panel); a frame using `SPACE_EVENLY` /
`SPACE_AROUND` (Dev Mode output); a file with EASING, TIMING, and
composed-color variables (every export format and token docs); a vertical
`layoutWrap: 'WRAP'` frame; and a 3D/rotated frame (confirm the `unsupported-transform`
diagnostic).

## Sources

- Plugin updates index: https://developers.figma.com/docs/plugins/updates/
- Update 141: https://developers.figma.com/docs/plugins/updates/2026/10/15/version-1-update-141/
- Update 142: https://developers.figma.com/docs/plugins/updates/2026/11/12/version-1-update-142/
- Update 143: https://developers.figma.com/docs/plugins/updates/2026/11/18/version-1-update-143/
- Updates 131–140: the sibling pages under `/docs/plugins/updates/2026/…`.
- Plugin manifest: https://developers.figma.com/docs/plugins/manifest/
- Codegen API: https://developers.figma.com/docs/plugins/api/figma-codegen/
- Dev Mode plugin rules: https://developers.figma.com/docs/plugins/working-in-dev-mode/
- `figma.mode`: https://developers.figma.com/docs/plugins/api/properties/figma-mode/
- Variables API: https://developers.figma.com/docs/plugins/api/figma-variables/
- Typings registry: https://registry.npmjs.org/@figma/plugin-typings
- Figma release notes: https://www.figma.com/release-notes/
