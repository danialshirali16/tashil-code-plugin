import { describe, expect, it } from 'vitest';
import * as tokenDocModel from './token-doc-model';
import { buildTokenDocDocument, computeCollectionHash, type RawCollectionData } from './token-doc-model';

describe('buildTokenDocDocument', () => {
  const sampleCollection: RawCollectionData = {
    collectionId: 'col-1',
    collectionName: 'Colors',
    modes: [
      { modeId: 'm1', name: 'Light' },
      { modeId: 'm2', name: 'Dark' },
    ],
    tokens: [
      {
        id: 'tok-1',
        name: 'color/text/default',
        valuesByMode: {
          m1: { isColor: true, value: { r: 0.06, g: 0.1, b: 0.16 } },
          m2: { isColor: true, value: { r: 1, g: 1, b: 1 } },
        },
      },
      {
        id: 'tok-2',
        name: 'color/bg/default',
        valuesByMode: {
          m1: { aliasTargetName: 'color/primary/500', isColor: true, value: { r: 0.14, g: 0.39, b: 0.92 } },
          m2: { aliasTargetName: 'color/primary/400', isColor: true, value: { r: 0.2, g: 0.5, b: 1 } },
        },
      },
      {
        id: 'tok-3',
        name: 'color/border/subtle',
        valuesByMode: {
          m1: { isColor: true, value: { r: 0.9, g: 0.91, b: 0.92 } },
          m2: { isColor: true, value: { r: 0.2, g: 0.22, b: 0.25 } },
        },
      },
    ],
  };

  it('summarizes generated groups from token names without resolving token values', () => {
    const summarize = (tokenDocModel as unknown as {
      summarizeTokenDocGroups?: (
        tokenNames: readonly string[],
        collectionName: string,
      ) => { groupCount: number; groupNames: string[] };
    }).summarizeTokenDocGroups;

    expect(summarize).toBeTypeOf('function');
    if (!summarize) return;

    expect(summarize([
      'color/text/default',
      'color/bg/default',
      'color/bg/hover',
      'Radius/Card',
    ], 'Colors')).toEqual({
      groupCount: 3,
      groupNames: ['text', 'bg', 'Radius'],
    });
  });

  it('caps slash-based groups at the selected depth without expanding token values', () => {
    const tokenNames = [
      'color/surface/brand/default/hover',
      'color/surface/neutral/pressed/value',
      'color/text/interactive/default/hover',
    ];

    expect(tokenDocModel.summarizeTokenDocGroups(tokenNames, 'Colors', '1')).toEqual({
      groupCount: 2,
      groupNames: ['surface', 'text'],
    });
    expect(tokenDocModel.summarizeTokenDocGroups(tokenNames, 'Colors', '2')).toEqual({
      groupCount: 3,
      groupNames: ['surface / brand', 'surface / neutral', 'text / interactive'],
    });
    expect(tokenDocModel.summarizeTokenDocGroups(tokenNames, 'Colors', '3')).toEqual({
      groupCount: 3,
      groupNames: [
        'surface / brand / default',
        'surface / neutral / pressed',
        'text / interactive / default',
      ],
    });
  });

  it('groups tokens into logical semantic sections', () => {
    const doc = buildTokenDocDocument(sampleCollection);

    expect(doc.title).toBe('Colors');
    expect(doc.totalTokens).toBe(3);
    expect(doc.modes).toHaveLength(2);
    expect(doc.sections.length).toBeGreaterThanOrEqual(3);

    const sectionIds = doc.sections.map((s) => s.id);
    expect(sectionIds).toEqual(['text', 'bg', 'border']);
  });

  it('preserves exact section and row order from input collection', () => {
    const customCollection: RawCollectionData = {
      collectionId: 'col-order',
      collectionName: 'OrderTest',
      modes: [{ modeId: 'm1', name: 'Default' }],
      tokens: [
        { id: 't1', name: 'Spacing/Large', valuesByMode: { m1: { value: 24 } } },
        { id: 't2', name: 'Spacing/Small', valuesByMode: { m1: { value: 8 } } },
        { id: 't3', name: 'Spacing/Medium', valuesByMode: { m1: { value: 16 } } },
        { id: 't4', name: 'Radius/Pill', valuesByMode: { m1: { value: 999 } } },
        { id: 't5', name: 'Radius/Card', valuesByMode: { m1: { value: 12 } } },
      ],
    };

    const doc = buildTokenDocDocument(customCollection);
    expect(doc.sections.map((s) => s.id)).toEqual(['spacing', 'radius']);

    const spacingSection = doc.sections.find((s) => s.id === 'spacing');
    expect(spacingSection!.tokens.map((t) => t.name)).toEqual([
      'Spacing/Large',
      'Spacing/Small',
      'Spacing/Medium',
    ]);

    const radiusSection = doc.sections.find((s) => s.id === 'radius');
    expect(radiusSection!.tokens.map((t) => t.name)).toEqual([
      'Radius/Pill',
      'Radius/Card',
    ]);
  });

  it('keeps root-level tokens in source order without forcing General to the front', () => {
    const collection: RawCollectionData = {
      collectionId: 'col-general-first',
      collectionName: 'Foundations',
      modes: [{ modeId: 'default', name: 'Default' }],
      tokens: [
        { id: 'nested', name: 'Spacing/Large', valuesByMode: { default: { value: 24 } } },
        { id: 'root', name: 'BaseSize', valuesByMode: { default: { value: 16 } } },
        { id: 'nested-2', name: 'Radius/Card', valuesByMode: { default: { value: 12 } } },
      ],
    };

    const doc = buildTokenDocDocument(collection);

    expect(doc.sections.map((section) => section.id)).toEqual(['spacing', 'general', 'radius']);
    expect(doc.sections[1]?.tokens.map((token) => token.name)).toEqual(['BaseSize']);
    expect(tokenDocModel.summarizeTokenDocGroups(
      collection.tokens.map((token) => token.name),
      collection.collectionName,
    ).groupNames).toEqual(['Spacing', 'General', 'Radius']);
  });

  it('computes deterministic content hash', () => {
    const hash1 = computeCollectionHash(sampleCollection);
    const hash2 = computeCollectionHash(sampleCollection);
    expect(hash1).toBe(hash2);
    expect(typeof hash1).toBe('string');
    expect(hash1.length).toBeGreaterThan(0);
  });

  it('stores grouping depth and includes non-full depth in the document hash', () => {
    const fullDepthDoc = buildTokenDocDocument(sampleCollection);
    const limitedDepthDoc = buildTokenDocDocument(sampleCollection, '3');

    expect(fullDepthDoc.groupingDepth).toBe('all');
    expect(limitedDepthDoc.groupingDepth).toBe('3');
    expect(limitedDepthDoc.contentHash).not.toBe(fullDepthDoc.contentHash);
    expect(fullDepthDoc.contentHash).toBe(computeCollectionHash(sampleCollection));
  });

  it('resolves color hex values and aliases per mode', () => {
    const doc = buildTokenDocDocument(sampleCollection);
    const bgSection = doc.sections.find((s) => s.id === 'bg');
    expect(bgSection).toBeDefined();

    const bgToken = bgSection!.tokens.find((t) => t.name === 'color/bg/default');
    expect(bgToken).toBeDefined();
    expect(bgToken!.valuesByMode.m1.aliasTargetName).toBe('color/primary/500');
    expect(bgToken!.valuesByMode.m1.resolvedType).toBe('COLOR');
    expect(bgToken!.valuesByMode.m1.hexColor).toBe('#2463eb');
  });

  it('formats easing, timing, and composed color values', () => {
    const collection: RawCollectionData = {
      collectionId: 'motion',
      collectionName: 'Motion',
      modes: [{ modeId: 'm1', name: 'Default' }],
      tokens: [
        {
          id: 'ease',
          name: 'ease/standard',
          valuesByMode: {
            m1: {
              resolvedType: 'EASING',
              value: {
                type: 'CUSTOM_CUBIC_BEZIER',
                easingFunctionCubicBezier: { x1: 0.4, y1: 0, x2: 0.2, y2: 1 },
              },
            },
          },
        },
        {
          id: 'duration',
          name: 'duration/fast',
          valuesByMode: { m1: { resolvedType: 'TIMING', value: 0.3 } },
        },
        {
          id: 'veil',
          name: 'color/brand-veil',
          valuesByMode: {
            m1: {
              isColor: true,
              resolvedType: 'COLOR',
              value: { color: { r: 0.1, g: 0.2, b: 0.9 }, opacity: 0.5 },
            },
          },
        },
      ],
    };

    const doc = buildTokenDocDocument(collection);
    const tokens = doc.sections.flatMap((section) => section.tokens);

    const ease = tokens.find((token) => token.name === 'ease/standard');
    expect(ease!.valuesByMode.m1).toMatchObject({
      rawValue: 'cubic-bezier(0.4, 0, 0.2, 1)',
      resolvedType: 'EASING',
    });
    expect(ease!.valuesByMode.m1.easing?.type).toBe('CUSTOM_CUBIC_BEZIER');

    const duration = tokens.find((token) => token.name === 'duration/fast');
    expect(duration!.valuesByMode.m1).toMatchObject({
      rawValue: 0.3,
      resolvedType: 'TIMING',
      unit: 's',
    });

    const veil = tokens.find((token) => token.name === 'color/brand-veil');
    expect(veil!.valuesByMode.m1).toMatchObject({
      composedOpacity: 0.5,
      hexColor: '#1a33e680',
      resolvedType: 'COLOR',
    });
  });

  it('falls back safely for unresolved easing and composed-color aliases', () => {
    const collection = {
      collectionId: 'unresolved',
      collectionName: 'Unresolved',
      modes: [{ modeId: 'm1', name: 'Default' }],
      tokens: [
        {
          id: 'ease-alias',
          name: 'ease/remote',
          valuesByMode: {
            m1: {
              resolvedType: 'EASING',
              value: { type: 'VARIABLE_ALIAS', id: 'remote-ease' },
            },
          },
        },
        {
          id: 'composed-alias',
          name: 'color/remote-composed',
          valuesByMode: {
            m1: {
              resolvedType: 'COLOR',
              value: {
                color: { type: 'VARIABLE_ALIAS', id: 'remote-color' },
                opacity: { type: 'VARIABLE_ALIAS', id: 'remote-opacity' },
              },
            },
          },
        },
      ],
    } as unknown as RawCollectionData;

    const doc = buildTokenDocDocument(collection);
    const tokens = doc.sections.flatMap((section) => section.tokens);

    const ease = tokens.find((token) => token.name === 'ease/remote');
    expect(typeof ease!.valuesByMode.m1.rawValue).toBe('string');
    expect(ease!.valuesByMode.m1.rawValue).not.toBe('undefined');
    expect(ease!.valuesByMode.m1.easing).toBeUndefined();

    const composed = tokens.find((token) => token.name === 'color/remote-composed');
    expect(composed!.valuesByMode.m1.hexColor).toBeUndefined();
    expect(String(composed!.valuesByMode.m1.rawValue)).not.toContain('NaN');
  });

  it('generates dynamic headlines and descriptions for arbitrary groups and token types', () => {
    const arbitraryCollection: RawCollectionData = {
      collectionId: 'col-dyn',
      collectionName: 'CustomDesignTokens',
      modes: [{ modeId: 'm1', name: 'Default' }],
      tokens: [
        { id: 't1', name: 'custom-surface/container_fill', valuesByMode: { m1: { isColor: true, value: { r: 0.1, g: 0.1, b: 0.1 } } } },
        { id: 't2', name: 'Button/Primary/height', valuesByMode: { m1: { isFloat: true, value: 40 } } },
        { id: 't3', name: 'Alert/Toast/background', valuesByMode: { m1: { isColor: true, value: { r: 0.9, g: 0.2, b: 0.2 } } } },
        { id: 't4', name: 'CustomComponent/isActive', valuesByMode: { m1: { value: true } } },
      ],
    };

    const doc = buildTokenDocDocument(arbitraryCollection);

    const surfaceSec = doc.sections.find((s) => s.id === 'custom-surface');
    expect(surfaceSec).toBeDefined();
    expect(surfaceSec!.headline).toBe('custom-surface');
    expect(surfaceSec!.description).toContain('background surfaces');

    const buttonSec = doc.sections.find((s) => s.id === 'button-primary');
    expect(buttonSec).toBeDefined();
    expect(buttonSec!.headline).toBe('Button / Primary');
    expect(buttonSec!.description).toContain('Button / Primary components');

    const alertSec = doc.sections.find((s) => s.id === 'alert-toast');
    expect(alertSec).toBeDefined();
    expect(alertSec!.headline).toBe('Alert / Toast');
    expect(alertSec!.description).toContain('Status and messaging tokens');

    const customSec = doc.sections.find((s) => s.id === 'customcomponent');
    expect(customSec).toBeDefined();
    expect(customSec!.headline).toBe('CustomComponent');
    expect(customSec!.description).toContain('CustomComponent components');
  });
});
