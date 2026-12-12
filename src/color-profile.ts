/**
 * Pure color-space normalization.
 *
 * Figma document colors are profile-relative: paint/effect `r`/`g`/`b` are the
 * projection for the document's color profile, and authored colors may carry a
 * `sourceColor` in SRGB, DISPLAY_P3, HSL, HSB, OKLAB, or OKLCH. The plugin's
 * exported token/doc values are sRGB-oriented (hex, rgb(), DTCG), so every
 * color that leaves an adapter is normalized here first.
 *
 * No Figma typings and no runtime APIs: this module compiles in the pure test
 * project and can be used by every adapter.
 */

export type DocumentColorProfile = 'LEGACY' | 'SRGB' | 'DISPLAY_P3';

export type SourceColor =
  | { readonly space: 'SRGB' | 'DISPLAY_P3'; readonly r: number; readonly g: number; readonly b: number }
  | { readonly space: 'HSL'; readonly h: number; readonly s: number; readonly l: number }
  | { readonly space: 'HSB'; readonly h: number; readonly s: number; readonly b: number }
  | { readonly space: 'OKLAB'; readonly l: number; readonly a: number; readonly b: number }
  | { readonly space: 'OKLCH'; readonly l: number; readonly c: number; readonly h: number };

export type ColorChannels = { r: number; g: number; b: number; a?: number };

export type NormalizeColorInput = {
  color: { r: number; g: number; b: number; a?: number };
  /** The document's profile, used when `sourceColor` is absent. */
  profile?: DocumentColorProfile;
  /** Authored color space carried by paints, gradient stops, and effects. */
  sourceColor?: SourceColor;
};

/**
 * Normalize a Figma color to sRGB.
 *
 * When `sourceColor` is present it wins; otherwise the document profile is
 * used. `LEGACY` documents are treated as sRGB because Figma exposes no
 * original profile for them.
 */
export function normalizeColorToSrgb(input: NormalizeColorInput): ColorChannels {
  const source = input.sourceColor;
  let color: { r: number; g: number; b: number };
  if (source !== undefined) {
    color = sourceColorToSrgb(source);
  } else if (input.profile === 'DISPLAY_P3') {
    color = displayP3ToSrgb(input.color);
  } else {
    color = {
      r: input.color.r,
      g: input.color.g,
      b: input.color.b,
    };
  }

  return {
    r: clamp01(color.r),
    g: clamp01(color.g),
    b: clamp01(color.b),
    ...(input.color.a === undefined ? {} : { a: clamp01(input.color.a) }),
  };
}

function sourceColorToSrgb(source: SourceColor): { r: number; g: number; b: number } {
  switch (source.space) {
    case 'SRGB':
      return { r: source.r, g: source.g, b: source.b };
    case 'DISPLAY_P3':
      return displayP3ToSrgb(source);
    case 'HSL':
      return hslToSrgb(source.h, source.s, source.l);
    case 'HSB':
      return hsbToSrgb(source.h, source.s, source.b);
    case 'OKLAB':
      return oklabToSrgb(source.l, source.a, source.b);
    case 'OKLCH': {
      const radians = (source.h * Math.PI) / 180;
      return oklabToSrgb(
        source.l,
        source.c * Math.cos(radians),
        source.c * Math.sin(radians),
      );
    }
  }
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** sRGB transfer function, decode to linear light. */
function srgbDecode(value: number): number {
  const channel = clamp01(value);
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

/** sRGB transfer function, encode from linear light. */
function srgbEncode(value: number): number {
  const channel = clamp01(value);
  return channel <= 0.0031308
    ? channel * 12.92
    : 1.055 * channel ** (1 / 2.4) - 0.055;
}

// Display P3 uses the sRGB transfer function with wider primaries. This is the
// standard linear-P3 → linear-sRGB matrix.
const DISPLAY_P3_TO_SRGB_LINEAR: readonly (readonly [number, number, number])[] = [
  [1.2249401, -0.2249404, 0],
  [-0.0420569, 1.0420571, 0],
  [-0.0196376, -0.0786361, 1.0982735],
];

function displayP3ToSrgb(color: { r: number; g: number; b: number }): { r: number; g: number; b: number } {
  const p3 = [srgbDecode(color.r), srgbDecode(color.g), srgbDecode(color.b)] as const;
  const linear = DISPLAY_P3_TO_SRGB_LINEAR.map(
    ([r, g, b]) => r * p3[0] + g * p3[1] + b * p3[2],
  );
  return {
    r: srgbEncode(linear[0]),
    g: srgbEncode(linear[1]),
    b: srgbEncode(linear[2]),
  };
}

function hslToSrgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const saturation = clamp01(s);
  const lightness = clamp01(l);
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = chroma;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = chroma;
  } else if (hue < 180) {
    g = chroma;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = chroma;
  } else if (hue < 300) {
    r = x;
    b = chroma;
  } else {
    r = chroma;
    b = x;
  }

  return { r: r + m, g: g + m, b: b + m };
}

function hsbToSrgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const saturation = clamp01(s);
  const brightness = clamp01(v);
  const chroma = brightness * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = brightness - chroma;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = chroma;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = chroma;
  } else if (hue < 180) {
    g = chroma;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = chroma;
  } else if (hue < 300) {
    r = x;
    b = chroma;
  } else {
    r = chroma;
    b = x;
  }

  return { r: r + m, g: g + m, b: b + m };
}

/** OKLab → linear sRGB (Björn Ottosson's matrices). */
function oklabToSrgb(l: number, a: number, b: number): { r: number; g: number; b: number } {
  const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = lPrime ** 3;
  const m3 = mPrime ** 3;
  const s3 = sPrime ** 3;

  return {
    r: srgbEncode(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    g: srgbEncode(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    b: srgbEncode(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  };
}
