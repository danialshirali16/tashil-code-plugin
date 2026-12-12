import {
  formatColor,
  formatComposedColor,
  formatDuration,
  formatEasing,
  formatNumber,
  formatTokenName,
  formatTokenValue,
  serializeCollection,
} from './serialize';
import type {
  EasingValue,
  ExportOptions,
  OutputFormat,
  Token,
  TokenCollection,
  TokenValue,
} from './types';

export type SerializedTokenCollection = { content: string; extension: string };

export function serializeTokenCollection(
  collection: TokenCollection,
  options: ExportOptions,
): SerializedTokenCollection {
  const format: OutputFormat = options.outputFormat ?? 'css';
  switch (format) {
    case 'css': return { content: serializeCollection(collection, options), extension: 'css' };
    case 'json-flat': return { content: serializeFlatJson(collection, options), extension: 'json' };
    case 'json-dtcg': return { content: serializeDtcg(collection, options), extension: 'json' };
    case 'markdown': return { content: serializeMarkdownTokenList(collection, options), extension: 'md' };
    case 'scss': return { content: serializeScss(collection, options), extension: 'scss' };
    case 'tailwind-theme': return { content: serializeTailwindTheme(collection, options), extension: 'ts' };
    case 'typescript-nested': return { content: serializeTypeScriptNested(collection, options), extension: 'ts' };
  }
}

export function serializeFlatJson(collection: TokenCollection, options: ExportOptions): string {
  const jsonOptions: ExportOptions = { ...options, colorFormat: 'hex' };
  const values = Object.fromEntries(collection.tokens.map((token) => [
    formatTokenName(token.name, options.nameStyle),
    formatFlatJsonValue(token.value, token, jsonOptions),
  ]));
  return `${JSON.stringify(values, null, 2)}\n`;
}

function formatFlatJsonValue(
  value: TokenValue,
  token: Token,
  options: ExportOptions,
): unknown {
  switch (value.kind) {
    case 'easing':
      return easingJson(value.value);
    case 'timing':
      return { unit: 's', value: value.value };
    case 'composed-color':
      return {
        color: formatComposedColor(value.value, 'hex'),
        opacity: value.value.opacity,
        ...(value.value.colorAlias === undefined ? {} : { colorAlias: value.value.colorAlias.targetName }),
        ...(value.value.opacityAlias === undefined ? {} : { opacityAlias: value.value.opacityAlias.targetName }),
      };
    case 'alias':
      return value.value.resolvedValue === undefined
        ? formatTokenValue(token, options)
        : formatFlatJsonValue(value.value.resolvedValue, token, options);
    default:
      return formatTokenValue({ ...token, value }, options);
  }
}

function easingJson(easing: EasingValue): Record<string, unknown> {
  const bezier = easing.easingFunctionCubicBezier;
  const spring = easing.easingFunctionSpring;
  return {
    type: easing.type,
    ...(bezier === undefined
      ? {}
      : { cubicBezier: [bezier.x1, bezier.y1, bezier.x2, bezier.y2] }),
    ...(spring === undefined ? {} : { spring: { bounce: spring.bounce } }),
  };
}

export function serializeDtcg(collection: TokenCollection, options: ExportOptions): string {
  const jsonOptions: ExportOptions = { ...options, colorFormat: 'hex' };
  const root: Record<string, unknown> = {};
  for (const token of collection.tokens) {
    const segments = token.name.split('/').map((segment) => segment.trim()).filter(Boolean);
    let target = root;
    for (const segment of segments.slice(0, -1)) {
      const existing = target[segment];
      const child = typeof existing === 'object' && existing !== null
        ? existing as Record<string, unknown>
        : {};
      target[segment] = child;
      target = child;
    }
    target[segments[segments.length - 1] ?? 'unnamed'] = {
      $type: dtcgType(token),
      $value: dtcgValue(token, jsonOptions),
      ...(token.description ? { $description: token.description } : {}),
      ...dtcgExtensions(token),
    };
  }
  return `${JSON.stringify(root, null, 2)}\n`;
}

function unwrapTokenValue(value: TokenValue): Exclude<TokenValue, { kind: 'alias' }> | null {
  return value.kind === 'alias' ? value.value.resolvedValue ?? null : value;
}

function dtcgValue(token: Token, options: ExportOptions): unknown {
  const value = unwrapTokenValue(token.value);
  if (value?.kind === 'easing') {
    const easing = value.value;
    const bezier = easing.easingFunctionCubicBezier;
    if (easing.type === 'CUSTOM_CUBIC_BEZIER' && bezier !== undefined) {
      return [bezier.x1, bezier.y1, bezier.x2, bezier.y2];
    }
    return formatTokenValue(token, options);
  }
  if (value?.kind === 'timing') {
    return { unit: 's', value: value.value };
  }
  if (value?.kind === 'composed-color') {
    return formatComposedColor(value.value, 'hex');
  }
  return formatTokenValue(token, options);
}

function dtcgExtensions(token: Token): Record<string, unknown> {
  const value = unwrapTokenValue(token.value);
  if (value?.kind === 'easing') {
    const easing = value.value;
    if (easing.type !== 'CUSTOM_CUBIC_BEZIER') {
      return { $extensions: { 'com.tashil.easing': easingJson(easing) } };
    }
    return {};
  }
  if (value?.kind === 'composed-color') {
    const composed = value.value;
    return {
      $extensions: {
        'com.tashil.composedColor': {
          opacity: composed.opacity,
          ...(composed.colorAlias === undefined ? {} : { colorAlias: composed.colorAlias.targetName }),
          ...(composed.opacityAlias === undefined ? {} : { opacityAlias: composed.opacityAlias.targetName }),
        },
      },
    };
  }
  return {};
}

export function serializeMarkdownTokenList(
  collection: TokenCollection,
  options: ExportOptions,
): string {
  const entries = collection.tokens.map((token) => {
    const name = formatTokenName(token.name, options.nameStyle);
    const value = formatRawTokenValue(token, options);
    return `--${name}: ${value};`;
  });
  return [
    `# ${collection.name}`,
    '',
    '```text',
    ...entries,
    '```',
  ].join('\n');
}

export function serializeScss(collection: TokenCollection, options: ExportOptions): string {
  const entries = collection.tokens.map((token) => ({
    name: formatTokenName(token.name, options.nameStyle).replace(/[./]/g, '-'),
    value: formatTokenValue(token, options).replace(
      /var\(--([^),]+)\)/g,
      (_match, name: string) => `$${name.replace(/[\\./]/g, '-')}`,
    ),
  }));
  return [
    `// ${collection.name} — exported from Figma variables`,
    ...entries.map(({ name, value }) => `$${name}: ${value};`),
    '',
    '$tokens: (',
    ...entries.map(({ name }) => `  "${name}": $${name},`),
    ');',
  ].join('\n');
}

export function serializeTailwindTheme(collection: TokenCollection, options: ExportOptions): string {
  const entries = collection.tokens.map((token) => [
    formatTokenName(token.name, options.nameStyle),
    formatTokenValue(token, options),
  ] as const);
  return [
    `// ${collection.name} — exported from Figma variables`,
    'export default {',
    '  theme: {',
    '    extend: {',
    '      tokens: {',
    ...entries.map(([name, value]) => `        ${JSON.stringify(name)}: ${JSON.stringify(value)},`),
    '      },',
    '    },',
    '  },',
    '};',
  ].join('\n');
}

export function createTokenSnapshot(tokens: readonly Token[]): Record<string, string> {
  return Object.fromEntries(tokens.map((token) => [token.id, stableTokenValue(token)]));
}

function stableTokenValue(token: Token): string {
  const value = JSON.stringify({ name: token.name, resolvedType: token.resolvedType, value: token.value });
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function formatRawTokenValue(token: Token, options: ExportOptions): string {
  return formatTokenValue(token, options).replace(
    /var\(--([^)]*)\)/g,
    (_match, name: string) => `var(--${name.replace(/\\([./])/g, '$1')})`,
  );
}

function dtcgType(token: Token): string {
  if (token.resolvedType === 'COLOR') return 'color';
  if (token.resolvedType === 'BOOLEAN') return 'boolean';
  if (token.resolvedType === 'STRING') return 'string';
  if (token.resolvedType === 'EASING') {
    const value = unwrapTokenValue(token.value);
    return value?.kind === 'easing'
      && value.value.type === 'CUSTOM_CUBIC_BEZIER'
      && value.value.easingFunctionCubicBezier !== undefined
      ? 'cubicBezier'
      : 'string';
  }
  if (token.resolvedType === 'TIMING') return 'duration';
  return 'number';
}

type NestedTokenNode = {
  children: Map<string, NestedTokenNode>;
  value?: string;
};

export function serializeTypeScriptNested(
  collection: TokenCollection,
  options: ExportOptions,
): string {
  const typeName = toIdentifierPascalCase(collection.name);
  const varName = toIdentifierCamelCase(collection.name);
  const root: NestedTokenNode = { children: new Map() };

  for (const token of collection.tokens) {
    const segments = token.name
      .split('/')
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0);
    if (segments.length === 0) {
      continue;
    }

    let current = root;
    for (let index = 0; index < segments.length - 1; index += 1) {
      const key = formatSegmentKey(segments[index]!);
      let child = current.children.get(key);
      if (child === undefined) {
        child = { children: new Map() };
        current.children.set(key, child);
      }
      current = child;
    }

    const lastKey = formatSegmentKey(segments[segments.length - 1]!);
    let leaf = current.children.get(lastKey);
    if (leaf === undefined) {
      leaf = { children: new Map() };
      current.children.set(lastKey, leaf);
    }
    leaf.value = formatTokenValueAsJs(token, options);
  }

  const lines: string[] = [
    `import type { ${typeName} } from './types';`,
    '',
    `export const ${varName}: ${typeName} = {`,
  ];

  renderTree(root, 1, lines);
  lines.push('};');
  return `${lines.join('\n')}\n`;
}

function renderTree(node: NestedTokenNode, indentLevel: number, lines: string[]): void {
  const indent = '  '.repeat(indentLevel);
  for (const [key, child] of node.children.entries()) {
    const keyStr = /^\d+$/.test(key) || /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)
      ? key
      : JSON.stringify(key);
    if (child.children.size > 0) {
      lines.push(`${indent}${keyStr}: {`);
      renderTree(child, indentLevel + 1, lines);
      lines.push(`${indent}},`);
    } else if (child.value !== undefined) {
      lines.push(`${indent}${keyStr}: ${child.value},`);
    }
  }
}

function formatSegmentKey(raw: string): string {
  if (/^\d+$/.test(raw)) {
    return raw;
  }
  return toCamelCase(raw);
}

export function toIdentifierCamelCase(str: string): string {
  let parts = str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .split('-')
    .filter((p) => p.length > 0);
  while (parts.length > 1 && /^\d+$/.test(parts[0]!)) {
    parts = parts.slice(1);
  }
  if (parts.length === 0) {
    return 'tokens';
  }
  if (/^\d+$/.test(parts[0]!)) {
    return `tokens${parts.join('')}`;
  }
  return parts[0]!.toLowerCase() + parts.slice(1).map(capitalizeWord).join('');
}

export function toIdentifierPascalCase(str: string): string {
  let parts = str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .split('-')
    .filter((p) => p.length > 0);
  while (parts.length > 1 && /^\d+$/.test(parts[0]!)) {
    parts = parts.slice(1);
  }
  if (parts.length === 0) {
    return 'Tokens';
  }
  if (/^\d+$/.test(parts[0]!)) {
    return `Tokens${parts.join('')}`;
  }
  return parts.map(capitalizeWord).join('');
}

export function toCamelCase(str: string): string {
  const parts = str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .split('-')
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    return str;
  }
  return parts[0]!.toLowerCase() + parts.slice(1).map(capitalizeWord).join('');
}

export function toPascalCase(str: string): string {
  const parts = str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .split('-')
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    return 'Tokens';
  }
  return parts.map(capitalizeWord).join('');
}

function capitalizeWord(word: string): string {
  if (word.length === 0) return '';
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function formatAliasJsExpression(targetName: string): string {
  const segments = targetName
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (segments.length === 0) {
    return 'undefined';
  }
  const first = toCamelCase(segments[0]!);
  let result = first;
  for (let index = 1; index < segments.length; index += 1) {
    const seg = segments[index]!;
    if (/^\d+$/.test(seg)) {
      result += `[${seg}]`;
    } else {
      const camel = toCamelCase(seg);
      if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(camel)) {
        result += `.${camel}`;
      } else {
        result += `[${JSON.stringify(seg)}]`;
      }
    }
  }
  return result;
}

function formatTokenValueAsJs(token: Token, options: ExportOptions): string {
  return formatTokenValueOfAsJs(token.value, token, options);
}

function formatTokenValueOfAsJs(
  value: TokenValue,
  token: Token,
  options: ExportOptions,
): string {
  switch (value.kind) {
    case 'color': {
      const colorFormat = options.colorFormat === 'variable' ? 'hex' : options.colorFormat;
      const color = formatColor(value.value, colorFormat);
      return `'${color}'`;
    }
    case 'alias': {
      if (options.colorFormat === 'variable') {
        return formatAliasJsExpression(value.value.targetName);
      }
      if (value.value.resolvedValue !== undefined) {
        return formatTokenValueOfAsJs(value.value.resolvedValue, token, options);
      }
      return formatAliasJsExpression(value.value.targetName);
    }
    case 'number': {
      const num = formatNumber(value.value, token, options);
      return num.endsWith('rem') || num.endsWith('px') ? `'${num}'` : num;
    }
    case 'string':
      return JSON.stringify(value.value);
    case 'boolean':
      return value.value ? 'true' : 'false';
    case 'easing':
      return `'${formatEasing(value.value)}'`;
    case 'timing':
      return `'${formatDuration(value.value)}'`;
    case 'composed-color':
      return `'${formatComposedColor(value.value, 'rgba')}'`;
  }
}
