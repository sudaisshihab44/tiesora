import {
  computeFocusCenteredFit,
  computeTreeCenterPan,
  computeTreeViewportFit,
  focusedCardTop,
  TREE_CARD_CENTER_X,
  TREE_CARD_CENTER_Y,
  TREE_TOOLBAR_GAP,
  type TreeViewportBounds,
  type TreeViewportNode,
} from './treeViewport';

interface TreeViewportTestResult {
  title: string;
  expected: string;
  actual: string;
  passed: boolean;
  notes?: string;
}

const BIG_BOUNDS: TreeViewportBounds = {
  minX: 0,
  maxX: 4000,
  minY: 0,
  maxY: 1200,
  width: 4000,
  height: 1200,
};

const FOCUS_NODE: TreeViewportNode = { x: 1400, y: 120 };

const SINGLE_BOUNDS: TreeViewportBounds = {
  minX: 0,
  maxX: 240,
  minY: 0,
  maxY: 110,
  width: 240,
  height: 110,
};

export function runTreeViewportTestSuite(): {
  total: number;
  passed: number;
  failed: number;
  results: TreeViewportTestResult[];
} {
  const results: TreeViewportTestResult[] = [];
  const check = (
    title: string,
    expected: string,
    actual: string,
    passed: boolean,
    notes?: string,
  ) => {
    results.push({ title, expected, actual, passed, notes });
  };

  for (const viewport of [
    { name: '1920×910', width: 1920, height: 910, toolbarBottom: 184 },
    { name: '1366×768', width: 1366, height: 768, toolbarBottom: 184 },
  ]) {
    const fit = computeTreeViewportFit({
      width: viewport.width,
      height: viewport.height,
      toolbarBottom: viewport.toolbarBottom,
      bounds: BIG_BOUNDS,
      focusNode: FOCUS_NODE,
      nodeCount: 27,
    });
    const cardTop = focusedCardTop(FOCUS_NODE, fit.panY, fit.zoom);
    check(
      `Oversized branch anchors focused card below toolbar at ${viewport.name}`,
      `focus-top / cardTop ${viewport.toolbarBottom + TREE_TOOLBAR_GAP}`,
      `${fit.mode} / ${Math.round(cardTop)}`,
      fit.mode === 'focus-top' &&
        Math.abs(cardTop - (viewport.toolbarBottom + TREE_TOOLBAR_GAP)) < 0.5,
    );
  }

  {
    const fit = computeTreeViewportFit({
      width: 390,
      height: 844,
      toolbarBottom: 313,
      bounds: BIG_BOUNDS,
      focusNode: FOCUS_NODE,
      nodeCount: 27,
    });
    const cardTop = focusedCardTop(FOCUS_NODE, fit.panY, fit.zoom);
    check(
      'Mobile two-row toolbar is respected',
      'focus-top / 55% / cardTop 337',
      `${fit.mode} / ${Math.round(fit.zoom * 100)}% / ${Math.round(cardTop)}`,
      fit.mode === 'focus-top' &&
        Math.abs(fit.zoom - 0.55) < 0.001 &&
        Math.abs(cardTop - 337) < 0.5,
    );
  }

  {
    const fit = computeTreeViewportFit({
      width: 1920,
      height: 910,
      toolbarBottom: 184,
      bounds: SINGLE_BOUNDS,
      focusNode: { x: 0, y: 0 },
      nodeCount: 1,
    });
    const cardTop = focusedCardTop({ x: 0, y: 0 }, fit.panY, fit.zoom);
    const cardCenterY = cardTop + 55 * fit.zoom;
    const usableCenterY = fit.usableTop + fit.usableHeight / 2;
    check(
      'Single card is centered in the usable area',
      `single / center ${Math.round(usableCenterY)}`,
      `${fit.mode} / ${Math.round(cardCenterY)}`,
      fit.mode === 'single' &&
        Math.abs(cardCenterY - usableCenterY) < 0.5 &&
        fit.usableTop === 208,
    );
  }

  {
    const fit = computeTreeViewportFit({
      width: 1920,
      height: 910,
      toolbarBottom: 184,
      bounds: { ...BIG_BOUNDS, width: 4000, height: 1200 },
      focusNode: FOCUS_NODE,
      nodeCount: 27,
      allowSmall: true,
    });
    check(
      'Explicit Fit can shrink the whole branch into the usable area',
      'fit / zoom at least 0.35',
      `${fit.mode} / ${Math.round(fit.zoom * 100)}%`,
      fit.mode === 'fit' && fit.zoom >= 0.35 && fit.zoom < 0.55,
    );
  }

  {
    const desktop = computeTreeCenterPan({
      width: 1920,
      height: 910,
      toolbarBottom: 184,
      node: FOCUS_NODE,
      zoom: 1,
      mobile: false,
    });
    const mobile = computeTreeCenterPan({
      width: 390,
      height: 844,
      toolbarBottom: 313,
      node: FOCUS_NODE,
      zoom: 1,
      mobile: true,
    });
    const desktopTop = focusedCardTop(FOCUS_NODE, desktop.panY, 1);
    const mobileTop = focusedCardTop(FOCUS_NODE, mobile.panY, 1);
    check(
      'Center/Reset zoom keeps the focused card below the toolbar',
      'desktop >= 208 / mobile >= 337',
      `${Math.round(desktopTop)} / ${Math.round(mobileTop)}`,
      desktopTop >= 208 && mobileTop >= 337,
    );
  }

  {
    const first = computeTreeViewportFit({
      width: 1366,
      height: 768,
      toolbarBottom: 184,
      bounds: BIG_BOUNDS,
      focusNode: FOCUS_NODE,
      nodeCount: 27,
    });
    const second = computeTreeViewportFit({
      width: 390,
      height: 844,
      toolbarBottom: 313,
      bounds: BIG_BOUNDS,
      focusNode: FOCUS_NODE,
      nodeCount: 27,
    });
    const firstTop = focusedCardTop(FOCUS_NODE, first.panY, first.zoom);
    const secondTop = focusedCardTop(FOCUS_NODE, second.panY, second.zoom);
    check(
      'Toolbar height change re-anchors the focused card',
      'first 208 / second 337',
      `${Math.round(firstTop)} / ${Math.round(secondTop)}`,
      Math.abs(firstTop - 208) < 0.5 && Math.abs(secondTop - 337) < 0.5,
    );
  }

  {
    const fit = computeTreeViewportFit({
      width: 1366,
      height: 768,
      toolbarBottom: 0,
      topGap: 8,
      bottomGap: 8,
      bounds: SINGLE_BOUNDS,
      focusNode: { x: 0, y: 0 },
      nodeCount: 1,
    });
    const cardCenterY = focusedCardTop({ x: 0, y: 0 }, fit.panY, fit.zoom) + 55 * fit.zoom;
    const safeCenterY = 8 + (768 - 16) / 2;
    check(
      'Safe-area centering uses symmetric top and bottom insets',
      `usableTop 8 / center ${safeCenterY}`,
      `usableTop ${fit.usableTop} / center ${Math.round(cardCenterY)}`,
      fit.usableTop === 8 && Math.abs(cardCenterY - safeCenterY) < 0.5,
    );
  }

  for (const viewport of [
    { name: '1920×910', width: 1920, height: 910, toolbarBottom: 184 },
    { name: '1366×768', width: 1366, height: 768, toolbarBottom: 184 },
  ]) {
    const fit = computeFocusCenteredFit({
      width: viewport.width,
      height: viewport.height,
      toolbarBottom: viewport.toolbarBottom,
      bounds: BIG_BOUNDS,
      focusNode: FOCUS_NODE,
      nodeCount: 27,
    });
    const cardCenterX =
      FOCUS_NODE.x * fit.zoom + TREE_CARD_CENTER_X * fit.zoom + fit.panX;
    const cardCenterY =
      FOCUS_NODE.y * fit.zoom + TREE_CARD_CENTER_Y * fit.zoom + fit.panY;
    const usableCenterY = fit.usableTop + fit.usableHeight / 2;
    check(
      `Selected card is centered after focus at ${viewport.name}`,
      `center ${Math.round(viewport.width / 2)} / ${Math.round(usableCenterY)}`,
      `${Math.round(cardCenterX)} / ${Math.round(cardCenterY)} / ${fit.mode}`,
      Math.abs(cardCenterX - viewport.width / 2) < 0.5 &&
        Math.abs(cardCenterY - usableCenterY) < 0.5,
    );
  }

  {
    const fit = computeFocusCenteredFit({
      width: 390,
      height: 844,
      toolbarBottom: 313,
      bounds: BIG_BOUNDS,
      focusNode: FOCUS_NODE,
      nodeCount: 27,
    });
    const cardCenterY =
      FOCUS_NODE.y * fit.zoom + TREE_CARD_CENTER_Y * fit.zoom + fit.panY;
    const usableCenterY = fit.usableTop + fit.usableHeight / 2;
    check(
      'Mobile selected card is centered in the usable area',
      `center ${Math.round(usableCenterY)}`,
      `${Math.round(cardCenterY)} / ${fit.mode}`,
      Math.abs(cardCenterY - usableCenterY) < 0.5,
    );
  }

  return {
    total: results.length,
    passed: results.filter((result) => result.passed).length,
    failed: results.filter((result) => !result.passed).length,
    results,
  };
}
