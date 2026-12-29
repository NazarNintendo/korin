import {
  Background,
  BaseEdge,
  ControlButton,
  Controls,
  getViewportForBounds,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type XYPosition,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk-api.js";
import elkWorkerUrl from "elkjs/lib/elk-worker.min.js?url";
import { Download, Home, Maximize, Minus, Plus } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  personLabel,
  personName,
  unionHasEnded,
  type Person,
  type TreeGraph,
  type View,
} from "../domain";
import { downloadTree } from "../export-tree";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  layoutGraph,
  type Layout,
  type LayoutInput,
} from "../layout";
import { useLocale } from "../locale";
import type { RelationshipRoute } from "../line-bridges";
import { junctionHandles } from "../parentage-layout";
import { usePersonPhoto } from "../person-photos";
import type { SurnameGroup } from "../surname-map";
import { PersonLifespan, PersonPortrait } from "./person-identity";
import { EndedUnionMark } from "./relationship-legend";
import { SurnameRegions } from "./surname-regions";
import { Button } from "./ui/button";

type Card = Node<
  {
    person: Person;
    focused: boolean;
    home: boolean;
    selected: boolean;
    surname?: SurnameGroup;
    surnameEmphasis?: "highlighted" | "dimmed";
    branch?: "open" | "closed" | "more";
    onSelect: (id: string) => void;
    onBranch: (id: string, open: boolean) => void;
  },
  "person"
>;

// The layout already knows the anchor locations. Supply them with every node
// update so React Flow can render the edges before observing the DOM again.
const cardHandles: NonNullable<Node["handles"]> = [
  { type: "target", position: Position.Top, x: CARD_WIDTH / 2, y: 0 },
  {
    type: "source",
    position: Position.Bottom,
    x: CARD_WIDTH / 2,
    y: CARD_HEIGHT,
  },
  {
    id: "left",
    type: "target",
    position: Position.Left,
    x: 0,
    y: CARD_HEIGHT / 2,
  },
  {
    id: "right",
    type: "source",
    position: Position.Right,
    x: CARD_WIDTH,
    y: CARD_HEIGHT / 2,
  },
];

function NodeHandles({ handles }: { handles: NonNullable<Node["handles"]> }) {
  return handles.map(({ id, position, type }) => (
    <Handle key={position} id={id} type={type} position={position} />
  ));
}

function PersonCard({ data }: NodeProps<Card>) {
  const { t } = useLocale();
  const {
    person,
    focused,
    home,
    selected,
    surname,
    surnameEmphasis,
    branch,
    onSelect,
    onBranch,
  } = data;
  const name = personLabel(person, t);
  const photo = usePersonPhoto(person.id);
  const branchLabel = {
    open: t(`Collapse branch for ${name}`, `Згорнути гілку особи «${name}»`),
    closed: t(
      `Expand branch for ${name} (collapsed)`,
      `Розгорнути гілку особи «${name}» (гілку згорнуто)`,
    ),
    more: t(
      `Show more relatives for ${name}`,
      `Є ще родичі особи «${name}». Показати`,
    ),
  };
  return (
    <div
      className="person-card"
      data-focus={focused}
      data-selected={selected}
      data-life={person.life_status}
      data-branch={branch}
      data-surname={surname?.key}
      data-surname-emphasis={surnameEmphasis}
      style={surname && ({ "--surname-color": surname.color } as CSSProperties)}
    >
      <NodeHandles handles={cardHandles} />
      <button
        type="button"
        className="person-hit nodrag nopan"
        aria-pressed={selected}
        onClick={() => onSelect(person.id)}
        title={name}
      >
        <PersonPortrait person={person} size={42} photo={photo?.src} />
        <span className="card-copy">
          <strong>{personName(person, t)}</strong>
          <small>
            <PersonLifespan person={person} />
          </small>
        </span>
        {home && (
          <span
            className="card-home"
            title={t("Home person", "Початкова особа")}
          >
            <Home size={13} aria-label={t("Home person", "Початкова особа")} />
          </span>
        )}
      </button>
      {branch && (
        <Button
          className="branch-toggle nodrag nopan"
          size="icon"
          variant="outline"
          aria-label={branchLabel[branch]}
          aria-expanded={branch === "open"}
          title={branchLabel[branch]}
          onClick={() => onBranch(person.id, branch === "open")}
        >
          {branch === "open" ? (
            <Minus aria-hidden="true" />
          ) : (
            <Plus aria-hidden="true" />
          )}
        </Button>
      )}
    </div>
  );
}

function Junction() {
  return (
    <div className="junction">
      <NodeHandles handles={junctionHandles} />
    </div>
  );
}

const nodeTypes = { person: PersonCard, junction: Junction };
const gridColor = "var(--grid)";
const minZoom = 0.16;
const fitPadding = {
  top: "30px",
  right: "30px",
  bottom: "80px",
  left: "66px",
} as const;

function cardBounds(points: XYPosition[]) {
  if (!points.length) return;
  const x = Math.min(...points.map((point) => point.x));
  const y = Math.min(...points.map((point) => point.y));
  return {
    x,
    y,
    width: Math.max(...points.map((point) => point.x)) - x + CARD_WIDTH,
    height: Math.max(...points.map((point) => point.y)) - y + CARD_HEIGHT,
  };
}

function RelationshipEdge({
  data,
  style,
}: EdgeProps<Edge<RelationshipRoute & { highlight?: string }>>) {
  return (
    <>
      <BaseEdge path={data?.path ?? ""} style={style} interactionWidth={0} />
      {data?.mark && data.ended && (
        <g transform={`translate(${data.mark.x} ${data.mark.y})`}>
          <EndedUnionMark />
        </g>
      )}
      {data?.highlight && (
        <path
          className="edge-highlight"
          d={data.path}
          stroke={`url(#${data.highlight})`}
          aria-hidden="true"
        />
      )}
    </>
  );
}

const edgeTypes = {
  parentage: RelationshipEdge,
  partnership: RelationshipEdge,
};

function EdgeHighlight({ id }: { id: string }) {
  const spacing = 420;
  const duration = 2550;
  const gradient = useRef<SVGLinearGradientElement>(null);
  useEffect(() => {
    const element = gradient.current;
    if (!element) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let start: number | undefined;
    let frame = 0;
    const sweep = (now: number) => {
      start ??= now;
      const offset = (spacing * ((now - start) % duration)) / duration;
      element.setAttribute("gradientTransform", `translate(0 ${offset})`);
      frame = requestAnimationFrame(sweep);
    };
    function updateMotion() {
      cancelAnimationFrame(frame);
      start = undefined;
      if (!motion.matches) frame = requestAnimationFrame(sweep);
    }
    updateMotion();
    motion.addEventListener("change", updateMotion);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", updateMotion);
    };
  }, []);

  return (
    <svg className="edge-highlight" width={0} height={0} aria-hidden="true">
      <defs>
        {/* The shared vertical sweep follows every routed stroke, including breaks at crossings. */}
        <linearGradient
          ref={gradient}
          id={id}
          gradientUnits="userSpaceOnUse"
          spreadMethod="repeat"
          x1={0}
          x2={0}
          y1={0}
          y2={spacing}
        >
          <stop offset="0" stopOpacity="0" />
          <stop offset="0.06" stopOpacity="0.16" />
          <stop offset="0.15" stopOpacity="0.5" />
          <stop offset="0.20" stopOpacity="0.96" />
          <stop offset="0.235" stopOpacity="0" />
          <stop offset="1" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

type GenerationRow = { index: number; center: number };

function GenerationGuides({ rows }: { rows: GenerationRow[] }) {
  const { t } = useLocale();
  const offsetY = useStore((state) => state.transform[1]);
  const zoom = useStore((state) => state.transform[2]);
  const height = useStore((state) => state.height);
  const inView = rows
    .map(({ index, center }) => ({ index, y: offsetY + center * zoom }))
    .filter(({ y }) => y >= 0 && y <= height);

  return (
    <>
      <div className="generation-guides" aria-hidden="true">
        {inView.map(({ index, y }) => (
          <span key={index} data-generation={index} style={{ top: y }} />
        ))}
      </div>
      <ol
        className="generation-index"
        aria-label={t("Generation rows", "Ряди поколінь")}
      >
        {inView.map(({ index, y }) => (
          <li
            key={index}
            data-generation={index}
            style={{ top: y }}
            title={
              index === 0
                ? t("Focused generation", "Поточне покоління")
                : undefined
            }
          >
            {index > 0 ? `+${index}` : index}
          </li>
        ))}
      </ol>
    </>
  );
}

function PositionView({
  fitKey,
  focus,
  locateId,
  layout,
  highlightedGroup,
  ready,
}: {
  fitKey: string;
  focus: string;
  locateId?: string;
  layout?: Layout;
  highlightedGroup?: SurnameGroup;
  ready: boolean;
}) {
  const { t } = useLocale();
  const {
    viewportInitialized,
    setViewport,
    setCenter,
    getZoom,
    zoomIn,
    zoomOut,
    getNodes,
    getNodesBounds,
  } = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const graphElement = useStore((state) => state.domNode);
  const atMaxZoom = useStore((state) => state.transform[2] >= state.maxZoom);
  const atMinZoom = useStore((state) => state.transform[2] <= state.minZoom);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const lastFit = useRef("");
  const lastLocate = useRef<string | undefined>(undefined);
  const lastSurname = useRef<string | undefined>(undefined);
  const fit = useCallback(() => {
    const bounds = cardBounds(Object.values(layout?.positions ?? {}));
    if (!bounds || !width || !height) return;
    const viewport = getViewportForBounds(
      bounds,
      width,
      height,
      minZoom,
      1,
      fitPadding,
    );
    void setViewport(
      { ...viewport, x: Math.round(viewport.x), y: Math.round(viewport.y) },
      { duration: 190 },
    );
  }, [layout, width, height, setViewport]);
  useEffect(() => {
    if (!highlightedGroup) lastSurname.current = undefined;
    if (!viewportInitialized || !layout || !ready || !width || !height) return;
    const frame = requestAnimationFrame(() => {
      if (highlightedGroup && lastSurname.current !== highlightedGroup.key) {
        const points = highlightedGroup.people
          .map((id) => layout.positions[id])
          .filter(Boolean);
        const bounds = cardBounds(points);
        if (bounds) {
          lastSurname.current = highlightedGroup.key;
          lastFit.current = fitKey;
          lastLocate.current = locateId;
          const viewport = getViewportForBounds(
            bounds,
            width,
            height,
            minZoom,
            getZoom(),
            fitPadding,
          );
          const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? 0
            : 240;
          if (
            bounds.width * viewport.zoom > width ||
            bounds.height * viewport.zoom > height
          ) {
            // For very scattered groups, avoid landing on empty space between cards.
            const x = bounds.x + (bounds.width - CARD_WIDTH) / 2;
            const y = bounds.y + (bounds.height - CARD_HEIGHT) / 2;
            const nearest = points.reduce((best, point) =>
              Math.hypot(point.x - x, point.y - y) <
              Math.hypot(best.x - x, best.y - y)
                ? point
                : best,
            );
            void setCenter(
              nearest.x + CARD_WIDTH / 2,
              nearest.y + CARD_HEIGHT / 2,
              { zoom: viewport.zoom, duration },
            );
          } else {
            void setViewport(viewport, { duration });
          }
          return;
        }
      }
      if (lastFit.current !== fitKey) {
        lastFit.current = fitKey;
        const point = layout.positions[focus];
        if (width < 560 && point) {
          void setCenter(point.x + CARD_WIDTH / 2, point.y + CARD_HEIGHT / 2, {
            zoom: 0.8,
            duration: 190,
          });
        } else {
          fit();
        }
      }
      if (locateId && lastLocate.current !== locateId) {
        const point = layout.positions[locateId];
        if (point) {
          lastLocate.current = locateId;
          void setCenter(point.x + CARD_WIDTH / 2, point.y + CARD_HEIGHT / 2, {
            zoom: Math.max(getZoom(), 0.74),
            duration: 240,
          });
        }
      }
      if (!locateId) lastLocate.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [
    fit,
    setCenter,
    setViewport,
    getZoom,
    viewportInitialized,
    fitKey,
    focus,
    locateId,
    layout,
    highlightedGroup,
    ready,
    width,
    height,
  ]);
  async function exportView() {
    const canvas = graphElement?.closest<HTMLElement>(".canvas");
    const nodes = getNodes();
    if (!canvas || !nodes.length || exporting) return;
    setExporting(true);
    setExportFailed(false);
    try {
      await downloadTree(canvas, getNodesBounds(nodes));
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  }
  const zoomInLabel = t("Zoom In", "Наблизити");
  const zoomOutLabel = t("Zoom Out", "Віддалити");
  const fitLabel = t("Fit view", "Умістити дерево");
  const downloadLabel = t("Download PNG", "Завантажити PNG");
  return (
    <>
      <Controls
        showZoom={false}
        showInteractive={false}
        showFitView={false}
        position="bottom-left"
      >
        <ControlButton
          onClick={() => void zoomIn()}
          disabled={atMaxZoom}
          aria-label={zoomInLabel}
          title={zoomInLabel}
        >
          <Plus />
        </ControlButton>
        <ControlButton
          onClick={() => void zoomOut()}
          disabled={atMinZoom}
          aria-label={zoomOutLabel}
          title={zoomOutLabel}
        >
          <Minus />
        </ControlButton>
        <ControlButton onClick={fit} aria-label={fitLabel} title={fitLabel}>
          <Maximize />
        </ControlButton>
        <ControlButton
          onClick={() => void exportView()}
          disabled={!ready || exporting}
          aria-label={downloadLabel}
          title={downloadLabel}
        >
          <Download />
        </ControlButton>
      </Controls>
      {exportFailed && (
        <p className="canvas-message" role="alert">
          {t(
            "The image could not be exported. Try again.",
            "Не вдалося зберегти зображення. Спробуйте ще раз.",
          )}
        </p>
      )}
    </>
  );
}

export function Tree({
  graph,
  focus,
  home,
  selected,
  view,
  blocked,
  locateId,
  focusVersion,
  loading,
  surnameMap,
  highlightedGroup,
  onSelect,
  onBranch,
}: {
  graph: TreeGraph;
  focus: string;
  home: string;
  selected: string;
  view: View;
  blocked: string[];
  locateId?: string;
  focusVersion: number;
  loading: boolean;
  surnameMap?: SurnameGroup[];
  highlightedGroup?: SurnameGroup;
  onSelect: Card["data"]["onSelect"];
  onBranch: Card["data"]["onBranch"];
}) {
  const { t } = useLocale();
  const highlightId = useId();
  const topology = JSON.stringify({
    people: graph.people.map(({ id }) => ({ id })),
    relationships: graph.relationships.map(
      ({ id, source, target, details }) => ({
        id,
        source,
        target,
        details: { type: details.type, kind: details.kind },
        ended: details.type === "partner" && unionHasEnded(details),
      }),
    ),
  });
  const [result, setResult] = useState<{
    topology: string;
    focus: string;
    layout?: Layout;
    error?: boolean;
  }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    const worker = new Worker(elkWorkerUrl, { name: "korin-elk" });
    const fail = () => {
      if (current)
        setResult({
          topology,
          focus,
          error: true,
        });
    };
    worker.addEventListener("error", fail);
    const elk = new ELK({
      workerFactory: () => worker,
      algorithms: ["layered"],
    });
    const input: LayoutInput = JSON.parse(topology);
    void layoutGraph(input, focus, elk)
      .then((layout) => {
        if (current) setResult({ topology, focus, layout });
      })
      .catch(fail);
    return () => {
      current = false;
      elk.terminateWorker();
    };
  }, [topology, focus, retry]);
  const layout = result?.focus === focus ? result.layout : undefined;
  const arranging = result?.topology !== topology || result?.focus !== focus;
  const rows = useMemo(() => {
    if (!layout) return [];
    const tops = [
      ...new Set(Object.values(layout.positions).map(({ y }) => y)),
    ].sort((a, b) => a - b);
    const focusIndex = tops.indexOf(layout.positions[focus]?.y ?? 0);
    return tops.map((y, index) => ({
      index: index - focusIndex,
      center: y + CARD_HEIGHT / 2,
    }));
  }, [layout, focus]);
  const hasParentage = layout?.edges.some((edge) => edge.type === "parentage");
  const nodes = useMemo(() => {
    if (!layout) return [];
    const surnames = new Map(
      surnameMap?.flatMap((group) =>
        group.people.map((id) => [id, group] as const),
      ),
    );
    const hidden = new Set(graph.more);
    const collapsible = new Set(graph.collapsible);
    const manuallyClosed = new Set(blocked);
    const cards = graph.people.flatMap<Card>((person) => {
      const position = layout.positions[person.id];
      if (!position) return [];
      const surname = surnames.get(person.id);
      const branch = manuallyClosed.has(person.id)
        ? "closed"
        : hidden.has(person.id)
          ? "more"
          : collapsible.has(person.id)
            ? "open"
            : undefined;
      return [
        {
          id: person.id,
          type: "person",
          position,
          width: CARD_WIDTH,
          height: CARD_HEIGHT,
          handles: cardHandles,
          focusable: false,
          selectable: false,
          style: { pointerEvents: "auto" },
          data: {
            person,
            focused: person.id === focus,
            selected: person.id === selected,
            home: person.id === home,
            surname,
            surnameEmphasis:
              highlightedGroup &&
              (surname?.key === highlightedGroup.key
                ? "highlighted"
                : "dimmed"),
            branch,
            onSelect,
            onBranch,
          },
        },
      ];
    });
    return [...cards, ...layout.junctions];
  }, [
    layout,
    graph,
    blocked,
    selected,
    focus,
    home,
    onSelect,
    onBranch,
    surnameMap,
    highlightedGroup,
  ]);
  const edges = useMemo(
    () =>
      (layout?.edges ?? []).map((edge) => ({
        ...edge,
        data: edge.data && {
          ...edge.data,
          highlight:
            edge.type === "parentage" && !edge.data.adoptive
              ? highlightId
              : undefined,
        },
        ariaLabel:
          edge.type === "parentage"
            ? edge.data?.adoptive
              ? t("Adoptive parentage", "Усиновлення")
              : t("Parentage", "Батьківство")
            : [
                edge.data?.marriage
                  ? t("Marriage", "Шлюб")
                  : t("Partnership", "Партнерство"),
                edge.data?.ended ? t("Ended union", "Завершений союз") : "",
              ]
                .filter(Boolean)
                .join(" · "),
      })),
    [layout, t, highlightId],
  );
  if (!arranging && result?.error)
    return (
      <div className="canvas-message" role="alert">
        {t("The tree layout could not load.", "Не вдалося побудувати дерево.")}
        <Button
          variant="outline"
          onClick={() => setRetry((attempt) => attempt + 1)}
        >
          {t("Retry layout", "Побудувати ще раз")}
        </Button>
      </div>
    );
  return (
    <ReactFlowProvider>
      <ReactFlow
        colorMode="dark"
        nodes={nodes}
        edges={edges}
        edgeTypes={edgeTypes}
        nodeTypes={nodeTypes}
        minZoom={minZoom}
        maxZoom={2.4}
        nodesConnectable={false}
        nodesDraggable={false}
        elementsSelectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        connectionLineStyle={{ display: "none" }}
        proOptions={{ hideAttribution: true }}
        aria-label={t("Interactive family tree", "Інтерактивне родинне дерево")}
        ariaLabelConfig={{
          "controls.ariaLabel": t("Controls", "Керування деревом"),
          "node.a11yDescription.default": t(
            "Use the arrow keys to move the node.",
            "Використовуйте клавіші зі стрілками, щоб перемістити вузол.",
          ),
          "node.a11yDescription.keyboardDisabled": t(
            "Press enter or space to select a node.",
            "Натисніть Enter або пробіл, щоб вибрати вузол.",
          ),
          "edge.a11yDescription.default": t(
            "Press enter or space to select an edge.",
            "Натисніть Enter або пробіл, щоб вибрати зв’язок.",
          ),
        }}
      >
        <Background
          color={gridColor}
          style={{ fill: gridColor }}
          gap={19}
          size={1}
        />
        {layout && surnameMap && (
          <SurnameRegions
            groups={surnameMap}
            positions={layout.positions}
            highlightedSurname={highlightedGroup?.key}
          />
        )}
        {rows.length > 0 && <GenerationGuides rows={rows} />}
        {hasParentage && <EdgeHighlight id={highlightId} />}
        <PositionView
          fitKey={`${focus}:${view}:${focusVersion}:${surnameMap !== undefined}`}
          focus={focus}
          locateId={locateId}
          layout={layout}
          highlightedGroup={highlightedGroup}
          ready={!arranging && !loading}
        />
      </ReactFlow>
      {arranging && !layout && (
        <div className="canvas-message" role="status">
          {t("Arranging tree…", "Побудова дерева…")}
        </div>
      )}
    </ReactFlowProvider>
  );
}
