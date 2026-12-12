/**
 * Pure CSS serialization for Sync Tokens. No Figma runtime, no DOM.
 *
 * Each function is tiny and independently testable. The only non-obvious
 * rule is px→rem scoping: Figma FLOAT variables carry no unit, so we only
 * divide the ones whose scopes name a CSS length (see `LENGTH_SCOPES`).
 */
import {
  LENGTH_SCOPES,
  type AliasValue,
  type ColorFormat,
  type ColorValue,
  type ComposedColorValue,
  type EasingValue,
  type ExportOptions,
  type NameStyle,
  type Token,
  type TokenCollection,
  type TokenValue,
} from './types';

/** Split a Figma name on `/` and rejoin per the chosen style. */
export function formatTokenName(raw: string, style: NameStyle): string {
  // ponytail: `default` returns the raw name verbatim — only the blank-name
  // fallback is applied. Spaces/slashes in raw names survive unescaped here;
  // formatCssTokenName escapes `/` and `.` at the CSS boundary. Upgrade path
  // for fully-safe raw identifiers: widen the escape class there.
  if (style === 'default') {
    return raw.trim().length === 0 ? 'unnamed' : raw;
  }
  // ponytail: Figma groups via `/`; segments may already contain spaces or
  // mixed case. We normalize each segment, never the raw string wholesale.
  const segments = raw.split('/').map((segment) => segment.trim()).filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return 'unnamed';
  }
  const [casing, separator] = STYLE_TABLE[style];
  const normalize = casing === 'title' ? toPascal : casing === 'underscore' ? toSnake : toKebab;
  return segments.map(normalize).join(separator);
}

/**
 * {case} × {separator} lookup. `underscore` casing reuses `toSnake` (it lowercases
 * and uses `_` between words within a segment); hyphen/slash/dot reuse `toKebab`.
 */
const STYLE_TABLE: Record<Exclude<NameStyle, 'default'>, readonly ['lower' | 'title' | 'underscore', string]> = {
  'lower-hyphen': ['lower', '-'],
  'lower-underscore': ['underscore', '_'],
  'lower-slash': ['lower', '/'],
  'lower-dot': ['lower', '.'],
  'title-hyphen': ['title', '-'],
  'title-underscore': ['title', '_'],
  'title-slash': ['title', '/'],
  'title-dot': ['title', '.'],
};

/**
 * Format a token name for use as a CSS custom-property identifier.
 *
 * Dot and slash are meaningful token-group separators, but they are not valid
 * unescaped characters inside a CSS identifier. Keep `formatTokenName` useful
 * for logical/display names and escape only at the CSS boundary.
 */
export function formatCssTokenName(raw: string, style: NameStyle): string {
  return formatTokenName(raw, style).replace(/[./]/g, '\\$&');
}

function toKebab(segment: string): string {
  return segment
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function toSnake(segment: string): string {
  return toKebab(segment).replace(/-/g, '_');
}

function toPascal(segment: string): string {
  return toKebab(segment)
    .split('-')
    .map((part) => (part.length === 0 ? part : part[0].toUpperCase() + part.slice(1)))
    .join('');
}

/** Round to at most `digits` decimals, trimming trailing zeros. */
function trimNumber(value: number, digits = 4): string {
  return Number(value.toFixed(digits)).toString();
}

/** Convert a 0–1 float channel to a two-digit hex pair. */
function toHexChannel(value: number): string {
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 255).toString(16).padStart(2, '0');
}

/** Format a color value per the requested output format. */
export function formatColor(value: ColorValue, format: ColorFormat, alias?: AliasValue): string {
  if (format === 'variable' && alias !== undefined) {
    return `var(--${formatTokenName(alias.targetName, 'lower-hyphen')})`;
  }
  const { r, g, b } = value;
  switch (format) {
    case 'hex': {
      const alpha = value.a === undefined ? '' : value.a >= 1 ? '' : toHexChannel(value.a);
      return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}${alpha}`;
    }
    case 'rgb':
      // ponytail: rgb() drops alpha intentionally; use 'rgba' to keep it.
      return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
    case 'rgba': {
      const a = value.a === undefined ? 1 : value.a;
      return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${trimNumber(a)})`;
    }
    case 'variable':
      // No alias available — fall back to rgb so the export never breaks.
      return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
  }
}

/** Format a timing variable (seconds) as a CSS time value. */
export function formatDuration(seconds: number): string {
  const value = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (value === 0) {
    return '0s';
  }
  return value < 1 ? `${trimNumber(value * 1000)}ms` : `${trimNumber(value)}s`;
}

/**
 * Format a Figma easing value as a CSS timing function.
 *
 * Named Figma easings map to their closest CSS equivalents. Spring easing has
 * no CSS primitive; it is approximated with `linear()` and remains structured
 * in JSON/DTCG output.
 */
export function formatEasing(easing: EasingValue): string {
  switch (easing.type) {
    case 'LINEAR': return 'linear';
    case 'EASE_IN': return 'ease-in';
    case 'EASE_OUT': return 'ease-out';
    case 'EASE_IN_AND_OUT': return 'ease-in-out';
    case 'EASE_IN_BACK': return 'cubic-bezier(0.36, 0, 0.66, -0.56)';
    case 'EASE_OUT_BACK': return 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    case 'EASE_IN_AND_OUT_BACK': return 'cubic-bezier(0.68, -0.6, 0.32, 1.6)';
    case 'GENTLE': return 'cubic-bezier(0.4, 0, 0.2, 1)';
    case 'QUICK': return 'cubic-bezier(0.2, 0, 0, 1)';
    case 'BOUNCY': return 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    case 'SLOW': return 'cubic-bezier(0.4, 0, 0.6, 1)';
    case 'CUSTOM_CUBIC_BEZIER': {
      const bezier = easing.easingFunctionCubicBezier;
      return bezier === undefined
        ? 'linear'
        : `cubic-bezier(${trimNumber(bezier.x1)}, ${trimNumber(bezier.y1)}, ${trimNumber(bezier.x2)}, ${trimNumber(bezier.y2)})`;
    }
    case 'CUSTOM_SPRING':
      return `linear(${sampleSpring(easing.easingFunctionSpring?.bounce ?? 0.3)})`;
    case 'HOLD':
      return 'steps(1, end)';
  }
}

function sampleSpring(bounce: number): string {
  const samples = 20;
  const points: string[] = [];
  for (let index = 0; index <= samples; index += 1) {
    const time = index / samples;
    const value = index === samples
      ? 1
      : 1 - Math.exp(-6 * time) * Math.cos(2 * Math.PI * (1 + bounce * 2) * time);
    points.push(`${trimNumber(time * 100)}% ${trimNumber(value)}`);
  }
  return points.join(', ');
}

/**
 * Format a composed color. The effective alpha is the color's own alpha times
 * the separately authored opacity. If the requested format cannot carry alpha
 * (rgb), rgba is used instead so the composed opacity is never silently lost.
 */
export function formatComposedColor(
  value: ComposedColorValue,
  format: ColorFormat,
): string {
  if (format === 'variable' && value.colorAlias !== undefined && value.opacity >= 0.999) {
    return formatColor(value.color, 'variable', value.colorAlias);
  }
  const effective = {
    ...value.color,
    a: clamp01((value.color.a ?? 1) * value.opacity),
  };
  const hasAlpha = effective.a !== undefined && effective.a < 0.999;
  if (hasAlpha && (format === 'rgb' || format === 'variable')) {
    return formatColor(effective, 'rgba');
  }
  return formatColor(effective, format === 'variable' ? 'rgb' : format);
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Format a numeric value, applying px→rem only to length-scoped tokens. */
export function formatNumber(value: number, token: Token, options: ExportOptions): string {
  if (!options.convertPxToRem) {
    return trimNumber(value);
  }
  const isLength = token.scopes.some((scope) => LENGTH_SCOPES.has(scope));
  if (!isLength) {
    return trimNumber(value);
  }
  const divisor = options.rootFontSize > 0 ? options.rootFontSize : 16;
  return `${trimNumber(value / divisor)}rem`;
}

/** Serialize a single token's value to its CSS string. */
export function formatTokenValue(token: Token, options: ExportOptions): string {
  return formatTokenValueOf(token.value, token, options);
}

function formatTokenValueOf(value: TokenValue, token: Token, options: ExportOptions): string {
  switch (value.kind) {
    case 'color':
      return formatColor(value.value, options.colorFormat);
    case 'alias': {
      if (options.colorFormat === 'variable') {
        return `var(--${formatCssTokenName(value.value.targetName, options.nameStyle)})`;
      }
      if (value.value.resolvedValue !== undefined) {
        return formatTokenValueOf(value.value.resolvedValue, token, options);
      }
      // An unresolved reference is safer and more useful than a fabricated
      // black value or silently dropping the declaration.
      return `var(--${formatCssTokenName(value.value.targetName, options.nameStyle)})`;
    }
    case 'number':
      return formatNumber(value.value, token, options);
    case 'string':
      return quoteIfNeeded(value.value);
    case 'boolean':
      return value.value ? 'true' : 'false';
    case 'easing':
      return formatEasing(value.value);
    case 'timing':
      return formatDuration(value.value);
    case 'composed-color':
      return formatComposedColor(value.value, options.colorFormat);
  }
}

/** CSS values that aren't bare idents or numbers should be quoted. */
function quoteIfNeeded(value: string): string {
  if (value.length === 0) {
    return '""';
  }
  // Bare ident / number / already-quoted → leave alone.
  if (/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)([a-z%]*)$/i.test(value) || /^["'].*["']$/.test(value)) {
    return value;
  }
  if (/^[A-Za-z-][A-Za-z0-9-]*$/.test(value)) {
    return value;
  }
  return `"${value.replace(/"/g, '\\"')}"`;
}

/** Serialize a full collection to a `:root { ... }` CSS block. */
export function serializeCollection(collection: TokenCollection, options: ExportOptions): string {
  const lines: string[] = [`/* ${collection.name} — exported from Figma variables */`, ':root {'];
  for (const token of collection.tokens) {
    const name = formatCssTokenName(token.name, options.nameStyle);
    const value = formatTokenValue(token, options);
    if (value.length === 0) {
      continue;
    }
    lines.push(`  --${name}: ${value};`);
  }
  lines.push('}');
  return lines.join('\n');
}
