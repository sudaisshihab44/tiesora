import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { FamilyPerson, Relationship } from '../../types';
import { computeTreeLayout } from '../../utils/treeLayout';
import {
  computeTreeCenterPan,
  computeTreeViewportFit,
} from '../../utils/treeViewport';
import {
  buildGenerationOptions,
  computeEffectiveGenerations,
} from '../../utils/generations';
import {
  computeFocusTree,
  computeGenerationWindow,
  findConfiguredHomePerson,
  isHomeOnlyTreeView,
  isTreeGeneration,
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
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarMetrics, setToolbarMetrics] = useState({
    bottom: 0,
    height: 0,
  });
  const toolbarMetricsRef = useRef(toolbarMetrics);

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 120, y: 80 });
  const [zoom, setZoom] = useState<number>(0.85);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [focusAncestorDepth, setFocusAncestorDepth] = useState(1);
  const [focusDescendantDepth, setFocusDescendantDepth] = useState(1);
  const [showImportModal, setShowImportModal] = useState(false);
  const [homeOnly, setHomeOnly] = useState(true);

  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  const panFrameRef = useRef<number | null>(null);
  const pendingPanRef = useRef(pan);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const updateView = useCallback(
    (nextPan: { x: number; y: number }, nextZoom: number) => {
      panRef.current = nextPan;
      pendingPanRef.current = nextPan;
      zoomRef.current = nextZoom;
      setPan(nextPan);
      setZoom(nextZoom);
    },
    [],
  );

  const schedulePan = useCallback((nextPan: { x: number; y: number }) => {
    pendingPanRef.current = nextPan;
    if (panFrameRef.current !== null) return;
    panFrameRef.current = requestAnimationFrame(() => {
      panFrameRef.current = null;
      panRef.current = pendingPanRef.current;
      setPan(pendingPanRef.current);
    });
  }, []);

  const measureToolbar = useCallback(() => {
    const toolbar = toolbarRef.current;
    const container = containerRef.current;
    if (!toolbar || !container) return;
    const toolbarRect = toolbar.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const next = {
      bottom: Math.round(
        Math.max(0, toolbarRect.bottom - containerRect.top) * 10,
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
      const nextZoom = Math.min(Math.max(previousZoom * factor, 0.35), 2);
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

  // The Interactive Tree is intentionally limited to the recorded first five
  // generations. Later generations remain in Supabase and are still available
  // to search outside the tree, profiles, the relationship engine and AI.
  const treePeople = useMemo(
    () =>
      layoutPeople.filter((person) => isTreeGeneration(person.generation_level)),
    [layoutPeople],
  );

  const selectedLayoutPerson = selectedPerson
    ? layoutPeople.find((person) => person.id === selectedPerson.id)
    : undefined;

  const selectedTreePerson =
    selectedLayoutPerson && isTreeGeneration(selectedLayoutPerson.generation_level)
      ? selectedLayoutPerson
      : undefined;

  const configuredHomePerson = useMemo(
    () => findConfiguredHomePerson(layoutPeople),
    [layoutPeople],
  );

  const homePerson =
    configuredHomePerson && isTreeGeneration(configuredHomePerson.generation_level)
      ? configuredHomePerson
      : undefined;

  const focusPerson = selectedTreePerson ?? homePerson ?? treePeople[0];
  const focusLevel = focusPerson
    ? generationLevels.get(focusPerson.id) ?? focusPerson.generation_level ?? 1
    : 1;

  const isHomeOnlyView = isHomeOnlyTreeView({
    homeOnly,
    focusPersonId: focusPerson?.id,
    homePersonId: homePerson?.id,
    pathNodeCount: pathHighlightIds.length,
  });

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

  const generationWindow = useMemo(
    () => computeGenerationWindow(focusLevel, allGenerationLevels),
    [focusLevel, allGenerationLevels],
  );

  const effectiveAncestorDepth = isHomeOnlyView
    ? 0
    : Math.min(focusAncestorDepth, generationWindow.ancestorLimit);
  const effectiveDescendantDepth = isHomeOnlyView
    ? 0
    : Math.min(focusDescendantDepth, generationWindow.descendantLimit);
  const minAncestorDepth = Math.min(1, generationWindow.ancestorLimit);
  const minDescendantDepth = Math.min(1, generationWindow.descendantLimit);

  const focusTree = useMemo(
    () =>
      computeFocusTree(
        treePeople,
        relationships,
        focusPerson?.id ?? '',
        effectiveAncestorDepth,
        effectiveDescendantDepth,
        !isHomeOnlyView,
      ),
    [
      treePeople,
      relationships,
      focusPerson?.id,
      effectiveAncestorDepth,
      effectiveDescendantDepth,
      isHomeOnlyView,
    ],
  );

  const generationOptions = useMemo(
    () =>
      buildGenerationOptions(treePeople, generationLevels, focusLevel).filter(
        (option) => isTreeGeneration(option.level),
      ),
    [treePeople, generationLevels, focusLevel],
  );

  const generationLabels = useMemo(
    () =>
      Object.fromEntries(
        generationOptions.map((option) => [
          option.level,
          `Generation ${option.level} · ${option.relativeLabel}`,
        ]),
      ) as Record<number, string>,
    [generationOptions],
  );

  // Relationship Explorer path nodes are unioned into the focus branch so
  // "View on Family Tree" can show collateral connections without duplicating
  // people already present in the focus tree. Everything is clamped to the
  // fixed Generations 1–5 tree.
  const visiblePeople = useMemo(() => {
    const peopleById = new Map(
      focusTree.people
        .filter((person) =>
          isTreeGeneration(
            generationLevels.get(person.id) ?? person.generation_level ?? 1,
          ),
        )
        .map((person) => [person.id, person]),
    );
    if (pathHighlightIds.length > 0) {
      for (const id of pathHighlightIds) {
        const person = layoutPeople.find((candidate) => candidate.id === id);
        if (!person) continue;
        const level = generationLevels.get(id) ?? person.generation_level ?? 1;
        if (
          isTreeGeneration(level) &&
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
    [visiblePeople, relationships, emptyCollapsedIds, generationLabels],
  );

  useEffect(() => {
    if (isHomeOnlyView) {
      setFocusAncestorDepth(0);
      setFocusDescendantDepth(0);
      return;
    }
    // A new focus fills the entire five-generation window so the selected
    // person remains connected to ancestors above and descendants below.
    setFocusAncestorDepth(generationWindow.ancestorLimit);
    setFocusDescendantDepth(generationWindow.descendantLimit);
  }, [
    focusPerson?.id,
    generationWindow.start,
    generationWindow.end,
    generationWindow.ancestorLimit,
    generationWindow.descendantLimit,
    isHomeOnlyView,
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
        toolbarBottom: toolbarMetricsRef.current.bottom,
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
    (allowSmall = false) => {
      if (!containerRef.current || layout.nodes.length === 0) return;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;
      const focusNode = focusPerson
        ? layout.nodes.find((node) => node.person.id === focusPerson.id)
        : undefined;
      const fit = computeTreeViewportFit({
        width,
        height,
        toolbarBottom: toolbarMetricsRef.current.bottom,
        bounds: layout.bounds,
        focusNode,
        nodeCount: layout.nodes.length,
        allowSmall,
      });

      updateView({ x: fit.panX, y: fit.panY }, fit.zoom);
    },
    [layout.bounds, layout.nodes, focusPerson?.id, updateView],
  );

  const fitToScreenRef = useRef(fitToScreen);
  useEffect(() => {
    fitToScreenRef.current = fitToScreen;
  }, [fitToScreen]);

  useEffect(() => {
    if (pathHighlightIds.length === 0) return;
    const frame = requestAnimationFrame(() => fitToScreenRef.current(true));
    return () => cancelAnimationFrame(frame);
  }, [pathHighlightIds, layout.nodes.length]);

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
        // Fit the visible branch inside the measured usable area. If it is too
        // large for the minimum zoom, fitToScreen anchors the focused card
        // 24px below the toolbar instead of centering the branch behind it.
        fitToScreenRef.current();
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
      fitToScreenRef.current();
    });
    return () => cancelAnimationFrame(frame);
  }, [
    toolbarMetrics.bottom,
    focusPerson?.id,
    isHomeOnlyView,
    layout.nodes.length,
  ]);

  // Re-center when the viewport changes or the mobile orientation changes.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (focusPerson) {
          fitToScreenRef.current();
        } else {
          fitToScreenRef.current();
        }
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [focusPerson?.id, isHomeOnlyView, layout.nodes.length]);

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
      const nextZoom = Math.min(
        Math.max(
          startZoom * (distance / touchStartRef.current.dist),
          0.35,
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

  const handleFocusPerson = (person: FamilyPerson) => {
    onClearPathHighlight?.();
    setHomeOnly(false);
    if (onFocusPerson) {
      onFocusPerson(person);
    } else {
      onSelectPerson(person);
    }
  };

  const handleShowFamily = useCallback(() => {
    setHomeOnly(false);
    setFocusAncestorDepth(generationWindow.ancestorLimit);
    setFocusDescendantDepth(generationWindow.descendantLimit);
  }, [generationWindow.ancestorLimit, generationWindow.descendantLimit]);

  const handleNodeSelect = useCallback(
    (person: FamilyPerson) => {
      if (isHomeOnlyView) {
        handleShowFamily();
        return;
      }
      onClearPathHighlight?.();
      setHomeOnly(false);
      onSelectPerson(person);
    },
    [
      handleShowFamily,
      isHomeOnlyView,
      onClearPathHighlight,
      onSelectPerson,
    ],
  );

  const handleExpandAncestors = () => {
    setHomeOnly(false);
    setFocusAncestorDepth((depth) =>
      Math.min(depth + 1, generationWindow.ancestorLimit),
    );
  };

  const handleCollapseAncestors = () => {
    setFocusAncestorDepth((depth) =>
      Math.max(depth - 1, minAncestorDepth),
    );
  };

  const handleExpandDescendants = () => {
    setHomeOnly(false);
    setFocusDescendantDepth((depth) =>
      Math.min(depth + 1, generationWindow.descendantLimit),
    );
  };

  const handleCollapseDescendants = () => {
    setFocusDescendantDepth((depth) =>
      Math.max(depth - 1, minDescendantDepth),
    );
  };

  const handleGoHomePerson = () => {
    if (!homePerson) return;
    onClearPathHighlight?.();
    setHomeOnly(true);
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
          style={{
            top: `${generation.y}px`,
            left: '40px',
            width: `${layout.bounds.width + 400}px`,
          }}
          className="absolute flex items-center gap-4 pointer-events-none select-none z-0"
        >
          <span className="text-[11px] font-semibold tracking-wider uppercase text-emerald-900/40 whitespace-nowrap">
            {generation.label}
          </span>
          <div className="flex-1 h-px bg-stone-200/60 border-t border-dashed border-stone-300" />
        </div>
      )),
    [layout.generationLevels, layout.bounds.width],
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
            const midY = edge.sourceY;
            return (
              <g key={edge.id}>
                <line
                  x1={edge.sourceX}
                  y1={edge.sourceY}
                  x2={edge.targetX}
                  y2={edge.targetY}
                  stroke="#B45309"
                  strokeWidth="1.5"
                  strokeDasharray="none"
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
              onSelect={handleNodeSelect}
              onAddRelative={onAddRelative}
              onExploreRelationship={onExploreRelationship}
              onEdit={onEditPerson}
            />
          </div>
        );
      }),
    [
      layout.nodes,
      focusPerson?.id,
      ancestorIds,
      descendantIds,
      pathHighlightSet,
      handleNodeSelect,
      onAddRelative,
      onExploreRelationship,
      onEditPerson,
    ],
  );

  return (
    <div className="relative w-full h-[calc(100vh-3.5rem)] bg-stone-50 overflow-hidden select-none flex flex-col">
      {focusPerson && (
        <FocusBar
          focusPerson={focusPerson}
          ancestorDepth={effectiveAncestorDepth}
          descendantDepth={effectiveDescendantDepth}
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
          nextAncestorCount={focusTree.nextAncestorCount}
          nextDescendantCount={focusTree.nextDescendantCount}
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
          onFitFocus={() => fitToScreen(true)}
          isHomePerson={isFocusHome}
          hasHomePerson={Boolean(homePerson)}
          onGoHome={handleGoHomePerson}
          homeOnly={isHomeOnlyView}
          onShowFamily={handleShowFamily}
        />
      )}

      <div className="relative flex-1 min-h-0 overflow-hidden">
        <TreeControls
          toolbarRef={toolbarRef}
          zoom={zoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetZoom={handleResetZoom}
          onFitToScreen={() => fitToScreen(true)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          people={treePeople}
          onSelectPerson={handleFocusPerson}
          onAddNewMember={onAddRelative ? () => onAddRelative() : undefined}
          onImportFamilyTree={userIsAdmin ? () => setShowImportModal(true) : undefined}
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
        )}
      </div>
    </div>
  );
};
