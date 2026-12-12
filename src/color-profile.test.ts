import { describe, expect, it } from 'vitest';
import { normalizeColorToSrgb } from './color-profile';

function expectChannels(
  actual: { r: number; g: number; b: number; a?: number },
  expected: { r: number; g: number; b: number; a?: number },
): void {
  expect(actual.r).toBeCloseTo(expected.r, 3);
  expect(actual.g).toBeCloseTo(expected.g, 3);
  expect(actual.b).toBeCloseTo(expected.b, 3);
  if (expected.a === undefined) {
    expect(actual.a).toBeUndefined();
  } else {
    expect(actual.a).toBeCloseTo(expected.a, 3);
  }
}

describe('normalizeColorToSrgb', () => {
  it('leaves sRGB colors unchanged and preserves alpha', () => {
    expectChannels(
      normalizeColorToSrgb({ color: { r: 0.2, g: 0.4, b: 0.8, a: 0.5 }, profile: 'SRGB' }),
      { r: 0.2, g: 0.4, b: 0.8, a: 0.5 },
    );
  });

  it('treats LEGACY and missing profiles as sRGB', () => {
    expectChannels(
      normalizeColorToSrgb({ color: { r: 0.2, g: 0.4, b: 0.8 }, profile: 'LEGACY' }),
      { r: 0.2, g: 0.4, b: 0.8 },
    );
    expectChannels(
      normalizeColorToSrgb({ color: { r: 0.2, g: 0.4, b: 0.8 } }),
      { r: 0.2, g: 0.4, b: 0.8 },
    );
  });

  it('converts HSL source colors', () => {
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0, g: 0, b: 0 },
        sourceColor: { space: 'HSL', h: 0, s: 1, l: 0.5 },
      }),
      { r: 1, g: 0, b: 0 },
    );
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0, g: 0, b: 0 },
        sourceColor: { space: 'HSL', h: 120, s: 1, l: 0.5 },
      }),
      { r: 0, g: 1, b: 0 },
    );
  });

  it('converts HSB source colors', () => {
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0, g: 0, b: 0 },
        sourceColor: { space: 'HSB', h: 240, s: 1, b: 1 },
      }),
      { r: 0, g: 0, b: 1 },
    );
  });

  it('converts OKLCH white and black', () => {
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0, g: 0, b: 0 },
        sourceColor: { space: 'OKLCH', l: 1, c: 0, h: 0 },
      }),
      { r: 1, g: 1, b: 1 },
    );
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 1, g: 1, b: 1 },
        sourceColor: { space: 'OKLCH', l: 0, c: 0, h: 0 },
      }),
      { r: 0, g: 0, b: 0 },
    );
  });

  it('converts Display P3 to sRGB', () => {
    // A warm Display-P3 color; the expected value comes from the standard
    // linear-P3 → linear-sRGB matrix.
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0.9, g: 0.4, b: 0.2 },
        profile: 'DISPLAY_P3',
      }),
      { r: 0.9706, g: 0.358, b: 0.1027 },
    );
    // Neutral colors are unchanged because the matrix rows sum to one.
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0.5, g: 0.5, b: 0.5 },
        profile: 'DISPLAY_P3',
      }),
      { r: 0.5, g: 0.5, b: 0.5 },
    );
  });

  it('prefers an authored sourceColor over the document profile', () => {
    expectChannels(
      normalizeColorToSrgb({
        color: { r: 0.1, g: 0.2, b: 0.3 },
        profile: 'DISPLAY_P3',
        sourceColor: { space: 'SRGB', r: 0.8, g: 0.2, b: 0.1 },
      }),
      { r: 0.8, g: 0.2, b: 0.1 },
    );
  });
});
