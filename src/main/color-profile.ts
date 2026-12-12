import type { DocumentColorProfile } from '../color-profile';

/**
 * Read the current document's color profile once per adapter operation.
 * Defensive because older test doubles and legacy files may not expose it.
 */
export function readDocumentColorProfile(): DocumentColorProfile {
  try {
    const profile = (figma.root as { documentColorProfile?: string }).documentColorProfile;
    return profile === 'DISPLAY_P3' || profile === 'SRGB' ? profile : 'LEGACY';
  } catch {
    return 'LEGACY';
  }
}
