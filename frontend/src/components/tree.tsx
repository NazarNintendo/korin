import {
  Background,
  ControlButton,
  Controls,
  getViewportForBounds,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import ELK from "elkjs/lib/elk-api.js";
import elkWorkerUrl from "elkjs/lib/elk-worker.min.js?url";
import { ChevronDown, ChevronRight, Home, Maximize } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  initials,
  lifeLabel,
  personName,
  type Graph,
  type Person,
  type View,
} from "../domain";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  layoutGraph,
  type Layout,
  type LayoutInput,
} from "../layout";
import { Button } from "./ui/button";

type Card = Node<
  {
    person: Person;
    focused: boolean;
    home: boolean;
    selected: boolean;
    branch?: "open" | "closed" | "more";
    onSelect: (id: string) => void;
    onBranch: (id: string, branch: "open" | "closed" | "more") => void;
  },
  "person"
>;

function PersonCard({ data }: NodeProps<Card>) {
  const { person, focused, home, selected, branch, onSelect, onBranch } = data;
  return (
    <div className="person-card" data-focus={focused} data-selected={selected}>
      <Handle type="target" position={Position.Top} />
      <Handle type="source" position={Position.Bottom} />
      <Handle type="target" id="left" position={Position.Left} />
      <Handle type="source" id="right" position={Position.Right} />
      <button
        type="button"
        className="person-hit nodrag nopan"
        aria-pressed={selected}
        onClick={() => onSelect(person.id)}
        title={personName(person)}
      >
        <span className="initials">{initials(person)}</span>
        <span className="card-copy">
          <strong>{personName(person)}</strong>
          <small>{lifeLabel(person)}</small>
        </span>
        {home && (
          <span className="card-home" title="Home person">
            <Home size={13} aria-label="Home person" />
          </span>
        )}
      </button>
      {branch && (
        <Button
          className="branch-toggle nodrag nopan"
          size="icon"
          variant="outline"
          aria-label={`${branch === "open" ? "Collapse" : "Expand"} branch for ${personName(person)}`}
          onClick={() => onBranch(person.id, branch)}
        >
          {branch === "open" ? <ChevronDown /> : <ChevronRight />}
        </Button>
      )}
    </div>
  );
}

function Junction() {
  return (
    <div className="junction">
      <Handle type="target" position={Position.Top} />
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { person: PersonCard, junction: Junction };

function PositionView({
  fitKey,
  focus,
  locateId,
  layout,
  ready,
}: {
  fitKey: string;
  focus: string;
  locateId?: string;
  layout?: Layout;
  ready: boolean;
}) {
  const { viewportInitialized, setViewport, setCenter, getZoom } =
    useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const lastFit = useRef("");
  const lastLocate = useRef<string | undefined>(undefined);
  const fit = useCallback(() => {
    const points = Object.values(layout?.positions ?? {});
    if (!points.length || !width || !height) return;
    const x = Math.min(...points.map((point) => point.x));
    const y = Math.min(...points.map((point) => point.y));
    const bounds = {
      x,
      y,
      width: Math.max(...points.map((point) => point.x)) - x + CARD_WIDTH,
      height: Math.max(...points.map((point) => point.y)) - y + CARD_HEIGHT,
    };
    void setViewport(
      getViewportForBounds(bounds, width, height, 0.16, 1, 0.23),
      { duration: 190 },
    );
  }, [layout, width, height, setViewport]);
  useEffect(() => {
    if (!viewportInitialized || !layout || !ready || !width || !height) return;
    const frame = requestAnimationFrame(() => {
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
    getZoom,
    viewportInitialized,
    fitKey,
    focus,
    locateId,
    layout,
    ready,
    width,
    height,
  ]);
  return (
    <Controls
      showInteractive={false}
      showFitView={false}
      position="bottom-left"
    >
      <ControlButton onClick={fit} aria-label="Fit view" title="Fit view">
        <Maximize />
      </ControlButton>
    </Controls>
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
  onSelect,
  onBranch,
}: {
  graph: Graph;
  focus: string;
  home: string;
  selected: string;
  view: View;
  blocked: string[];
  locateId?: string;
  focusVersion: number;
  loading: boolean;
  onSelect: Card["data"]["onSelect"];
  onBranch: Card["data"]["onBranch"];
}) {
  const topology = JSON.stringify({
    people: graph.people.map(({ id }) => ({ id })),
    relationships: graph.relationships.map(
      ({ id, source, target, details }) => ({
        id,
        source,
        target,
        details: { type: details.type },
      }),
    ),
  });
  const [result, setResult] = useState<{
    topology: string;
    focus: string;
    layout?: Layout;
    error?: string;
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
          error: "The tree layout could not load.",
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
  const nodes = useMemo(() => {
    if (!layout) return [];
    const visible = new Set<string>();
    graph.relationships.forEach((edge) => {
      if (view !== "ancestors") visible.add(edge.source);
      if (view !== "descendants") visible.add(edge.target);
    });
    const cards = graph.people.flatMap<Card>((person) => {
      const position = layout.positions[person.id];
      if (!position) return [];
      const branch = blocked.includes(person.id)
        ? "closed"
        : graph.more.includes(person.id)
          ? "more"
          : visible.has(person.id)
            ? "open"
            : undefined;
      return [
        {
          id: person.id,
          type: "person",
          position,
          width: CARD_WIDTH,
          height: CARD_HEIGHT,
          focusable: false,
          selectable: false,
          style: { pointerEvents: "auto" },
          data: {
            person,
            focused: person.id === focus,
            selected: person.id === selected,
            home: person.id === home,
            branch,
            onSelect,
            onBranch,
          },
        },
      ];
    });
    return [...cards, ...layout.junctions];
  }, [layout, graph, blocked, selected, focus, home, view, onSelect, onBranch]);
  if (!arranging && result?.error)
    return (
      <div className="canvas-message" role="alert">
        {result.error}
        <Button
          variant="outline"
          onClick={() => setRetry((attempt) => attempt + 1)}
        >
          Retry layout
        </Button>
      </div>
    );
  return (
    <ReactFlowProvider>
      <ReactFlow
        nodes={nodes}
        edges={layout?.edges ?? []}
        nodeTypes={nodeTypes}
        minZoom={0.16}
        maxZoom={2.4}
        nodesConnectable={false}
        nodesDraggable={false}
        elementsSelectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        connectionLineStyle={{ display: "none" }}
        proOptions={{ hideAttribution: true }}
        aria-label="Interactive family tree"
      >
        <Background color="#d6cdb8" gap={19} size={1} />
        <PositionView
          fitKey={`${focus}:${view}:${focusVersion}`}
          focus={focus}
          locateId={locateId}
          layout={layout}
          ready={!arranging && !loading}
        />
      </ReactFlow>
      {arranging && !layout && (
        <div className="canvas-message" role="status">
          Arranging tree…
        </div>
      )}
    </ReactFlowProvider>
  );
}
