/**
 * Format connected-component usages as copyable TypeScript snippets for Dev
 * Mode. Code generation only — no CSS inspection or Figma runtime access.
 */

import { renderImportLines } from './imports';
import type { ComponentUsage } from './types';

export type ConnectedComponentEntry = {
  nodeId: string;
  layerPath: string[];
  componentName: string;
  usage: ComponentUsage;
};

export function formatUsageSnippet(usage: ComponentUsage): string {
  return [renderImportLines(usage.imports), '', usage.jsx].join('\n');
}

export type ConnectedComponentsSnippetOptions = {
  /**
   * Emit a `//./ …` source comment above each usage, showing where the
   * instance lives inside the selected tree. Defaults to true; the Dev Mode
   * "Layer path comments" preference turns it off.
   */
  pathComments?: boolean;
};

/**
 * Format a selection's connected components as one copyable TypeScript
 * snippet: deduplicated imports, then each usage optionally preceded by its
 * source comment.
 *
 * When the same imported name arrives from two different modules, cross-entry
 * import dedup would require rewriting JSX to aliased names; instead the rare
 * conflict case falls back to per-entry snippets (each individually valid).
 */
export function formatConnectedComponentsSnippet(
  entries: readonly ConnectedComponentEntry[],
  options: ConnectedComponentsSnippetOptions = {},
): string {
  const pathComments = options.pathComments !== false;
  const allImports = entries.flatMap((entry) => entry.usage.imports);

  const ownerOfName = new Map<string, string>();
  const hasConflict = allImports.some((entry) => {
    const owner = ownerOfName.get(entry.importedName);
    if (owner !== undefined && owner !== entry.modulePath) {
      return true;
    }
    ownerOfName.set(entry.importedName, entry.modulePath);
    return false;
  });

  const section = (entry: ConnectedComponentEntry, body: string): string =>
    pathComments ? [sourceComment(entry.layerPath), body].join('\n') : body;

  if (hasConflict) {
    return entries
      .map((entry) => section(entry, formatUsageSnippet(entry.usage)))
      .join('\n\n');
  }

  const usages = entries
    .map((entry) => section(entry, entry.usage.jsx))
    .join('\n\n');
  const importBlock = renderImportLines(allImports);
  return importBlock ? [importBlock, '', usages].join('\n') : usages;
}

/**
 * `//./ <layers inside the selection> / <name>` — relative to the selected
 * root, so the root's own name (the first path segment) is dropped.
 */
function sourceComment(layerPath: string[]): string {
  const inside = layerPath.length > 1 ? layerPath.slice(1) : layerPath;
  return `//./ ${inside.join(' / ')}`;
}
