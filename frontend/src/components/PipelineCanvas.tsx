/**
 * n8n-style live view of one investigation.
 *
 * Everything on the canvas comes from the incident record: agent events, tool
 * calls and LLM calls. Events often arrive in bursts, so they are played back a
 * few hundred milliseconds apart; finished runs can be replayed from the start.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useNodesState,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Activity,
  Boxes,
  BrainCircuit,
  Check,
  Cloud,
  Crosshair,
  Database,
  FileCheck2,
  FileText,
  GitBranch,
  History,
  Lightbulb,
  Maximize2,
  Minimize2,
  Radar,
  Repeat,
  RotateCcw,
  Scan,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Swords,
  Ticket,
  Waypoints,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { AgentEvent, IncidentRecord } from "../types";
import { isTerminal } from "../lib/report";

type State = "idle" | "running" | "done" | "skipped" | "failed";

interface Stage {
  id: string;
  agent: string;
  label: string;
  role: string;
  icon: LucideIcon;
}

const STAGES: Stage[] = [
  { id: "detect", agent: "DetectionAgent", label: "Detection", role: "Correlate abnormal signals", icon: Radar },
  { id: "investigate", agent: "InvestigationAgent", label: "Investigation", role: "Retrieve evidence, read-only", icon: Search },
  { id: "hypothesize", agent: "HypothesisGenerator", label: "Hypotheses", role: "Generate and rank causes", icon: Lightbulb },
  { id: "challenge", agent: "ChallengerAgent", label: "Challenger", role: "Seek counter-evidence", icon: Swords },
  { id: "verify", agent: "VerifierAgent", label: "Verifier", role: "Check claims against evidence", icon: ShieldCheck },
  { id: "diagnose", agent: "RCAAgent", label: "Diagnosis", role: "Synthesize the root cause", icon: Crosshair },
];

const TOOL_ICONS: Record<string, LucideIcon> = {
  query_logs: FileText,
  fetch_metrics: Activity,
  inspect_pipeline_metadata: Database,
  read_git_diff: GitBranch,
  fetch_config_history: Settings2,
  trace_lineage: Waypoints,
  check_cloud_status: Cloud,
  inspect_source_data: Database,
  inspect_tickets: Ticket,
  search_prior_incidents: History,
  search_evidence: Search,
  search_investigation_memory: BrainCircuit,
  inspect_k8s_telemetry: Boxes,
  analyze_k8s_config: Boxes,
};

const STEP_X = 254;
const NODE_W = 216;
const NODE_H = 112;
const TOOL_W = 112;
const xOf = (slot: number) => slot * STEP_X;

/* ------------------------------------------------------------------ nodes */

type StageData = {
  label: string;
  role: string;
  icon: LucideIcon;
  state: State;
  note: string;
  badge?: string;
  selected?: boolean;
  trigger?: boolean;
};

function StageNode({ data }: NodeProps<Node<StageData>>) {
  const Icon = data.icon;
  return (
    <div className="pc-node" data-state={data.state} data-selected={data.selected ? "true" : "false"} data-trigger={data.trigger ? "true" : "false"}>
      {!data.trigger && <Handle type="target" position={Position.Left} className="pc-port" />}
      <Handle type="source" position={Position.Right} className="pc-port" />
      <Handle type="source" id="bottom" position={Position.Bottom} className="pc-port pc-port-sub" />
      <Handle type="target" id="top" position={Position.Top} className="pc-port pc-port-sub" />
      <Handle type="source" id="loop-out" position={Position.Top} className="pc-port-hidden" />
      <Handle type="target" id="loop-in" position={Position.Top} className="pc-port-hidden" />

      <div className="pc-node-body">
        <span className="pc-icon">
          <Icon className="size-5" strokeWidth={1.6} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-semibold text-strong">{data.label}</span>
          <span className="block truncate text-[10.5px] text-mute-2">{data.role}</span>
        </span>
      </div>
      <div className="pc-node-foot">
        <span className="truncate">{data.note}</span>
        {data.badge && <span className="pc-badge">{data.badge}</span>}
      </div>
      {data.state === "done" && (
        <span className="pc-tick">
          <Check className="size-3" strokeWidth={3} />
        </span>
      )}
    </div>
  );
}

type ToolData = { label: string; icon: LucideIcon; count: number; evidence: number; state: "running" | "done" | "empty" | "failed" };

function ToolNode({ data }: NodeProps<Node<ToolData>>) {
  const Icon = data.icon;
  return (
    <div className="pc-tool" data-state={data.state}>
      <Handle type="target" id="top" position={Position.Top} className="pc-port-hidden" />
      <span className="pc-tool-orb">
        <Icon className="size-[18px]" strokeWidth={1.6} />
        {data.evidence > 0 && <span className="pc-tool-count">{data.evidence}</span>}
      </span>
      <span className="pc-tool-label">
        {data.label}
        {data.count > 1 && <span className="text-faint"> ×{data.count}</span>}
      </span>
    </div>
  );
}

type ModelData = { model: string; calls: number; active: boolean; last: string };

function ModelNode({ data }: NodeProps<Node<ModelData>>) {
  return (
    <div className="pc-model" data-active={data.active ? "true" : "false"}>
      <Handle type="source" id="bottom" position={Position.Bottom} className="pc-port-hidden" />
      <span className="pc-icon pc-icon-model">
        <Sparkles className="size-[18px]" strokeWidth={1.6} />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-mono text-[11.5px] font-semibold text-strong">{data.model}</span>
        <span className="block truncate text-[10.5px] text-mute-2">{data.last}</span>
      </span>
      <span className="pc-badge ml-auto">{data.calls}</span>
    </div>
  );
}

const nodeTypes = { stage: StageNode, tool: ToolNode, model: ModelNode };

/* ------------------------------------------------------------------ edges */

type FlowData = { state: "idle" | "active" | "done"; label?: string; dashed?: boolean; loop?: boolean };

function FlowEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<Edge<FlowData>>) {
  let path: string;
  let lx: number;
  let ly: number;
  if (data?.loop) {
    const top = Math.min(sourceY, targetY) - 92;
    path = `M ${sourceX} ${sourceY} C ${sourceX} ${top}, ${targetX} ${top}, ${targetX} ${targetY}`;
    lx = (sourceX + targetX) / 2;
    ly = top + 23;
  } else {
    [path, lx, ly] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  }
  const state = data?.state ?? "idle";
  return (
    <>
      <BaseEdge id={id} path={path} className={`pc-edge pc-edge-${state} ${data?.dashed ? "pc-edge-dashed" : ""}`} />
      {state === "active" &&
        [0, 1, 2].map((i) => (
          <circle key={i} r={data?.dashed ? 2.5 : 3.5} className="pc-particle">
            <animateMotion dur="1.2s" begin={`${i * 0.4}s`} repeatCount="indefinite" path={path} />
          </circle>
        ))}
      {data?.label && (
        <foreignObject x={lx - 60} y={ly - 12} width={120} height={24} className="pointer-events-none overflow-visible">
          <div className="flex justify-center">
            <span className="pc-edge-label">{data.label}</span>
          </div>
        </foreignObject>
      )}
    </>
  );
}

const edgeTypes = { flow: FlowEdge };

/* --------------------------------------------------------------- playback */

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Reveals events one at a time; speeds up when far behind. */
function usePlayback(incidentId: string, total: number, startAtEnd: boolean) {
  const [cursor, setCursor] = useState(() => (startAtEnd || reducedMotion() ? total : 0));
  const owner = useRef(incidentId);

  useEffect(() => {
    if (owner.current === incidentId) return;
    owner.current = incidentId;
    setCursor(startAtEnd ? total : 0);
  }, [incidentId, startAtEnd, total]);

  useEffect(() => {
    if (cursor >= total) return;
    if (reducedMotion()) {
      setCursor(total);
      return;
    }
    const behind = total - cursor;
    const delay = behind > 30 ? 130 : behind > 12 ? 260 : 460;
    const t = window.setTimeout(() => setCursor((c) => c + 1), delay);
    return () => window.clearTimeout(t);
  }, [cursor, total]);

  const replay = useCallback(() => setCursor(0), []);
  const skip = useCallback(() => setCursor(total), [total]);
  return { cursor: Math.min(cursor, total), replay, skip };
}

/* ----------------------------------------------------------------- canvas */

interface CanvasProps {
  incident: IncidentRecord;
  live: boolean;
  compact?: boolean;
  /** Set on the live run page: play from the start, and call this once playback reaches the end. */
  onFinished?: (incidentId: string) => void;
}

function Canvas({ incident, live, compact, onFinished }: CanvasProps) {
  const terminal = isTerminal(incident.status);
  const events = incident.events;
  const { cursor, replay, skip } = usePlayback(incident.incident_id, events.length, terminal && !live && !onFinished);
  const caughtUp = cursor >= events.length;
  const finished = terminal && caughtUp;

  const [selected, setSelected] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [full, setFull] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const flow = useReactFlow();

  const view = useMemo(() => {
    const shown = events.slice(0, cursor);
    const lastEvent: AgentEvent | undefined = shown[shown.length - 1];
    const now = caughtUp || !lastEvent ? Number.POSITIVE_INFINITY : Date.parse(lastEvent.timestamp);
    const tools = cursor === 0 ? [] : incident.tool_calls.filter((t) => Date.parse(t.timestamp) <= now);

    const seen = new Set(shown.map((e) => e.agent));
    let activeAgent = "";
    if (!finished) {
      for (let i = shown.length - 1; i >= 0; i--) {
        if (STAGES.some((s) => s.agent === shown[i].agent)) {
          activeAgent = shown[i].agent;
          break;
        }
      }
      if (caughtUp && !terminal && incident.current_agent) activeAgent = incident.current_agent;
    }
    const failed = finished && incident.status === "FAILED";
    const lastStageAgent = [...shown].reverse().find((e) => STAGES.some((s) => s.agent === e.agent))?.agent;

    const states = STAGES.map<State>((s) => {
      if (failed && s.agent === lastStageAgent) return "failed";
      if (s.agent === activeAgent) return "running";
      if (seen.has(s.agent)) return "done";
      return finished ? "skipped" : "idle";
    });

    const llm = shown.filter((e) => e.event_type === "LLM_CALL");
    const lastLlm = llm[llm.length - 1];
    const model = lastLlm?.message.match(/\(([^,()]+),/)?.[1] ?? "";
    const loops = shown.filter((e) => e.event_type === "LOOP_TRIGGERED").length;
    const evidenceShown = new Set(tools.flatMap((t) => t.evidence_ids_returned)).size;

    return { shown, lastEvent, tools, states, activeAgent, llm, lastLlm, model, loops, evidenceShown };
  }, [events, cursor, caughtUp, finished, terminal, incident]);

  const { nextNodes, edges } = useMemo(() => {
    const { states, tools, shown, activeAgent, llm, lastLlm, model, loops, evidenceShown, lastEvent } = view;
    const lastNote = (agent: string) => [...shown].reverse().find((e) => e.agent === agent)?.message ?? "";
    const hyps = cursor === 0 ? 0 : incident.hypotheses.length;
    const hasHyps = shown.some((e) => e.agent === "HypothesisGenerator");
    const refuted = incident.hypotheses.filter((h) => h.status === "REFUTED").length;

    const badge: Record<string, string | undefined> = {
      investigate: evidenceShown ? `${evidenceShown} evidence` : undefined,
      hypothesize: hasHyps && hyps ? `${hyps}` : undefined,
      challenge: states[3] === "done" && refuted ? `${refuted} refuted` : undefined,
      verify: loops ? `loop ${loops + 1}` : undefined,
      diagnose: finished && incident.rca ? `${Math.round(incident.rca.confidence * 100)}%` : undefined,
    };

    const nodes: Node[] = [
      {
        id: "signal",
        type: "stage",
        position: { x: xOf(0), y: 0 },
        width: NODE_W,
        height: NODE_H,
        data: {
          label: "Signal",
          role: incident.title,
          icon: Zap,
          state: "done",
          note: `${incident.correlated_alerts.length} alert(s)`,
          badge: incident.severity,
          trigger: true,
        },
      },
      ...STAGES.map((s, i) => ({
        id: s.id,
        type: "stage",
        position: { x: xOf(i + 1), y: 0 },
        width: NODE_W,
        height: NODE_H,
        data: {
          label: s.label,
          role: s.role,
          icon: s.icon,
          state: states[i],
          note: states[i] === "idle" ? "waiting" : states[i] === "skipped" ? "not needed" : lastNote(s.agent) || "working…",
          badge: badge[s.id],
          selected: selected === s.id,
        },
      })),
      {
        id: "report",
        type: "stage",
        position: { x: xOf(7), y: 0 },
        width: NODE_W,
        height: NODE_H,
        data: {
          label: "Report",
          role: "Waits for a human decision",
          icon: FileCheck2,
          state: finished ? (incident.status === "FAILED" ? "skipped" : "done") : "idle",
          note: finished ? incident.status.replace(/_/g, " ").toLowerCase() : "waiting",
        },
      },
    ];

    // Tool sub-nodes fan out under Investigation, one per distinct tool.
    const byTool = new Map<string, { count: number; evidence: Set<string>; failed: boolean; order: number }>();
    tools.forEach((t, order) => {
      const g = byTool.get(t.tool_name) ?? { count: 0, evidence: new Set<string>(), failed: false, order };
      g.count += 1;
      t.evidence_ids_returned.forEach((id) => g.evidence.add(id));
      g.failed ||= t.status === "ERROR" || t.status === "BLOCKED_WRITE";
      g.order = order;
      byTool.set(t.tool_name, g);
    });
    const names = [...byTool.keys()];
    const perRow = 5;
    const hub = xOf(2) + NODE_W / 2;
    const latestTool = tools[tools.length - 1]?.tool_name;
    names.forEach((name, i) => {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, names.length - row * perRow);
      const col = i - row * perRow;
      const g = byTool.get(name)!;
      const running = !finished && name === latestTool && activeAgent === "InvestigationAgent";
      nodes.push({
        id: `tool:${name}`,
        type: "tool",
        position: { x: hub + (col - (inRow - 1) / 2) * 128 - TOOL_W / 2, y: 218 + row * 118 },
        width: TOOL_W,
        height: 90,
        data: {
          label: name.replace(/_/g, " "),
          icon: TOOL_ICONS[name] ?? Wrench,
          count: g.count,
          evidence: g.evidence.size,
          state: running ? "running" : g.failed ? "failed" : g.evidence.size ? "done" : "empty",
        },
      });
    });

    const llmActive = !finished && lastEvent?.event_type === "LLM_CALL";
    const activeStageId = STAGES.find((s) => s.agent === activeAgent)?.id;
    if (model) {
      const at = STAGES.findIndex((s) => s.id === activeStageId);
      nodes.push({
        id: "model",
        type: "model",
        // The model node glides over whichever agent is talking to it.
        position: { x: xOf(at >= 0 ? at + 1 : 3.5), y: -156 },
        width: 250,
        height: 56,
        data: {
          model,
          calls: llm.length,
          active: llmActive,
          last: lastLlm?.message.replace(/\s*\(.*$/, "").replace(/^LLM /, "") ?? "",
        },
      });
    }

    const chain = ["signal", ...STAGES.map((s) => s.id), "report"];
    const stateOf = (id: string): State => (id === "signal" ? "done" : (nodes.find((n) => n.id === id)!.data as StageData).state);
    const edges: Edge<FlowData>[] = chain.slice(1).map((target, i) => {
      const source = chain[i];
      const t = stateOf(target);
      return {
        id: `${source}-${target}`,
        source,
        target,
        type: "flow",
        data: { state: t === "running" ? "active" : t === "done" || t === "failed" ? "done" : "idle" },
      };
    });
    edges.push({
      id: "loop",
      source: "verify",
      sourceHandle: "loop-out",
      target: "investigate",
      targetHandle: "loop-in",
      type: "flow",
      data: {
        loop: true,
        dashed: true,
        state: loops ? (activeAgent === "InvestigationAgent" ? "active" : "done") : "idle",
        label: loops ? `looped ×${loops}` : "loop if unsure",
      },
    });
    names.forEach((name) =>
      edges.push({
        id: `t-${name}`,
        source: "investigate",
        sourceHandle: "bottom",
        target: `tool:${name}`,
        targetHandle: "top",
        type: "flow",
        data: { dashed: true, state: !finished && name === latestTool && activeAgent === "InvestigationAgent" ? "active" : "done" },
      }),
    );
    if (model && activeStageId) {
      edges.push({
        id: "model-link",
        source: "model",
        sourceHandle: "bottom",
        target: activeStageId,
        targetHandle: "top",
        type: "flow",
        data: { dashed: true, state: llmActive ? "active" : "done" },
      });
    }
    return { nextNodes: nodes, edges };
  }, [view, cursor, finished, incident, selected]);

  // Keep xyflow's measured sizes while swapping in fresh data.
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  useEffect(() => {
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return nextNodes.map((n) => ({ ...old.get(n.id), ...n }));
    });
  }, [nextNodes, setNodes]);

  // Give the finished graph a moment on screen before handing over. Not while someone is inspecting a node.
  useEffect(() => {
    if (!onFinished || !finished || selected) return;
    const t = window.setTimeout(() => onFinished(incident.incident_id), 2200);
    return () => window.clearTimeout(t);
  }, [onFinished, finished, selected, incident.incident_id]);

  /* camera: follow the active agent, then pull back to show the whole run */
  const activeSlot = STAGES.findIndex((s) => s.agent === view.activeAgent) + 1;
  const toolRows = view.tools.length ? Math.ceil(new Set(view.tools.map((t) => t.tool_name)).size / 5) : 0;
  const fit = useCallback(
    () => flow.fitView({ padding: 0.07, duration: reducedMotion() ? 0 : 800, maxZoom: 1.1 }),
    [flow],
  );
  useEffect(() => {
    if (!follow || !nodes.length) return;
    const t = window.setTimeout(() => {
      if (finished || activeSlot <= 0) void fit();
      else {
        const narrow = (wrapRef.current?.clientWidth ?? 1200) < 700;
        // Keep the tool fan in frame while Investigation runs.
        const y = activeSlot === 2 && toolRows ? (toolRows > 1 ? 135 : 70) : 0;
        void flow.setCenter(xOf(activeSlot) + NODE_W / 2, y, { zoom: narrow ? 0.7 : activeSlot === 2 && toolRows > 1 ? 0.8 : 0.96, duration: reducedMotion() ? 0 : 700 });
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [follow, activeSlot, finished, toolRows, full, nodes.length > 0, flow, fit]);

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrapRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  const stage = STAGES.find((s) => s.id === selected);
  const stageEvents = stage ? view.shown.filter((e) => e.agent === stage.agent) : [];
  const progress = events.length ? Math.round((cursor / events.length) * 100) : 0;

  return (
    <div ref={wrapRef} className={`pc-wrap ${full ? "pc-full" : compact ? "h-[440px]" : "h-[560px]"}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, n) => setSelected(STAGES.some((s) => s.id === n.id) ? n.id : null)}
        onPaneClick={() => setSelected(null)}
        onMoveStart={(e) => e && setFollow(false)}
        nodesDraggable={false}
        nodesConnectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
        minZoom={0.3}
        maxZoom={1.5}
        fitView
        proOptions={{ hideAttribution: true }}
        aria-label="Investigation workflow"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--color-line-strong)" />
      </ReactFlow>

      {/* ticker */}
      <div className="pc-ticker" aria-live="polite">
        <span className={`size-1.5 shrink-0 rounded-full ${finished ? "bg-emerald-400" : "bg-accent animate-pulse"}`} />
        <span className="shrink-0 font-semibold text-strong">
          {finished ? "Run complete" : (view.lastEvent?.agent.replace(/Agent|Generator/, "") ?? "Starting")}
        </span>
        <span className="truncate text-mute">{view.lastEvent?.message ?? "Waiting for the first event…"}</span>
      </div>

      {/* toolbar */}
      <div className="pc-toolbar">
        {!caughtUp && terminal ? (
          <button type="button" onClick={skip} className="pc-btn">
            Skip
          </button>
        ) : null}
        {terminal && (
          <button type="button" onClick={() => { setFollow(true); replay(); }} className="pc-btn pc-btn-primary">
            <RotateCcw className="size-3.5" /> Replay
          </button>
        )}
        <button type="button" onClick={() => setFollow((v) => !v)} className="pc-btn" aria-pressed={follow} title="Follow the active agent">
          <BrainCircuit className="size-3.5" /> Follow
        </button>
        <button type="button" onClick={() => { setFollow(false); void fit(); }} className="pc-btn" title="Fit everything" aria-label="Fit everything">
          <Scan className="size-3.5" />
        </button>
        <button type="button" onClick={toggleFull} className="pc-btn" title={full ? "Exit full screen" : "Full screen"} aria-label={full ? "Exit full screen" : "Full screen"}>
          {full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </button>
      </div>

      {view.loops > 0 && (
        <div className="pc-loopflag">
          <Repeat className="size-3.5" /> Verification loop {view.loops + 1}
        </div>
      )}

      {/* inspector */}
      {stage && (
        <aside className="pc-inspector">
          <div className="flex items-center gap-2">
            <stage.icon className="size-4 text-accent" />
            <span className="text-[13px] font-semibold text-strong">{stage.label}</span>
            <button type="button" onClick={() => setSelected(null)} aria-label="Close details" className="ml-auto cursor-pointer text-mute hover:text-strong">
              <X className="size-4" />
            </button>
          </div>
          <ul className="mt-3 space-y-2 overflow-y-auto font-mono text-[11px] leading-relaxed">
            {stageEvents.length === 0 && <li className="text-mute-2">No activity yet.</li>}
            {stageEvents.map((e) => (
              <li key={e.event_id} className="border-b border-line-soft pb-2 last:border-0">
                <span className="text-faint">
                  {e.timestamp.slice(11, 19)} · {e.event_type}
                </span>
                <span className="block text-ink-2">{e.message}</span>
              </li>
            ))}
          </ul>
        </aside>
      )}

      <div className="pc-progress" style={{ transform: `scaleX(${finished ? 1 : progress / 100})` }} />
    </div>
  );
}

export function PipelineCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

export default PipelineCanvas;
