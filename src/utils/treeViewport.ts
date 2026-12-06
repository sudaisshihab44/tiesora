/**
 * Toolbar-safe viewport math for the Interactive Family Tree.
 *
 * TreeControls is absolutely positioned over the canvas. These helpers keep
 * cards below the measured toolbar and center a focused card in the usable area
 * when the complete branch is too large for the minimum zoom.
 */

export const TREE_TOOLBAR_GAP = 24;
export const TREE_SIDE_PADDING = 32;
export const TREE_BOTTOM_PADDING = 24;
export const TREE_CARD_CENTER_X = 120;
export const TREE_CARD_CENTER_Y = 55;

export interface TreeViewportBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface TreeViewportNode {
  x: number;
  y: number;
}

export interface TreeViewportFitInput {
  width: number;
  height: number;
  toolbarBottom: number;
  bounds: TreeViewportBounds;
  focusNode?: TreeViewportNode;
  nodeCount: number;
  allowSmall?: boolean;
}

export interface TreeViewportFitResult {
  panX: number;
  panY: number;
  zoom: number;
  usableTop: number;
  usableHeight: number;
  mode: 'single' | 'fit' | 'focus-top';
}

export interface TreeCenterInput {
  width: number;
  height: number;
  toolbarBottom: number;
  node: TreeViewportNode;
  zoom: number;
  mobile: boolean;
}

export interface TreeCenterResult {
  panX: number;
  panY: number;
  usableTop: number;
  usableHeight: number;
}

export function usableTreeTop(toolbarBottom: number): number {
  return Math.max(0, toolbarBottom) + TREE_TOOLBAR_GAP;
}

export function usableTreeHeight(
  height: number,
  toolbarBottom: number,
): number {
  return Math.max(0, height - usableTreeTop(toolbarBottom) - TREE_BOTTOM_PADDING);
}

export function computeTreeViewportFit(
  input: TreeViewportFitInput,
): TreeViewportFitResult {
  const {
    width,
    height,
    toolbarBottom,
    bounds,
    focusNode,
    nodeCount,
    allowSmall = false,
  } = input;

  const usableTop = usableTreeTop(toolbarBottom);
  const usableHeight = usableTreeHeight(height, toolbarBottom);
  const usableWidth = Math.max(0, width - TREE_SIDE_PADDING * 2);
  const scaleX = usableWidth / (bounds.width || 800);
  const scaleY = usableHeight / (bounds.height || 600);
  const fitZoom = Math.min(scaleX, scaleY);
  const minZoom = allowSmall ? 0.35 : 0.55;
  const zoom = Math.min(Math.max(fitZoom, minZoom), 1.1);
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  if (nodeCount <= 1) {
    return {
      panX: width / 2 - centerX * zoom,
      panY: usableTop + usableHeight / 2 - centerY * zoom,
      zoom,
      usableTop,
      usableHeight,
      mode: 'single',
    };
  }

  if (fitZoom >= minZoom) {
    return {
      panX: width / 2 - centerX * zoom,
      panY: usableTop + usableHeight / 2 - centerY * zoom,
      zoom,
      usableTop,
      usableHeight,
      mode: 'fit',
    };
  }

  const anchor = focusNode ?? { x: bounds.minX, y: bounds.minY };
  return {
    panX: width / 2 - (anchor.x + TREE_CARD_CENTER_X) * zoom,
    panY: usableTop - anchor.y * zoom,
    zoom,
    usableTop,
    usableHeight,
    mode: 'focus-top',
  };
}

export function computeTreeCenterPan(input: TreeCenterInput): TreeCenterResult {
  const { width, height, toolbarBottom, node, zoom, mobile } = input;
  const usableTop = usableTreeTop(toolbarBottom);
  const usableHeight = usableTreeHeight(height, toolbarBottom);
  const focusY = mobile
    ? usableTop + usableHeight * 0.38
    : usableTop + usableHeight / 2;

  return {
    panX: width / 2 - (node.x + TREE_CARD_CENTER_X) * zoom,
    panY: focusY - (node.y + TREE_CARD_CENTER_Y) * zoom,
    usableTop,
    usableHeight,
  };
}

/** Screen-space top of the focused card for assertions and debugging. */
export function focusedCardTop(
  node: TreeViewportNode,
  panY: number,
  zoom: number,
): number {
  return node.y * zoom + panY;
}
