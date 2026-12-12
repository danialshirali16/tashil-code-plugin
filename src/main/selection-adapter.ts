import { emit } from '@create-figma-plugin/utilities';
import {
  buildTokenDocDocument,
} from '../documentation/token-doc-model';
import { diffComponentDocument, diffTokenDocument } from '../documentation/doc-diff';
import {
  buildComponentDocDocument,
} from '../documentation/component-doc-model';
import {
  readDocFrameMetadata,
} from '../documentation/figma-canvas-updater';
import type { DocStyleKind } from '../documentation/types';
import type {
  CanvasTargetStateHandler,
  ConnectionMetadata,
  DocFrameSelectedHandler,
  FigmaComponentSnapshot,
  SourceComponentSnapshot,
  UiTargetState,
} from '../types';
import {
  type ConnectionReadResult,
  type ResolvedSelection,
} from './types';
import {
  createFigmaComponentSnapshot,
  createTargetState,
  readConnectionMetadata,
  resolveSelection,
} from './connection-adapter';
import { loadRawCollectionData } from './token-adapter';
import { loadRawStyleCollection } from './doc-adapter';

export let latestSelectionRefreshRequestId = 0;

/**
 * Node ids of the in-flight programmatic reveal selection (FOCUS_NODE).
 * Consumed on the next selectionchange event regardless of outcome, so a
 * no-op assignment can never leak the suppression onto a later genuine
 * user selection: the id match decides, not the mere presence of the arm.
 */
let programmaticSelectionIds: readonly string[] | null = null;

/** Arm the reveal: the selectionchange this assignment fires must not rescan. */
export function armProgrammaticSelection(node: SceneNode): void {
  programmaticSelectionIds = [node.id];
}

/**
 * Consume-on-any-event: true only when the event's selection is exactly the
 * armed programmatic selection. Runs synchronously in the selectionchange
 * listener body, before sendSelectionState's async work begins.
 */
export function consumeProgrammaticSelectionMatch(): boolean {
  const armed = programmaticSelectionIds;
  programmaticSelectionIds = null;
  if (!armed) {
    return false;
  }
  const selection = figma.currentPage.selection;
  return selection.length === armed.length
    && selection.every((node, index) => node.id === armed[index]);
}

export async function sendSelectionState(
  source: 'initial' | 'refresh' | 'selectionchange',
  options?: { suppressDesignHealthRescan?: boolean },
): Promise<void> {
  const requestId = ++latestSelectionRefreshRequestId;
  const suppressDesignHealthRescan = options?.suppressDesignHealthRescan === true;
  const selectedNodes = [...figma.currentPage.selection];

  try {
    const selectedNode = selectedNodes.length === 1 ? selectedNodes[0] : null;
    const selection = selectedNode ? await resolveSelection(selectedNode) : null;

    if (!isCurrentSelectionRefresh(requestId, selectedNodes)) {
      return;
    }

    const connection = selection
      ? readConnectionMetadata(selection.mainComponent)
      : null;
    const state = await createCanvasTargetState(selectedNodes, selection, connection);

    if (!isCurrentSelectionRefresh(requestId, selectedNodes)) {
      return;
    }

    emitCanvasTargetState(source, state, suppressDesignHealthRescan);

    if (selectedNodes.length === 1) {
      const docMetadata = readDocFrameMetadata(selectedNodes[0]);
      if (docMetadata) {
        let drift;
        if (docMetadata.docType === 'tokens') {
          const rawCol = await loadRawCollectionData(docMetadata.targetId);
          if (rawCol) {
            const currentDoc = buildTokenDocDocument(
              rawCol,
              docMetadata.tokenGroupingDepth ?? 'all',
            );
            drift = diffTokenDocument(docMetadata, currentDoc);
          }
        } else if (docMetadata.docType === 'styles') {
          const rawStyles = await loadRawStyleCollection(docMetadata.targetId as DocStyleKind);
          const currentDoc = buildTokenDocDocument(
            rawStyles,
            docMetadata.tokenGroupingDepth ?? 'all',
          );
          drift = diffTokenDocument(docMetadata, currentDoc);
        } else if (docMetadata.docType === 'component') {
          const allNodes = figma.currentPage.findAllWithCriteria({ types: ['COMPONENT', 'COMPONENT_SET'] });
          const matched = allNodes.find(
            (n) => n.name === docMetadata.targetId || n.name === docMetadata.targetName || n.id === docMetadata.targetId,
          );
          let connectionMeta: ConnectionMetadata = {
            componentName: docMetadata.targetName,
            importPath: `@tashilcar/swiss-army-knife`,
            schemaVersion: 5,
          };
          let figmaSnapshot: FigmaComponentSnapshot | undefined;
          let sourceSnapshot: SourceComponentSnapshot | undefined;
          if (matched) {
            figmaSnapshot = createFigmaComponentSnapshot(matched);
            const connection = readConnectionMetadata(matched);
            if (connection.ok) {
              connectionMeta = connection.metadata;
              sourceSnapshot = connection.metadata.mappingDocument?.sourceSnapshot;
            }
          }
          const currentDoc = buildComponentDocDocument(connectionMeta, sourceSnapshot, figmaSnapshot);
          drift = diffComponentDocument(docMetadata, currentDoc);
        }
        emit<DocFrameSelectedHandler>('DOC_FRAME_SELECTED', {
          frameNodeId: selectedNodes[0].id,
          metadata: docMetadata,
          drift,
        });
      } else {
        emit<DocFrameSelectedHandler>('DOC_FRAME_SELECTED', {});
      }
    } else {
      emit<DocFrameSelectedHandler>('DOC_FRAME_SELECTED', {});
    }
  } catch (error) {
    if (!isCurrentSelectionRefresh(requestId, selectedNodes)) {
      return;
    }

    const message = createSelectionRefreshFailureMessage(error);
    emitCanvasTargetState(source, {
      status: 'empty',
      message,
    }, suppressDesignHealthRescan);
    emit<DocFrameSelectedHandler>('DOC_FRAME_SELECTED', {});
  }
}

export function emitCanvasTargetState(
  source: 'initial' | 'refresh' | 'selectionchange',
  state: UiTargetState,
  suppressDesignHealthRescan = false,
): void {
  emit<CanvasTargetStateHandler>('CANVAS_TARGET_STATE', {
    source,
    state,
    ...(suppressDesignHealthRescan ? { suppressDesignHealthRescan: true } : {}),
  });
}

export function isCurrentSelectionRefresh(
  requestId: number,
  selectedNodes: ReadonlyArray<SceneNode>,
): boolean {
  return requestId === latestSelectionRefreshRequestId
    && matchesCurrentSelection(selectedNodes);
}

export function createSelectionRefreshFailureMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message.trim() : '';
  const summary = detail === ''
    ? 'Could not refresh the current selection.'
    : `Could not refresh the current selection: ${detail}`;

  return [
    summary,
    'Try changing the selection or reopening the plugin.',
  ].join('\n');
}

export function matchesCurrentSelection(selectedNodes: ReadonlyArray<SceneNode>): boolean {
  const currentSelection = figma.currentPage.selection;

  return currentSelection.length === selectedNodes.length
    && currentSelection.every((node, index) => node.id === selectedNodes[index].id);
}

export async function createCanvasTargetState(
  selectedNodes: ReadonlyArray<SceneNode>,
  selection: ResolvedSelection | null,
  connection: ConnectionReadResult | null,
): Promise<UiTargetState> {
  if (selectedNodes.length === 0) {
    return {
      status: 'empty',
      message: 'Select a component instance, main component, or component set to connect it.',
    };
  }

  if (selectedNodes.length > 1) {
    return {
      status: 'empty',
      message: [
        `${selectedNodes.length} layers selected.`,
        'Select a single component instance, main component, or component set.',
      ].join('\n'),
    };
  }

  if (!selection) {
    const node = selectedNodes[0];
    return {
      status: 'empty',
      message: [
        `"${node.name}" (${node.type}) is not connectable.`,
        'Select a component instance, main component, or component set.',
      ].join('\n'),
    };
  }

  return createTargetState(
    selection,
    connection ?? readConnectionMetadata(selection.mainComponent),
  );
}
