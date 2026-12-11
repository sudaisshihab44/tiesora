/**
 * Toolbar-safe viewport math for the Interactive Family Tree.
 *
 * TreeControls is absolutely positioned over the canvas. These helpers keep
 * cards below the measured toolbar and center a focused card in the usable area
 * when the complete branch is too large for the minimum zoom.
 */

export const TREE_TOOLBAR_GAP = 24;
export const TREE_TOOLBAR_SAFE_GAP = 16;
export const TREE_SAFE_AREA_TOP_MARGIN = 8;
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
  /** Extra inset inside the measured toolbar boundary. */
  topGap?: number;
  bottomGap?: number;
  bounds: TreeViewportBounds;
  focusNode?: TreeViewportNode;
  nodeCount: number;
  allowSmall?: boolean;
  /** Explicit floor for fit zoom; overrides the allowSmall default. */
  minZoom?: number;
}

export interface TreeViewportFitResult {
  panX: number;
  panY: number;
  zoom: number;
  usableTop: number;
  usableHeight: number;
  mode: 'single' | 'fit' | 'focus' | 'focus-top';
}

export interface TreeFocusCenteredFitInput extends TreeViewportFitInput {
  focusNode: TreeViewportNode;
}

export interface TreeCenterInput {
  width: number;
  height: number;
  toolbarBottom: number;
  topGap?: number;
  bottomGap?: number;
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

export function usableTreeTop(
  toolbarBottom: number,
  topGap: number = TREE_TOOLBAR_GAP,
): number {
  return Math.max(0, toolbarBottom) + topGap;
}

export function usableTreeHeight(
  height: number,
  toolbarBottom: number,
  topGap: number = TREE_TOOLBAR_GAP,
  bottomGap: number = TREE_BOTTOM_PADDING,
): number {
  return Math.max(
    0,
    height - usableTreeTop(toolbarBottom, topGap) - bottomGap,
  );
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
    topGap = TREE_TOOLBAR_GAP,
    bottomGap = TREE_BOTTOM_PADDING,
  } = input;

  const usableTop = usableTreeTop(toolbarBottom, topGap);
  const usableHeight = usableTreeHeight(
    height,
    toolbarBottom,
    topGap,
    bottomGap,
  );
  const usableWidth = Math.max(0, width - TREE_SIDE_PADDING * 2);
  const scaleX = usableWidth / (bounds.width || 800);
  const scaleY = usableHeight / (bounds.height || 600);
  const fitZoom = Math.min(scaleX, scaleY);
  const minZoom = input.minZoom ?? (allowSmall ? 0.35 : 0.55);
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

/**
 * Fits the whole visible branch while keeping the selected card at the exact
 * center of the usable canvas. Unlike a plain fit, this guarantees the focused
 * node stays centered even when its branch is asymmetric.
 */
export function computeFocusCenteredFit(
  input: TreeFocusCenteredFitInput,
): TreeViewportFitResult {
  const {
    width,
    height,
    toolbarBottom,
    bounds,
    focusNode,
    nodeCount,
    allowSmall = false,
    topGap = TREE_TOOLBAR_GAP,
    bottomGap = TREE_BOTTOM_PADDING,
  } = input;
  const usableTop = usableTreeTop(toolbarBottom, topGap);
  const usableHeight = usableTreeHeight(
    height,
    toolbarBottom,
    topGap,
    bottomGap,
  );
  const usableWidth = Math.max(0, width - TREE_SIDE_PADDING * 2);
  const focusCenterX = focusNode.x + TREE_CARD_CENTER_X;
  const focusCenterY = focusNode.y + TREE_CARD_CENTER_Y;
  const halfWidth = Math.max(
    1,
    focusCenterX - bounds.minX,
    bounds.maxX - focusCenterX,
  );
  const halfHeight = Math.max(
    1,
    focusCenterY - bounds.minY,
    bounds.maxY - focusCenterY,
  );
  const fitZoom = Math.min(
    usableWidth / (halfWidth * 2),
    usableHeight / (halfHeight * 2),
  );
  // Large branches may need a wider view to keep immediate children and
  // siblings visible. The hard safe-area clamp still prevents cards from moving
  // behind the toolbar.
  const minZoom = allowSmall ? 0.3 : 0.35;
  const zoom = Math.min(Math.max(fitZoom, minZoom), 1.1);

  return {
    panX: width / 2 - focusCenterX * zoom,
    panY: usableTop + usableHeight / 2 - focusCenterY * zoom,
    zoom,
    usableTop,
    usableHeight,
    mode:
      nodeCount <= 1
        ? 'single'
        : fitZoom >= minZoom
          ? 'fit'
          : 'focus',
  };
}

export function computeTreeCenterPan(input: TreeCenterInput): TreeCenterResult {
  const {
    width,
    height,
    toolbarBottom,
    topGap = TREE_TOOLBAR_GAP,
    bottomGap = TREE_BOTTOM_PADDING,
    node,
    zoom,
  } = input;
  const usableTop = usableTreeTop(toolbarBottom, topGap);
  const usableHeight = usableTreeHeight(
    height,
    toolbarBottom,
    topGap,
    bottomGap,
  );
  const focusY = usableTop + usableHeight / 2;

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
