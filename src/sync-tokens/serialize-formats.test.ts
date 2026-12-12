import { describe, expect, it } from 'vitest';
import { serializeTokenCollection } from './serialize-formats';
import type { ExportOptions, TokenCollection } from './types';

const collection: TokenCollection = {
  defaultModeId: 'light', id: 'core', modes: [{ modeId: 'light', name: 'Light' }], name: 'Core',
  tokens: [
    { id: 'color', name: 'Color/Primary', resolvedType: 'COLOR', scopes: [], value: { kind: 'color', value: { r: 1, g: 0, b: 0 } } },
    { id: 'space', name: 'Space/Small', resolvedType: 'FLOAT', scopes: ['GAP'], value: { kind: 'number', value: 8 } },
  ],
};
const base: ExportOptions = { colorFormat: 'hex', convertPxToRem: true, modesByCollection: {}, nameStyle: 'lower-hyphen', rootFontSize: 16 };

describe('extended token serializers', () => {
  it.each([
    ['markdown', 'md', '--color-primary: #ff0000;', '--space-small: 0.5rem;'],
    ['scss', 'scss', '$color-primary: #ff0000;', '$tokens: ('],
    ['tailwind-theme', 'ts', 'export default {', '"space-small": "0.5rem"'],
    ['json-flat', 'json', '"color-primary": "#ff0000"', '"space-small": "0.5rem"'],
    ['json-dtcg', 'json', '"$type": "color"', '"$value": "0.5rem"'],
    ['typescript-nested', 'ts', 'export const core: Core = {', 'primary: \'#ff0000\''],
  ] as const)('generates %s output', (outputFormat, extension, first, second) => {
    const result = serializeTokenCollection(collection, { ...base, outputFormat });
    expect(result.extension).toBe(extension);
    expect(result.content).toContain(first);
    expect(result.content).toContain(second);
    expect(result.content).toMatchSnapshot();
  });

  it('keeps omitted outputFormat byte-identical to CSS', () => {
    expect(serializeTokenCollection(collection, base).content).toMatchSnapshot();
  });

  it('serializes complex nested hierarchy and alias references in typescript-nested', () => {
    const themeCollection: TokenCollection = {
      defaultModeId: 'default',
      id: 'theme',
      modes: [{ modeId: 'default', name: 'Default' }],
      name: '2. Product Tokens',
      tokens: [
        {
          id: 't1',
          name: 'text/default',
          resolvedType: 'COLOR',
          scopes: [],
          value: { kind: 'alias', value: { targetName: 'raw-color/gray/900' } },
        },
        {
          id: 't2',
          name: 'text/accent/blue/bold',
          resolvedType: 'COLOR',
          scopes: [],
          value: { kind: 'alias', value: { targetName: 'shades/blue/800' } },
        },
        {
          id: 't3',
          name: 'alpha/white/8',
          resolvedType: 'COLOR',
          scopes: [],
          value: { kind: 'color', value: { r: 1, g: 1, b: 1, a: 0.08 } },
        },
        {
          id: 't4',
          name: 'shades/pink/25',
          resolvedType: 'COLOR',
          scopes: [],
          value: { kind: 'color', value: { r: 0.98, g: 0.93, b: 0.95 } },
        },
      ],
    };

    const resultVariable = serializeTokenCollection(themeCollection, {
      ...base,
      colorFormat: 'variable',
      outputFormat: 'typescript-nested',
    });

    expect(resultVariable.extension).toBe('ts');
    expect(resultVariable.content).toContain('import type { ProductTokens } from \'./types\';');
    expect(resultVariable.content).toContain('export const productTokens: ProductTokens = {');
    expect(resultVariable.content).toContain('default: rawColor.gray[900],');
    expect(resultVariable.content).toContain('bold: shades.blue[800],');
    expect(resultVariable.content).toContain('8: \'#ffffff14\',');
    expect(resultVariable.content).toContain('25: \'#faedf2\',');

    const resultHex = serializeTokenCollection({
      ...themeCollection,
      tokens: [
        {
          id: 't1',
          name: 'text/default',
          resolvedType: 'COLOR',
          scopes: [],
          value: {
            kind: 'alias',
            value: {
              resolvedValue: { kind: 'color', value: { r: 0.06, g: 0.09, b: 0.16 } },
              targetName: 'raw-color/gray/900',
            },
          },
        },
      ],
    }, {
      ...base,
      colorFormat: 'hex',
      outputFormat: 'typescript-nested',
    });
    expect(resultHex.content).toContain('default: \'#0f1729\',');

    const resultRgba = serializeTokenCollection(themeCollection, {
      ...base,
      colorFormat: 'rgba',
      outputFormat: 'typescript-nested',
    });
    expect(resultRgba.content).toContain('8: \'rgba(255, 255, 255, 0.08)\',');
    expect(resultRgba.content).toContain('25: \'rgba(250, 237, 242, 1)\',');

    const resultRgb = serializeTokenCollection(themeCollection, {
      ...base,
      colorFormat: 'rgb',
      outputFormat: 'typescript-nested',
    });
    expect(resultRgb.content).toContain('8: \'rgb(255, 255, 255)\',');
    expect(resultRgb.content).toContain('25: \'rgb(250, 237, 242)\',');
  });

  it.each([
    ['lower-dot', '--color.primary: #ff0000;'],
    ['title-dot', '--Color.Primary: #ff0000;'],
  ] as const)('preserves raw %s paths in Markdown', (nameStyle, declaration) => {
    const result = serializeTokenCollection(collection, {
      ...base,
      nameStyle,
      outputFormat: 'markdown',
    });
    expect(result.content).toContain(declaration);
    expect(result.content).not.toContain('\\.');
  });

  it('serializes easing, timing, and composed color values', () => {
    const motionCollection: TokenCollection = {
      defaultModeId: 'default',
      id: 'motion',
      modes: [{ modeId: 'default', name: 'Default' }],
      name: 'Motion',
      tokens: [
        {
          id: 'ease', name: 'Ease/Standard', resolvedType: 'EASING', scopes: [],
          value: {
            kind: 'easing',
            value: {
              type: 'CUSTOM_CUBIC_BEZIER',
              easingFunctionCubicBezier: { x1: 0.4, y1: 0, x2: 0.2, y2: 1 },
            },
          },
        },
        {
          id: 'spring', name: 'Ease/Spring', resolvedType: 'EASING', scopes: [],
          value: {
            kind: 'easing',
            value: { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: 0.4 } },
          },
        },
        {
          id: 'ease-alias', name: 'Ease/Aliased', resolvedType: 'EASING', scopes: [],
          value: {
            kind: 'alias',
            value: {
              resolvedValue: {
                kind: 'easing',
                value: {
                  type: 'CUSTOM_CUBIC_BEZIER',
                  easingFunctionCubicBezier: { x1: 0.4, y1: 0, x2: 0.2, y2: 1 },
                },
              },
              targetName: 'Ease/Standard',
            },
          },
        },
        {
          id: 'duration', name: 'Duration/Fast', resolvedType: 'TIMING', scopes: [],
          value: { kind: 'timing', value: 0.3 },
        },
        {
          id: 'veil', name: 'Color/Brand-Veil', resolvedType: 'COLOR', scopes: [],
          value: { kind: 'composed-color', value: { color: { r: 0.1, g: 0.2, b: 0.9 }, opacity: 0.5 } },
        },
      ],
    };

    const css = serializeTokenCollection(motionCollection, { ...base, outputFormat: 'css' }).content;
    expect(css).toContain('--ease-standard: cubic-bezier(0.4, 0, 0.2, 1);');
    expect(css).toContain('--ease-aliased: cubic-bezier(0.4, 0, 0.2, 1);');
    expect(css).toContain('--duration-fast: 300ms;');
    expect(css).toContain('--color-brand-veil: #1a33e680;');
    expect(css).toContain('linear(');
    expect(css).toContain('100% 1');
    expect(css).not.toContain('1000%');

    const flat = JSON.parse(
      serializeTokenCollection(motionCollection, { ...base, outputFormat: 'json-flat' }).content,
    );
    expect(flat['ease-standard']).toEqual({
      cubicBezier: [0.4, 0, 0.2, 1],
      type: 'CUSTOM_CUBIC_BEZIER',
    });
    expect(flat['duration-fast']).toEqual({ unit: 's', value: 0.3 });
    expect(flat['color-brand-veil']).toEqual({ color: '#1a33e680', opacity: 0.5 });

    const dtcg = JSON.parse(
      serializeTokenCollection(motionCollection, { ...base, outputFormat: 'json-dtcg' }).content,
    );
    expect(dtcg.Ease.Standard).toEqual({
      $type: 'cubicBezier',
      $value: [0.4, 0, 0.2, 1],
    });
    expect(dtcg.Ease.Spring.$type).toBe('string');
    expect(dtcg.Ease.Spring.$extensions['com.tashil.easing']).toEqual({
      spring: { bounce: 0.4 },
      type: 'CUSTOM_SPRING',
    });
    expect(dtcg.Ease.Aliased).toEqual({
      $type: 'cubicBezier',
      $value: [0.4, 0, 0.2, 1],
    });
    expect(dtcg.Duration.Fast).toEqual({
      $type: 'duration',
      $value: { unit: 's', value: 0.3 },
    });
    expect(dtcg.Color['Brand-Veil']).toEqual({
      $type: 'color',
      $value: '#1a33e680',
      $extensions: { 'com.tashil.composedColor': { opacity: 0.5 } },
    });

    const scss = serializeTokenCollection(motionCollection, { ...base, outputFormat: 'scss' }).content;
    expect(scss).toContain('$ease-standard: cubic-bezier(0.4, 0, 0.2, 1);');
    expect(scss).toContain('$duration-fast: 300ms;');

    const tailwind = serializeTokenCollection(
      motionCollection,
      { ...base, outputFormat: 'tailwind-theme' },
    ).content;
    expect(tailwind).toContain('"duration-fast": "300ms"');

    const typescript = serializeTokenCollection(
      motionCollection,
      { ...base, outputFormat: 'typescript-nested' },
    ).content;
    expect(typescript).toContain('standard: \'cubic-bezier(0.4, 0, 0.2, 1)\'');
    expect(typescript).toContain('fast: \'300ms\'');
    expect(typescript).toContain('brandVeil: \'rgba(26, 51, 230, 0.5)\'');
  });

  it('includes $description in DTCG JSON when token has a description', () => {
    const descCollection: TokenCollection = {
      defaultModeId: 'default',
      id: 'desc-col',
      modes: [{ modeId: 'default', name: 'Default' }],
      name: 'Descriptions',
      tokens: [
        {
          description: 'The primary brand color for buttons and links',
          id: 'c1',
          name: 'color/brand/primary',
          resolvedType: 'COLOR',
          scopes: [],
          value: { kind: 'color', value: { r: 0.1, g: 0.2, b: 0.9 } },
        },
        {
          id: 'c2',
          name: 'color/brand/secondary',
          resolvedType: 'COLOR',
          scopes: [],
          value: { kind: 'color', value: { r: 0.5, g: 0.5, b: 0.5 } },
        },
      ],
    };
    const result = serializeTokenCollection(descCollection, {
      ...base,
      outputFormat: 'json-dtcg',
    });
    const parsed = JSON.parse(result.content);
    expect(parsed.color.brand.primary).toEqual({
      $description: 'The primary brand color for buttons and links',
      $type: 'color',
      $value: '#1a33e6',
    });
    expect(parsed.color.brand.secondary).toEqual({
      $type: 'color',
      $value: '#808080',
    });
    expect(parsed.color.brand.secondary.$description).toBeUndefined();
  });
});

