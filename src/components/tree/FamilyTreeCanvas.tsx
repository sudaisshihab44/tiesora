import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react';
import { FamilyPerson, Relationship } from '../../types';
import { computeTreeLayout } from '../../utils/treeLayout';
import {
  computeFocusCenteredFit,
  computeTreeCenterPan,
  computeTreeViewportFit,
  TREE_SAFE_AREA_TOP_MARGIN,
  TREE_TOOLBAR_SAFE_GAP,
} from '../../utils/treeViewport';
import {
  buildGenerationOptions,
  computeEffectiveGenerations,
} from '../../utils/generations';
import {
  computeFocusTree,
  findConfiguredHomePerson,
  findNearestPersonInRange,
  isGenerationInRange,
  isHomeOnlyTreeView,
  normalizeGenerationRange,
  nextDepthAfter,
  previousDepthBefore,
  rangeForGeneration,
  rangeForGenerations,
  FOCUS_ANCESTOR_GENERATIONS,
  FOCUS_DESCENDANT_GENERATIONS,
  MAX_GENERATION_RANGE_SPAN,
} from '../../utils/focusTree';
import { PersonCard } from './PersonCard';
import { TreeControls } from './TreeControls';
import { FocusBar } from './FocusBar';
import { ImportFamilyTreeModal } from './ImportFamilyTreeModal';

interface FamilyTreeCanvasProps {
  people: FamilyPerson[];
  relationships: Relationship[];
  selectedPerson?: FamilyPerson;
  onSelectPerson: (person: FamilyPerson) => void;
  onFocusPerson?: (person: FamilyPerson) => void;
  onAddRelative?: (targetPerson?: FamilyPerson) => void;
  onExploreRelationship: (person: FamilyPerson) => void;
  onEditPerson?: (person: FamilyPerson) => void;
  familyId: string;
  familyName: string;
  userIsAdmin?: boolean;
  pathHighlightIds?: string[];
  onClearPathHighlight?: () => void;
  onRefresh: () => void;
}

export const FamilyTreeCanvas: React.FC<FamilyTreeCanvasProps> = ({
  people,
  relationships,
  selectedPerson,
  onSelectPerson,
  onFocusPerson,
  onAddRelative,
  onExploreRelationship,
  onEditPerson,
  familyId,
  familyName,
  userIsAdmin = false,
  pathHighlightIds = [],
  onClearPathHighlight,
  onRefresh,
}) => {
  const canvasRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarMetrics, setToolbarMetrics] = useState({
    bottom: 0,
    height: 0,
  });
  const toolbarMetricsRef = useRef(toolbarMetrics);
  const clampPanYRef = useRef<(panY: number, zoom: number) => number>(
    (panY) => panY,
  );

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 120, y: 80 });
  const [zoom, setZoom] = useState<number>(0.85);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [focusAncestorDepth, setFocusAncestorDepth] = useState(1);
  const [focusDescendantDepth, setFocusDescendantDepth] = useState(1);
  const [showImportModal, setShowImportModal] = useState(false);
  const [homeOnly, setHomeOnly] = useState(true);
  const [incrementalHome, setIncrementalHome] = useState(false);
  const [generationFrom, setGenerationFrom] = useState(1);
  const [generationTo, setGenerationTo] = useState(5);
  const [rangeNote, setRangeNote] = useState<string | null>(null);

  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  const panFrameRef = useRef<number | null>(null);
  const pendingPanRef = useRef(pan);
  const rangeChangeFocusRef = useRef(false);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const updateView = useCallback(
    (nextPan: { x: number; y: number }, nextZoom: number) => {
      const clampedPan = {
        x: nextPan.x,
        y: clampPanYRef.current(nextPan.y, nextZoom),
      };
      panRef.current = clampedPan;
      pendingPanRef.current = clampedPan;
      zoomRef.current = nextZoom;
      setPan(clampedPan);
      setZoom(nextZoom);
    },
    [],
  );

  const schedulePan = useCallback((nextPan: { x: number; y: number }) => {
    const clampedPan = {
      x: nextPan.x,
      y: clampPanYRef.current(nextPan.y, zoomRef.current),
    };
    pendingPanRef.current = clampedPan;
    if (panFrameRef.current !== null) return;
    panFrameRef.current = requestAnimationFrame(() => {
      panFrameRef.current = null;
      panRef.current = pendingPanRef.current;
      setPan(pendingPanRef.current);
    });
  }, []);

  const measureToolbar = useCallback(() => {
    const toolbar = toolbarRef.current;
    const canvas = canvasRef.current;
    if (!toolbar || !canvas) return;
    const toolbarRect = toolbar.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const next = {
      bottom: Math.round(
        Math.max(0, toolbarRect.bottom - canvasRect.top) * 10,
      ) / 10,
      height: Math.round(toolbar.offsetHeight * 10) / 10,
    };
    const previous = toolbarMetricsRef.current;
    if (
      Math.abs(previous.bottom - next.bottom) <= 0.5 &&
      Math.abs(previous.height - next.height) <= 0.5
    ) {
      return;
    }
    toolbarMetricsRef.current = next;
    setToolbarMetrics(next);
  }, []);

  const zoomAtPoint = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pointX = clientX - rect.left;
      const pointY = clientY - rect.top;
      const previousZoom = zoomRef.current;
      const minZoom = 0.35;
      const nextZoom = Math.min(Math.max(previousZoom * factor, minZoom), 2);
      if (nextZoom === previousZoom) return;
      const previousPan = panRef.current;
      updateView(
        {
          x: pointX - ((pointX - previousPan.x) / previousZoom) * nextZoom,
          y: pointY - ((pointY - previousPan.y) / previousZoom) * nextZoom,
        },
        nextZoom,
      );
    },
    [updateView],
  );

  const generationLevels = useMemo(
    () => computeEffectiveGenerations(people, relationships),
    [people, relationships],
  );

  const layoutPeople = useMemo(
    () =>
      people.map((person) => ({
        ...person,
        generation_level:
          generationLevels.get(person.id) ?? person.generation_level ?? 1,
      })),
    [people, generationLevels],
  );

  // Search and the five-generation window cover the complete family. Only the
  // visible subgraph is laid out, so members beyond the window stay queryable
  // without rendering every generation at once.
  const treePeople = layoutPeople;

  const selectedLayoutPerson = selectedPerson
    ? layoutPeople.find((person) => person.id === selectedPerson.id)
    : undefined;

  const selectedTreePerson = selectedLayoutPerson;

  const configuredHomePerson = useMemo(
    () => findConfiguredHomePerson(layoutPeople),
    [layoutPeople],
  );

  const homePerson = configuredHomePerson;

  const focusPerson = selectedTreePerson ?? homePerson ?? treePeople[0];
  const focusLevel = focusPerson
    ? generationLevels.get(focusPerson.id) ?? focusPerson.generation_level ?? 1
    : 1;

  const isHomeOnlyView =
    isHomeOnlyTreeView({
      homeOnly,
      focusPersonId: focusPerson?.id,
      homePersonId: homePerson?.id,
      pathNodeCount: pathHighlightIds.length,
    });

  useEffect(() => {
    if (pathHighlightIds.length > 0) {
      setIncrementalHome(false);
    }
  }, [pathHighlightIds.length]);

  useLayoutEffect(() => {
    measureToolbar();
  }, [measureToolbar, focusPerson?.id, isHomeOnlyView]);

  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureToolbar());
    observer.observe(toolbar);
    window.addEventListener('resize', measureToolbar);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureToolbar);
    };
  }, [measureToolbar]);

  useEffect(
    () => () => {
      if (panFrameRef.current !== null) {
        cancelAnimationFrame(panFrameRef.current);
      }
    },
    [],
  );

  // React's onWheel is passive in some browsers, so attach a native
  // non-passive listener. This keeps the page still while the cursor-anchored
  // tree zoom runs smoothly.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.0015);
      zoomAtPoint(event.clientX, event.clientY, factor);
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [zoomAtPoint, focusPerson?.id]);

  const allGenerationLevels = useMemo(
    () => [...generationLevels.values()],
    [generationLevels],
  );

  const generationMax = useMemo(
    () => Math.max(1, ...allGenerationLevels),
    [allGenerationLevels],
  );

  const availableGenerationLevels = useMemo(
    () =>
      [...new Set(allGenerationLevels.filter((level) => Number.isFinite(level)))]
        .sort((a, b) => a - b),
    [allGenerationLevels],
  );

  const generationRange = useMemo(
    () => ({ from: generationFrom, to: generationTo }),
    [generationFrom, generationTo],
  );

  const generationWindow = useMemo(
    () => ({
      start: generationFrom,
      end: generationTo,
      maxGeneration: generationMax,
      ancestorLimit: Math.max(0, focusLevel - generationFrom),
      descendantLimit: Math.max(0, generationTo - focusLevel),
    }),
    [generationFrom, generationTo, generationMax, focusLevel],
  );

  const focusPersonOnly = useCallback(
    (person: FamilyPerson) => {
      onClearPathHighlight?.();
      setHomeOnly(false);
      setIncrementalHome(false);
      if (onFocusPerson) {
        onFocusPerson(person);
      } else {
        onSelectPerson(person);
      }
    },
    [onClearPathHighlight, onFocusPerson, onSelectPerson],
  );

  useEffect(() => {
    if (generationMax < 1) return;
    if (generationFrom > generationMax || generationTo > generationMax) {
      const normalized = normalizeGenerationRange(
        generationFrom,
        generationTo,
        generationMax,
        'from',
      );
      setGenerationFrom(normalized.from);
      setGenerationTo(normalized.to);
      setRangeNote(normalized.note ?? null);
    }
  }, [generationMax, generationFrom, generationTo]);

  useEffect(() => {
    if (!rangeChangeFocusRef.current) return;
    rangeChangeFocusRef.current = false;
    if (!focusPerson) return;
    const level =
      generationLevels.get(focusPerson.id) ?? focusPerson.generation_level ?? 1;
    if (isGenerationInRange(level, generationRange)) return;

    const nearest = findNearestPersonInRange(
      layoutPeople,
      generationLevels,
      focusPerson,
      generationRange,
    );
    if (nearest && nearest.id !== focusPerson.id) {
      keepRangeForNextFocusRef.current = true;
      focusPersonOnly(nearest);
    }
  }, [
    generationRange,
    focusPerson?.id,
    focusPersonOnly,
    generationLevels,
    layoutPeople,
  ]);

  const pathRangeKeyRef = useRef('');

  useEffect(() => {
    if (pathHighlightIds.length === 0) {
      pathRangeKeyRef.current = '';
      return;
    }
    const key = pathHighlightIds.join('|');
    if (key === pathRangeKeyRef.current) return;
    const pathLevels = pathHighlightIds
      .map(
        (id) =>
          generationLevels.get(id) ??
          layoutPeople.find((person) => person.id === id)?.generation_level,
      )
      .filter((level): level is number => Number.isFinite(level));
    if (pathLevels.length === 0) return;
    pathRangeKeyRef.current = key;

    const range = rangeForGenerations(
      pathLevels,
      generationMax,
      pathLevels[0],
    );
    setGenerationFrom(range.from);
    setGenerationTo(range.to);
    const span = Math.max(...pathLevels) - Math.min(...pathLevels) + 1;
    setRangeNote(
      span > MAX_GENERATION_RANGE_SPAN
        ? 'Path spans more than 5 generations; showing the closest 5-generation window.'
        : null,
    );
  }, [pathHighlightIds, generationLevels, layoutPeople, generationMax]);

  const effectiveAncestorDepth = isHomeOnlyView
    ? 0
    : Math.min(focusAncestorDepth, generationWindow.ancestorLimit);
  const effectiveDescendantDepth = isHomeOnlyView
    ? 0
    : Math.min(focusDescendantDepth, generationWindow.descendantLimit);
  const isInGenerationWindow = useCallback(
    (personId: string) => {
      const level = generationLevels.get(personId);
      return (
        level !== undefined &&
        level >= generationWindow.start &&
        level <= generationWindow.end
      );
    },
    [generationLevels, generationWindow.start, generationWindow.end],
  );

  const focusTree = useMemo(
    () =>
      computeFocusTree(
        treePeople,
        relationships,
        focusPerson?.id ?? '',
        effectiveAncestorDepth,
        effectiveDescendantDepth,
        !isHomeOnlyView,
        isInGenerationWindow,
      ),
    [
      treePeople,
      relationships,
      focusPerson?.id,
      effectiveAncestorDepth,
      effectiveDescendantDepth,
      isHomeOnlyView,
      isInGenerationWindow,
    ],
  );

  const generationOptions = useMemo(
    () => buildGenerationOptions(treePeople, generationLevels, focusLevel),
    [treePeople, generationLevels, focusLevel],
  );

  // +/− step through hop depths that actually contain people inside the
  // generation window. A plain +1 could land on an empty step (generations
  // that skip a level, or relatives cut off by the window) and the button
  // would appear to do nothing.
  const ancestorSteps = focusTree.ancestorDepthsInWindow;
  const descendantSteps = focusTree.descendantDepthsInWindow;
  const maxVisibleAncestorDepth = ancestorSteps[ancestorSteps.length - 1] ?? 0;
  const maxVisibleDescendantDepth =
    descendantSteps[descendantSteps.length - 1] ?? 0;
  const minAncestorDepth = ancestorSteps[0] ?? 0;
  const minDescendantDepth = descendantSteps[0] ?? 0;
  const visibleAncestorDepth = previousDepthBefore(
    ancestorSteps,
    effectiveAncestorDepth + 1,
  );
  const visibleDescendantDepth = previousDepthBefore(
    descendantSteps,
    effectiveDescendantDepth + 1,
  );
  const nextAncestorStep = nextDepthAfter(ancestorSteps, visibleAncestorDepth);
  const nextDescendantStep = nextDepthAfter(
    descendantSteps,
    visibleDescendantDepth,
  );
  const canExpandAncestors = nextAncestorStep !== undefined;
  const canCollapseAncestors = visibleAncestorDepth > minAncestorDepth;
  const canExpandDescendants = nextDescendantStep !== undefined;
  const canCollapseDescendants = visibleDescendantDepth > minDescendantDepth;

  const focusGenerationLabels = useMemo(
    () =>
      Object.fromEntries(
        generationOptions.map((option) => [
          option.level,
          `Generation ${option.level} · ${option.relativeLabel}`,
        ]),
      ) as Record<number, string>,
    [generationOptions],
  );

  const generationLabels = focusGenerationLabels;

  // Relationship Explorer path nodes are unioned into the focus branch so
  // "View on Family Tree" can show collateral connections without duplicating
  // people already present in the focus tree. Path nodes outside the current
  // five-generation window stay stored but are not rendered here.
  const visiblePeople = useMemo(() => {
    const peopleById = new Map(
      focusTree.people
        .filter((person) => {
          const level =
            generationLevels.get(person.id) ?? person.generation_level ?? 1;
          return level >= generationWindow.start && level <= generationWindow.end;
        })
        .map((person) => [person.id, person]),
    );
    if (pathHighlightIds.length > 0) {
      for (const id of pathHighlightIds) {
        const person = layoutPeople.find((candidate) => candidate.id === id);
        if (!person) continue;
        const level = generationLevels.get(id) ?? person.generation_level ?? 1;
        if (
          level >= generationWindow.start &&
          level <= generationWindow.end
        ) {
          peopleById.set(id, person);
        }
      }
    }
    return [...peopleById.values()];
  }, [
    focusTree.people,
    pathHighlightIds,
    layoutPeople,
    generationLevels,
    generationWindow.start,
    generationWindow.end,
  ]);

  const emptyCollapsedIds = useMemo(() => new Set<string>(), []);

  const layout = useMemo(
    () =>
      computeTreeLayout(
        visiblePeople,
        relationships,
        emptyCollapsedIds,
        generationLabels,
      ),
    [
      visiblePeople,
      relationships,
      emptyCollapsedIds,
      generationLabels,
    ],
  );

  const safeAreaTop = Math.max(
    0,
    toolbarMetrics.bottom + TREE_TOOLBAR_SAFE_GAP,
  );

  useEffect(() => {
    const nodes = layout.nodes;
    if (nodes.length === 0) {
      clampPanYRef.current = (panY) => panY;
      return;
    }
    const topmostY = Math.min(...nodes.map((node) => node.y));
    clampPanYRef.current = (panY, currentZoom) =>
      Math.max(
        panY,
        TREE_SAFE_AREA_TOP_MARGIN - topmostY * currentZoom,
      );
  }, [layout.nodes]);

  useEffect(() => {
    if (isHomeOnlyView) {
      setFocusAncestorDepth(0);
      setFocusDescendantDepth(0);
      return;
    }
    if (
      incrementalHome &&
      focusPerson?.id === homePerson?.id
    ) {
      return;
    }
    // A new focus asks for up to two ancestor and three descendant levels.
    // The selected generation range clamps this at render time
    // (effectiveAncestorDepth / effectiveDescendantDepth), so changing the range
    // keeps the user's +/− choice instead of resetting it, and widening the
    // range again reveals the requested generations.
    setFocusAncestorDepth(FOCUS_ANCESTOR_GENERATIONS);
    setFocusDescendantDepth(FOCUS_DESCENDANT_GENERATIONS);
  }, [
    focusPerson?.id,
    isHomeOnlyView,
    incrementalHome,
    homePerson?.id,
  ]);

  // When the focus changes, the five-generation window follows it: it moves
  // to cover as much as possible of the focused person's immediate family
  // (spouses, two ancestor and three descendant generations). Without this a
  // person at the window's edge shows "Spouses 1" with no spouse card, or no
  // parents, because they were filtered out by the window. A focus picked by
  // the user's own range change keeps the range the user chose.
  const previousFocusIdForRangeRef = useRef<string | undefined>(undefined);
  const keepRangeForNextFocusRef = useRef(false);
  useEffect(() => {
    const previousId = previousFocusIdForRangeRef.current;
    previousFocusIdForRangeRef.current = focusPerson?.id;
    if (!focusPerson || previousId === focusPerson.id) return;
    if (keepRangeForNextFocusRef.current) {
      keepRangeForNextFocusRef.current = false;
      return;
    }
    if (pathHighlightIds.length > 0) return;

    const family = computeFocusTree(
      treePeople,
      relationships,
      focusPerson.id,
      FOCUS_ANCESTOR_GENERATIONS,
      FOCUS_DESCENDANT_GENERATIONS,
    ).people;
    const levels = family
      .map((person) => generationLevels.get(person.id))
      .filter((level): level is number => level !== undefined);
    if (levels.every((level) => isGenerationInRange(level, generationRange))) {
      return;
    }
    const nextRange = rangeForGenerations(
      [focusLevel, ...levels],
      generationMax,
      focusLevel,
    );
    // Keep the full five-generation span (extend downward first, so later
    // "Show grandchildren" clicks have room), and always contain the focus.
    const widened = {
      from: nextRange.from,
      to: Math.min(generationMax, nextRange.from + MAX_GENERATION_RANGE_SPAN - 1),
    };
    widened.from = Math.max(1, Math.min(widened.from, widened.to - MAX_GENERATION_RANGE_SPAN + 1));
    const safeRange = isGenerationInRange(focusLevel, widened)
      ? widened
      : rangeForGeneration(focusLevel, generationMax);
    if (
      safeRange.from === generationRange.from &&
      safeRange.to === generationRange.to
    ) {
      return;
    }
    setGenerationFrom(safeRange.from);
    setGenerationTo(safeRange.to);
    setRangeNote(null);
  }, [
    focusPerson?.id,
    focusLevel,
    generationRange,
    generationMax,
    generationLevels,
    pathHighlightIds.length,
    treePeople,
    relationships,
  ]);

  const pathHighlightSet = useMemo(
    () => new Set(pathHighlightIds),
    [pathHighlightIds],
  );

  const { ancestorIds, descendantIds } = useMemo(() => {
    if (!focusPerson) {
      return { ancestorIds: new Set<string>(), descendantIds: new Set<string>() };
    }

    const aSet = new Set<string>();
    const aQueue = [focusPerson.id];
    while (aQueue.length > 0) {
      const current = aQueue.shift()!;
      relationships.forEach((relationship) => {
        if (
          relationship.target_person_id === current &&
          ['parent', 'adoptive_parent', 'step_parent'].includes(
            relationship.relationship_type,
          )
        ) {
          if (!aSet.has(relationship.source_person_id)) {
            aSet.add(relationship.source_person_id);
            aQueue.push(relationship.source_person_id);
          }
        }
      });
    }

    const dSet = new Set<string>();
    const dQueue = [focusPerson.id];
    while (dQueue.length > 0) {
      const current = dQueue.shift()!;
      relationships.forEach((relationship) => {
        if (
          relationship.source_person_id === current &&
          ['parent', 'adoptive_parent', 'step_parent'].includes(
            relationship.relationship_type,
          )
        ) {
          if (!dSet.has(relationship.target_person_id)) {
            dSet.add(relationship.target_person_id);
            dQueue.push(relationship.target_person_id);
          }
        }
      });
    }

    return { ancestorIds: aSet, descendantIds: dSet };
  }, [focusPerson, relationships]);

  const centerOnPerson = useCallback(
    (personId: string, zoomOverride?: number) => {
      const node = layout.nodes.find((item) => item.person.id === personId);
      if (!node || !containerRef.current) return;

      const containerWidth = containerRef.current.clientWidth;
      const containerHeight = containerRef.current.clientHeight;
      const effectiveZoom = zoomOverride ?? zoomRef.current;
      const centered = computeTreeCenterPan({
        width: containerWidth,
        height: containerHeight,
        toolbarBottom: 0,
        topGap: TREE_SAFE_AREA_TOP_MARGIN,
        bottomGap: TREE_SAFE_AREA_TOP_MARGIN,
        node,
        zoom: effectiveZoom,
        mobile: containerWidth < 640,
      });

      updateView(
        { x: centered.panX, y: centered.panY },
        effectiveZoom,
      );
    },
    [layout.nodes, updateView],
  );

  const fitToScreen = useCallback(
    (allowSmall = false, minZoomOverride?: number) => {
      if (!containerRef.current || layout.nodes.length === 0) return;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;
      const focusNode = focusPerson
        ? layout.nodes.find((node) => node.person.id === focusPerson.id)
        : undefined;
      const fit = computeTreeViewportFit({
        width,
        height,
        toolbarBottom: 0,
        topGap: TREE_SAFE_AREA_TOP_MARGIN,
        bottomGap: TREE_SAFE_AREA_TOP_MARGIN,
        bounds: layout.bounds,
        focusNode,
        nodeCount: layout.nodes.length,
        allowSmall,
        minZoom: minZoomOverride,
      });

      updateView({ x: fit.panX, y: fit.panY }, fit.zoom);
    },
    [layout.bounds, layout.nodes, focusPerson?.id, updateView],
  );

  const centerFocusInViewport = useCallback(() => {
    if (!containerRef.current || !focusPerson) {
      fitToScreen();
      return;
    }
    const focusNode = layout.nodes.find(
      (node) => node.person.id === focusPerson.id,
    );
    if (!focusNode) {
      fitToScreen();
      return;
    }
    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;
    const focusFit = computeFocusCenteredFit({
      width,
      height,
      toolbarBottom: 0,
      topGap: TREE_SAFE_AREA_TOP_MARGIN,
      bottomGap: TREE_SAFE_AREA_TOP_MARGIN,
      bounds: layout.bounds,
      focusNode,
      nodeCount: layout.nodes.length,
    });
    const branchFit = computeTreeViewportFit({
      width,
      height,
      toolbarBottom: 0,
      topGap: TREE_SAFE_AREA_TOP_MARGIN,
      bottomGap: TREE_SAFE_AREA_TOP_MARGIN,
      bounds: layout.bounds,
      focusNode,
      nodeCount: layout.nodes.length,
      allowSmall: true,
    });
    // Prefer a readable whole-branch fit when it is available. Otherwise keep
    // the selected card centered at a wider view so immediate family stays in
    // frame. Both paths are clamped by the safe-area pan guard.
    const fit =
      branchFit.mode === 'fit' &&
      branchFit.zoom >= 0.5 &&
      focusFit.zoom < 0.75
        ? branchFit
        : focusFit;
    updateView({ x: fit.panX, y: fit.panY }, fit.zoom);
  }, [layout.bounds, layout.nodes, focusPerson?.id, fitToScreen, updateView]);

  const fitToScreenRef = useRef(fitToScreen);
  useEffect(() => {
    fitToScreenRef.current = fitToScreen;
  }, [fitToScreen]);

  const centerAutoView = useCallback(() => {
    if (pathHighlightIds.length > 0) {
      // A Relationship Explorer path must stay fully in frame. Without this,
      // the range and focus effects re-center on the focus card in the same
      // frame and push the rest of the path off-screen.
      fitToScreen(true);
      return;
    }
    centerFocusInViewport();
  }, [fitToScreen, centerFocusInViewport, pathHighlightIds.length]);

  const centerAutoViewRef = useRef(centerAutoView);
  useEffect(() => {
    centerAutoViewRef.current = centerAutoView;
  }, [centerAutoView]);

  useEffect(() => {
    if (pathHighlightIds.length === 0) return;
    const frame = requestAnimationFrame(() => fitToScreenRef.current(true));
    return () => cancelAnimationFrame(frame);
  }, [pathHighlightIds, layout.nodes.length]);

  // Changing the generation range re-frames the focused branch.
  useEffect(() => {
    const frame = requestAnimationFrame(() => centerAutoViewRef.current());
    return () => cancelAnimationFrame(frame);
  }, [generationFrom, generationTo]);

  const previousFocusRef = useRef<{
    id?: string;
    ancestors: number;
    descendants: number;
  } | null>(null);

  useEffect(() => {
    if (!focusPerson) return;
    const previous = previousFocusRef.current;
    const focusChanged = !previous || previous.id !== focusPerson.id;
    const depthChanged =
      Boolean(previous) &&
      (previous?.ancestors !== effectiveAncestorDepth ||
        previous?.descendants !== effectiveDescendantDepth);
    previousFocusRef.current = {
      id: focusPerson.id,
      ancestors: effectiveAncestorDepth,
      descendants: effectiveDescendantDepth,
    };

    const frame = requestAnimationFrame(() => {
      if (focusChanged || depthChanged) {
        // Focused View centers the selected branch.
        centerAutoViewRef.current();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    focusPerson?.id,
    effectiveAncestorDepth,
    effectiveDescendantDepth,
    isHomeOnlyView,
    layout.nodes.length,
  ]);

  const previousToolbarBottomRef = useRef<number | null>(null);

  useEffect(() => {
    const bottom = toolbarMetrics.bottom;
    const previous = previousToolbarBottomRef.current;
    previousToolbarBottomRef.current = bottom;
    if (previous === null || Math.abs(previous - bottom) <= 0.5) return;
    if (!focusPerson) return;

    const frame = requestAnimationFrame(() => {
      centerAutoViewRef.current();
    });
    return () => cancelAnimationFrame(frame);
  }, [
    toolbarMetrics.bottom,
    focusPerson?.id,
    isHomeOnlyView,
    layout.nodes.length,
  ]);

  // Re-center when the canvas size changes (window resize, mobile rotation).
  // The observer is attached once; it reads the latest view logic from a ref,
  // so it never needs to be torn down and re-attached on focus changes.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    let last = { width: container.clientWidth, height: container.clientHeight };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      const next = { width: container.clientWidth, height: container.clientHeight };
      if (next.width === last.width && next.height === last.height) return;
      last = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        centerAutoViewRef.current();
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const handleZoomIn = () => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    zoomAtPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.15);
  };

  const handleZoomOut = () => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    zoomAtPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, 1 / 1.15);
  };

  const handleResetZoom = () => {
    if (focusPerson) {
      centerOnPerson(focusPerson.id, 1);
      return;
    }
    fitToScreen(true);
  };

  const handleMouseDown = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    setIsDragging(true);
    setDragStart({
      x: event.clientX - panRef.current.x,
      y: event.clientY - panRef.current.y,
    });
  };

  const handleMouseMove = (event: React.MouseEvent) => {
    if (!isDragging) return;
    schedulePan({
      x: event.clientX - dragStart.x,
      y: event.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  const touchStartRef = useRef<{
    x: number;
    y: number;
    dist?: number;
    midX?: number;
    midY?: number;
    panX?: number;
    panY?: number;
    zoom?: number;
  }>({
    x: 0,
    y: 0,
  });

  const handleTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      touchStartRef.current = {
        x: touch.clientX - panRef.current.x,
        y: touch.clientY - panRef.current.y,
      };
      setIsDragging(true);
    } else if (event.touches.length === 2) {
      const first = event.touches[0];
      const second = event.touches[1];
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
      const container = containerRef.current;
      const rect = container?.getBoundingClientRect();
      const midX = (first.clientX + second.clientX) / 2 - (rect?.left ?? 0);
      const midY = (first.clientY + second.clientY) / 2 - (rect?.top ?? 0);
      touchStartRef.current = {
        x: midX,
        y: midY,
        dist: distance,
        midX,
        midY,
        panX: panRef.current.x,
        panY: panRef.current.y,
        zoom: zoomRef.current,
      };
      setIsDragging(true);
    }
  };

  const handleTouchMove = (event: React.TouchEvent) => {
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      schedulePan({
        x: touch.clientX - touchStartRef.current.x,
        y: touch.clientY - touchStartRef.current.y,
      });
    } else if (
      event.touches.length === 2 &&
      touchStartRef.current.dist &&
      touchStartRef.current.midX !== undefined &&
      touchStartRef.current.midY !== undefined &&
      touchStartRef.current.panX !== undefined &&
      touchStartRef.current.panY !== undefined &&
      touchStartRef.current.zoom !== undefined
    ) {
      const first = event.touches[0];
      const second = event.touches[1];
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
      const container = containerRef.current;
      const rect = container?.getBoundingClientRect();
      const midX = (first.clientX + second.clientX) / 2 - (rect?.left ?? 0);
      const midY = (first.clientY + second.clientY) / 2 - (rect?.top ?? 0);
      const startZoom = touchStartRef.current.zoom;
      const minZoom = 0.35;
      const nextZoom = Math.min(
        Math.max(
          startZoom * (distance / touchStartRef.current.dist),
          minZoom,
        ),
        2,
      );
      const startMidX = touchStartRef.current.midX;
      const startMidY = touchStartRef.current.midY;
      const startPanX = touchStartRef.current.panX;
      const startPanY = touchStartRef.current.panY;
      updateView(
        {
          x: midX - ((startMidX - startPanX) / startZoom) * nextZoom,
          y: midY - ((startMidY - startPanY) / startZoom) * nextZoom,
        },
        nextZoom,
      );
    }
  };

  const handleTouchEnd = () => setIsDragging(false);

  const handleFocusPerson = useCallback(
    (person: FamilyPerson) => {
      const level =
        generationLevels.get(person.id) ?? person.generation_level ?? 1;
      if (!isGenerationInRange(level, generationRange)) {
        const nextRange = rangeForGeneration(level, generationMax);
        setGenerationFrom(nextRange.from);
        setGenerationTo(nextRange.to);
        setRangeNote(null);
      }
      focusPersonOnly(person);
    },
    [generationLevels, generationRange, generationMax, focusPersonOnly],
  );

  const handleGenerationRangeChange = useCallback(
    (nextFrom: number, nextTo: number, changed: 'from' | 'to' | 'preset') => {
      const normalized = normalizeGenerationRange(
        nextFrom,
        nextTo,
        generationMax,
        changed,
      );
      setGenerationFrom(normalized.from);
      setGenerationTo(normalized.to);
      setRangeNote(normalized.note ?? null);
      rangeChangeFocusRef.current = true;
      onClearPathHighlight?.();
    },
    [generationMax, onClearPathHighlight],
  );

  const handleShowChildren = useCallback(() => {
    setHomeOnly(false);
    setIncrementalHome(true);
    setFocusAncestorDepth(0);
    setFocusDescendantDepth(
      Math.min(1, generationWindow.descendantLimit),
    );
  }, [generationWindow.descendantLimit]);

  const handleOpenProfile = useCallback(
    (person: FamilyPerson) => {
      onSelectPerson(person);
    },
    [onSelectPerson],
  );

  const handleExpandAncestors = useCallback(() => {
    setHomeOnly(false);
    if (nextAncestorStep !== undefined) setFocusAncestorDepth(nextAncestorStep);
  }, [nextAncestorStep]);

  const handleCollapseAncestors = useCallback(() => {
    setFocusAncestorDepth(
      Math.max(
        previousDepthBefore(ancestorSteps, visibleAncestorDepth),
        minAncestorDepth,
      ),
    );
  }, [ancestorSteps, visibleAncestorDepth, minAncestorDepth]);

  const handleExpandDescendants = useCallback(() => {
    setHomeOnly(false);
    if (nextDescendantStep !== undefined) {
      setFocusDescendantDepth(nextDescendantStep);
    }
  }, [nextDescendantStep]);

  const handleCollapseDescendants = useCallback(() => {
    setFocusDescendantDepth(
      Math.max(
        previousDepthBefore(descendantSteps, visibleDescendantDepth),
        minDescendantDepth,
      ),
    );
  }, [descendantSteps, visibleDescendantDepth, minDescendantDepth]);

  const handleGoHomePerson = () => {
    if (!homePerson) return;
    onClearPathHighlight?.();
    setGenerationFrom(1);
    setGenerationTo(Math.min(5, generationMax));
    setRangeNote(null);
    rangeChangeFocusRef.current = false;
    setHomeOnly(true);
    setIncrementalHome(false);
    if (onFocusPerson) {
      onFocusPerson(homePerson);
    } else {
      onSelectPerson(homePerson);
    }
  };

  const isFocusHome = Boolean(homePerson && focusPerson?.id === homePerson.id);

  // These layers are stable while the user pans/zooms, so React can reuse them
  // instead of rebuilding every card and connector on each pointer frame.
  const generationBandsLayer = useMemo(
    () =>
      layout.generationLevels.map((generation) => (
        <div
          key={generation.level}
          data-generation-label={generation.level}
          style={{
            top: `${generation.y}px`,
            left: `${generation.labelX}px`,
            width: `${generation.labelWidth}px`,
          }}
          className="absolute pointer-events-none select-none z-0"
        >
          <span className="block text-[11px] font-semibold leading-tight tracking-wider uppercase text-emerald-900/50">
            {generation.label}
          </span>
          <div className="mt-1 h-px w-16 bg-stone-300/70" />
        </div>
      )),
    [layout.generationLevels],
  );

  const edgesLayer = useMemo(
    () => (
      <svg
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: `${layout.bounds.maxX + 400}px`,
          height: `${layout.bounds.maxY + 400}px`,
          overflow: 'visible',
          pointerEvents: 'none',
        }}
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#1b4332" />
          </marker>
        </defs>

        {layout.edges.map((edge) => {
          const isSpouse = ['spouse', 'partner'].includes(edge.type);

          if (isSpouse) {
            const midX = (edge.sourceX + edge.targetX) / 2;
            const midY = (edge.sourceY + edge.targetY) / 2;
            // Spouses on different generation rows get a dashed connector so
            // it is not mistaken for a parent → child line.
            const crossGeneration = edge.sourceY !== edge.targetY;
            return (
              <g key={edge.id}>
                <line
                  x1={edge.sourceX}
                  y1={edge.sourceY}
                  x2={edge.targetX}
                  y2={edge.targetY}
                  stroke="#B45309"
                  strokeWidth="1.5"
                  strokeDasharray={crossGeneration ? '6 4' : 'none'}
                  opacity={0.8}
                />
                <circle
                  cx={midX}
                  cy={midY}
                  r="8"
                  fill="#FEF3C7"
                  stroke="#D97706"
                  strokeWidth="1.5"
                />
                <circle cx={midX} cy={midY} r="3" fill="#D97706" />
              </g>
            );
          }

          const midY = (edge.sourceY + edge.targetY) / 2;
          const pathData = `M ${edge.sourceX} ${edge.sourceY} C ${edge.sourceX} ${midY}, ${edge.targetX} ${midY}, ${edge.targetX} ${edge.targetY}`;
          const isAdoptive = edge.type === 'adoptive_parent';
          const isStep = edge.type === 'step_parent';

          return (
            <g key={edge.id}>
              <path
                d={pathData}
                fill="none"
                stroke={isAdoptive || isStep ? '#059669' : '#143828'}
                strokeWidth={isAdoptive || isStep ? '1.5' : '2'}
                strokeDasharray={isAdoptive || isStep ? '5 4' : 'none'}
                opacity={0.7}
              />
              {edge.label && (
                <text
                  x={(edge.sourceX + edge.targetX) / 2}
                  y={midY - 6}
                  textAnchor="middle"
                  fill="#047857"
                  fontSize="10"
                  fontFamily="sans-serif"
                  fontWeight="600"
                  className="select-none"
                >
                  {edge.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    ),
    [layout.edges, layout.bounds.maxX, layout.bounds.maxY],
  );

  const nodesLayer = useMemo(
    () =>
      layout.nodes.map((node) => {
        const isSelected = focusPerson?.id === node.person.id;
        const isAncestor = ancestorIds.has(node.person.id);
        const isDescendant = descendantIds.has(node.person.id);

        return (
          <div
            key={node.person.id}
            data-person-id={node.person.id}
            style={{
              position: 'absolute',
              transform: `translate(${node.x}px, ${node.y}px)`,
            }}
            className="z-10"
          >
            <PersonCard
              person={node.person}
              isSelected={isSelected}
              isHighlighted={isAncestor || isDescendant}
              isPathNode={pathHighlightSet.has(node.person.id)}
              onSelect={handleFocusPerson}
              onOpenProfile={handleOpenProfile}
              onAddRelative={onAddRelative}
              onExploreRelationship={onExploreRelationship}
              onEdit={onEditPerson}
            />

            {isSelected && !isHomeOnlyView &&
              (canExpandAncestors || canCollapseAncestors) && (
                <div className="absolute -top-[22px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1">
                  {canExpandAncestors && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleExpandAncestors();
                      }}
                      title="Show one more ancestor generation"
                      aria-label="Show one more ancestor generation"
                      className="inline-flex h-5 items-center gap-0.5 rounded-full border border-stone-300 bg-white/95 px-1.5 text-[9px] font-bold text-stone-700 shadow-sm hover:border-emerald-600 hover:text-emerald-800"
                    >
                      <ChevronUp className="h-2.5 w-2.5" />
                      <Plus className="h-2 w-2" />
                    </button>
                  )}
                  {canCollapseAncestors && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleCollapseAncestors();
                      }}
                      title="Hide one ancestor generation"
                      aria-label="Hide one ancestor generation"
                      className="inline-flex h-5 items-center gap-0.5 rounded-full border border-stone-300 bg-white/95 px-1.5 text-[9px] font-bold text-stone-700 shadow-sm hover:border-emerald-600 hover:text-emerald-800"
                    >
                      <ChevronUp className="h-2.5 w-2.5" />
                      <Minus className="h-2 w-2" />
                    </button>
                  )}
                </div>
              )}

            {isSelected && !isHomeOnlyView &&
              (canExpandDescendants || canCollapseDescendants) && (
                <div className="absolute -bottom-[22px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1">
                  {canExpandDescendants && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleExpandDescendants();
                      }}
                      title="Show one more descendant generation"
                      aria-label="Show one more descendant generation"
                      className="inline-flex h-5 items-center gap-0.5 rounded-full border border-stone-300 bg-white/95 px-1.5 text-[9px] font-bold text-stone-700 shadow-sm hover:border-amber-600 hover:text-amber-800"
                    >
                      <ChevronDown className="h-2.5 w-2.5" />
                      <Plus className="h-2 w-2" />
                    </button>
                  )}
                  {canCollapseDescendants && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleCollapseDescendants();
                      }}
                      title="Hide one descendant generation"
                      aria-label="Hide one descendant generation"
                      className="inline-flex h-5 items-center gap-0.5 rounded-full border border-stone-300 bg-white/95 px-1.5 text-[9px] font-bold text-stone-700 shadow-sm hover:border-amber-600 hover:text-amber-800"
                    >
                      <ChevronDown className="h-2.5 w-2.5" />
                      <Minus className="h-2 w-2" />
                    </button>
                  )}
                </div>
              )}
          </div>
        );
      }),
    [
      layout.nodes,
      focusPerson?.id,
      ancestorIds,
      descendantIds,
      pathHighlightSet,
      handleFocusPerson,
      handleOpenProfile,
      onAddRelative,
      onExploreRelationship,
      onEditPerson,
      isHomeOnlyView,
      canExpandAncestors,
      canCollapseAncestors,
      canExpandDescendants,
      canCollapseDescendants,
      handleExpandAncestors,
      handleCollapseAncestors,
      handleExpandDescendants,
      handleCollapseDescendants,
    ],
  );

  return (
    <div className="relative w-full h-[calc(100vh-3.5rem)] bg-stone-50 overflow-hidden select-none flex flex-col">
      {focusPerson && (
        <FocusBar
          focusPerson={focusPerson}
          ancestorDepth={visibleAncestorDepth}
          descendantDepth={visibleDescendantDepth}
          minAncestorDepth={minAncestorDepth}
          minDescendantDepth={minDescendantDepth}
          maxAncestorDepth={Math.min(
            focusTree.maxAncestorDepth,
            generationWindow.ancestorLimit,
          )}
          maxDescendantDepth={Math.min(
            focusTree.maxDescendantDepth,
            generationWindow.descendantLimit,
          )}
          ancestorWindowLimited={
            focusTree.maxAncestorDepth > generationWindow.ancestorLimit
          }
          descendantWindowLimited={
            focusTree.maxDescendantDepth > generationWindow.descendantLimit
          }
          windowStart={generationWindow.start}
          windowEnd={generationWindow.end}
          nextAncestorDepth={nextAncestorStep}
          nextDescendantDepth={nextDescendantStep}
          nextAncestorCount={
            nextAncestorStep === undefined
              ? 0
              : focusTree.ancestorCountByDepthInWindow.get(nextAncestorStep) ?? 0
          }
          nextDescendantCount={
            nextDescendantStep === undefined
              ? 0
              : focusTree.descendantCountByDepthInWindow.get(nextDescendantStep) ?? 0
          }
          parentCount={focusTree.parentCount}
          childCount={focusTree.childCount}
          spouseCount={focusTree.spouseCount}
          siblingCount={focusTree.siblingCount}
          visibleCount={visiblePeople.length}
          onExpandAncestors={handleExpandAncestors}
          onCollapseAncestors={handleCollapseAncestors}
          onExpandDescendants={handleExpandDescendants}
          onCollapseDescendants={handleCollapseDescendants}
          onCenterFocus={() => {
            if (focusPerson) centerOnPerson(focusPerson.id);
          }}
          onFitFocus={() =>
            fitToScreen(true)
          }
          isHomePerson={isFocusHome}
          hasHomePerson={Boolean(homePerson)}
          onGoHome={handleGoHomePerson}
          homeOnly={isHomeOnlyView}
          onShowChildren={handleShowChildren}
        />
      )}

      <div
        ref={canvasRef}
        className="relative flex-1 min-h-0 overflow-hidden"
      >
        <TreeControls
          toolbarRef={toolbarRef}
          zoom={zoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetZoom={handleResetZoom}
          onFitToScreen={() =>
            fitToScreen(true)
          }
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          people={treePeople}
          onSelectPerson={handleFocusPerson}
          onAddNewMember={onAddRelative ? () => onAddRelative() : undefined}
          onImportFamilyTree={userIsAdmin ? () => setShowImportModal(true) : undefined}
          generationFrom={generationFrom}
          generationTo={generationTo}
          generationLevels={availableGenerationLevels}
          rangeNote={rangeNote}
          onGenerationRangeChange={handleGenerationRangeChange}
        />

        {showImportModal && (
          <ImportFamilyTreeModal
            familyId={familyId}
            familyName={familyName}
            onClose={() => setShowImportModal(false)}
            onImportComplete={() => {
              setShowImportModal(false);
              onRefresh();
            }}
          />
        )}

        {!focusPerson ? (
          <div className="absolute inset-0 pt-20 flex items-center justify-center p-6 bg-stone-50">
            <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-6 text-center shadow-xs">
              <h3 className="text-base font-bold text-stone-900">
                {people.length === 0
                  ? 'No family members found'
                  : 'Default Home Person not found'}
              </h3>
              <p className="text-xs text-stone-600 mt-2 leading-relaxed">
                {people.length === 0
                  ? 'This family does not contain any member records yet.'
                  : '“Darvesh Mohammed” was not found in this family. Use the search above to choose a family member.'}
              </p>
            </div>
          </div>
        ) : (
          <div
            data-tree-safe-area
            className="absolute inset-x-0 bottom-0 overflow-hidden"
            style={{ top: `${safeAreaTop}px` }}
          >
            <div
              ref={containerRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className={`w-full h-full cursor-grab ${isDragging ? 'cursor-grabbing' : ''}`}
              style={{ touchAction: 'none' }}
            >
              <div
                style={{
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  transformOrigin: '0 0',
                  transition: isDragging
                    ? 'none'
                    : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                  backfaceVisibility: 'hidden',
                }}
                className="relative"
              >
                {generationBandsLayer}

                {edgesLayer}

                {nodesLayer}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
