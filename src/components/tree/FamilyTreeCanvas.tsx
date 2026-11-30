import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { FamilyPerson, Relationship } from '../../types';
import { computeTreeLayout } from '../../utils/treeLayout';
import {
  buildGenerationOptions,
  computeEffectiveGenerations,
} from '../../utils/generations';
import {
  computeFocusTree,
  computeGenerationWindow,
  findConfiguredHomePerson,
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
  onRefresh,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 120, y: 80 });
  const [zoom, setZoom] = useState<number>(0.85);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [focusAncestorDepth, setFocusAncestorDepth] = useState(1);
  const [focusDescendantDepth, setFocusDescendantDepth] = useState(1);
  const [showImportModal, setShowImportModal] = useState(false);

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

  const selectedLayoutPerson = selectedPerson
    ? layoutPeople.find((person) => person.id === selectedPerson.id)
    : undefined;

  const configuredHomePerson = useMemo(
    () => findConfiguredHomePerson(layoutPeople),
    [layoutPeople],
  );

  const homePerson = configuredHomePerson;

  const focusPerson = selectedLayoutPerson ?? homePerson;
  const focusLevel = focusPerson
    ? generationLevels.get(focusPerson.id) ?? focusPerson.generation_level ?? 1
    : 1;

  const allGenerationLevels = useMemo(
    () => [...generationLevels.values()],
    [generationLevels],
  );

  const generationWindow = useMemo(
    () => computeGenerationWindow(focusLevel, allGenerationLevels),
    [focusLevel, allGenerationLevels],
  );

  const effectiveAncestorDepth = Math.min(
    focusAncestorDepth,
    generationWindow.ancestorLimit,
  );
  const effectiveDescendantDepth = Math.min(
    focusDescendantDepth,
    generationWindow.descendantLimit,
  );
  const minAncestorDepth = Math.min(1, generationWindow.ancestorLimit);
  const minDescendantDepth = Math.min(1, generationWindow.descendantLimit);

  const focusTree = useMemo(
    () =>
      computeFocusTree(
        layoutPeople,
        relationships,
        focusPerson?.id ?? '',
        effectiveAncestorDepth,
        effectiveDescendantDepth,
      ),
    [
      layoutPeople,
      relationships,
      focusPerson?.id,
      effectiveAncestorDepth,
      effectiveDescendantDepth,
    ],
  );

  const generationOptions = useMemo(
    () => buildGenerationOptions(layoutPeople, generationLevels, focusLevel),
    [layoutPeople, generationLevels, focusLevel],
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
  // people already present in the focus tree.
  const visiblePeople = useMemo(() => {
    const peopleById = new Map(focusTree.people.map((person) => [person.id, person]));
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
    [visiblePeople, relationships, emptyCollapsedIds, generationLabels],
  );

  useEffect(() => {
    // A new focus fills the entire five-generation window so the selected
    // person remains connected to ancestors above and descendants below.
    // The collapse controls can then reduce individual generations.
    setFocusAncestorDepth(generationWindow.ancestorLimit);
    setFocusDescendantDepth(generationWindow.descendantLimit);
  }, [
    focusPerson?.id,
    generationWindow.start,
    generationWindow.end,
    generationWindow.ancestorLimit,
    generationWindow.descendantLimit,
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
      const effectiveZoom = zoomOverride ?? zoom;

      setPan({
        x: containerWidth / 2 - (node.x + 120) * effectiveZoom,
        y: containerHeight / 2 - (node.y + 55) * effectiveZoom,
      });
    },
    [layout.nodes, zoom],
  );

  const centerOnPersonRef = useRef(centerOnPerson);
  useEffect(() => {
    centerOnPersonRef.current = centerOnPerson;
  }, [centerOnPerson]);

  const fitToScreen = useCallback(
    (allowSmall = false) => {
      if (!containerRef.current || layout.nodes.length === 0) return;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;
      const bounds = layout.bounds;
      const padding = 80;
      const scaleX = (width - padding * 2) / (bounds.width || 800);
      const scaleY = (height - padding * 2) / (bounds.height || 600);
      const minZoom = allowSmall ? 0.35 : 0.55;
      const newZoom = Math.min(Math.max(Math.min(scaleX, scaleY), minZoom), 1.1);
      setZoom(newZoom);
      setPan({
        x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * newZoom,
        y: height / 2 - ((bounds.minY + bounds.maxY) / 2) * newZoom,
      });
    },
    [layout.bounds, layout.nodes.length],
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
      if (focusChanged) {
        centerOnPersonRef.current(focusPerson.id);
      } else if (depthChanged) {
        fitToScreenRef.current();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    focusPerson?.id,
    effectiveAncestorDepth,
    effectiveDescendantDepth,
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
          const narrow = container.clientWidth < 640;
          const targetZoom = narrow ? 0.65 : 0.85;
          setZoom(targetZoom);
          centerOnPersonRef.current(focusPerson.id, targetZoom);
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
  }, [focusPerson?.id]);

  const handleZoomIn = () => setZoom((value) => Math.min(value + 0.15, 2));
  const handleZoomOut = () => setZoom((value) => Math.max(value - 0.15, 0.35));
  const handleResetZoom = () => {
    setZoom(1);
    fitToScreen(true);
  };

  const handleWheel = (event: React.WheelEvent) => {
    event.preventDefault();
    const zoomFactor = event.deltaY < 0 ? 1.08 : 0.92;
    setZoom((value) => Math.min(Math.max(value * zoomFactor, 0.35), 2));
  };

  const handleMouseDown = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: event.clientX - pan.x, y: event.clientY - pan.y });
  };

  const handleMouseMove = (event: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: event.clientX - dragStart.x,
      y: event.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  const touchStartRef = useRef<{ x: number; y: number; dist?: number }>({
    x: 0,
    y: 0,
  });

  const handleTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      touchStartRef.current = { x: touch.clientX - pan.x, y: touch.clientY - pan.y };
      setIsDragging(true);
    } else if (event.touches.length === 2) {
      const distance = Math.hypot(
        event.touches[0].clientX - event.touches[1].clientX,
        event.touches[0].clientY - event.touches[1].clientY,
      );
      touchStartRef.current = {
        x: (event.touches[0].clientX + event.touches[1].clientX) / 2 - pan.x,
        y: (event.touches[0].clientY + event.touches[1].clientY) / 2 - pan.y,
        dist: distance,
      };
      setIsDragging(true);
    }
  };

  const handleTouchMove = (event: React.TouchEvent) => {
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      setPan({
        x: touch.clientX - touchStartRef.current.x,
        y: touch.clientY - touchStartRef.current.y,
      });
    } else if (event.touches.length === 2 && touchStartRef.current.dist) {
      const distance = Math.hypot(
        event.touches[0].clientX - event.touches[1].clientX,
        event.touches[0].clientY - event.touches[1].clientY,
      );
      const ratio = distance / touchStartRef.current.dist;
      setZoom((value) =>
        Math.min(Math.max(value * (ratio > 1 ? 1.02 : 0.98), 0.35), 2),
      );
      touchStartRef.current.dist = distance;
    }
  };

  const handleTouchEnd = () => setIsDragging(false);

  const handleFocusPerson = (person: FamilyPerson) => {
    if (onFocusPerson) {
      onFocusPerson(person);
    } else {
      onSelectPerson(person);
    }
  };

  const handleSelectPerson = (person: FamilyPerson) => {
    onSelectPerson(person);
  };

  const handleExpandAncestors = () => {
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
    handleFocusPerson(homePerson);
  };

  const isFocusHome = Boolean(homePerson && focusPerson?.id === homePerson.id);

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
          visibleCount={focusTree.people.length}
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
        />
      )}

      <div className="relative flex-1 min-h-0 overflow-hidden">
        <TreeControls
          zoom={zoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetZoom={handleResetZoom}
          onFitToScreen={() => fitToScreen(true)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          people={layoutPeople}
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
            onWheel={handleWheel}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`w-full h-full cursor-grab ${isDragging ? 'cursor-grabbing' : ''}`}
          >
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: '0 0',
                transition: isDragging ? 'none' : 'transform 0.1s ease-out',
              }}
              className="relative"
            >
              {layout.generationLevels.map((generation) => (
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
              ))}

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

              {layout.nodes.map((node) => {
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
                      onSelect={handleSelectPerson}
                      onAddRelative={onAddRelative}
                      onExploreRelationship={onExploreRelationship}
                      onEdit={onEditPerson}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
