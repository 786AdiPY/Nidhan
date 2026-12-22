import React, { useMemo, useState } from "react";
import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import { AlertTriangle, Check, GitBranch, List, Maximize2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { CausalEdge, CausalNode, EvidenceItem } from "../types";
import { EvidencePill } from "./EvidenceBadge";

const ROLE_META: Record<CausalNode["role"], { color: string; label: string; cls: string }> = {
  ROOT_CAUSE: { color: "#f43f5e", label: "ROOT CAUSE", cls: "causal-node-root" },
  INTERMEDIATE: { color: "#f59e0b", label: "INTERMEDIATE", cls: "causal-node-intermediate" },
  SYMPTOM: { color: "#06b6d4", label: "ALERT SYMPTOM", cls: "causal-node-symptom" },
  AFFECTED_DOWNSTREAM: { color: "#8b5cf6", label: "BLAST RADIUS", cls: "causal-node-downstream" },
  UPSTREAM_CONTEXT: { color: "#64748b", label: "UPSTREAM", cls: "causal-node-downstream" },
};

function CausalCustomNode({
  data,
}: NodeProps & {
  data: {
    node: CausalNode;
    direction: "LR" | "TB";
  };
}) {
  const { node, direction } = data;
  const meta = ROLE_META[node.role] ?? ROLE_META.INTERMEDIATE;
  const targetPos = direction === "LR" ? Position.Left : Position.Top;
  const sourcePos = direction === "LR" ? Position.Right : Position.Bottom;
  const isRoot = node.role === "ROOT_CAUSE";

  return (
    <div className={meta.cls}>
      <Handle type="target" position={targetPos} className="!bg-cyan-400 !border-[#060911] !w-2 !h-2" />
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider" style={{ color: meta.color }}>
          {isRoot ? <AlertTriangle className="w-3 h-3" /> : <Check className="w-3 h-3" />}
          {meta.label}
        </span>
        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono border border-white/15 bg-white/[0.05] text-slate-300 uppercase">
          {node.component_type}
        </span>
      </div>
      <div className="text-xs font-semibold text-white leading-snug">{node.label}</div>
      <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
        <span>{node.evidence_ids.length} EV link(s)</span>
        <span style={{ color: meta.color }}>{node.status}</span>
      </div>
      <Handle type="source" position={sourcePos} className="!bg-cyan-400 !border-[#060911] !w-2 !h-2" />
    </div>
  );
}

const causalNodeTypes = { causalCustom: CausalCustomNode };

function layoutDagre(nodes: Node[], edges: Edge[], direction: "LR" | "TB") {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: 55, ranksep: 95 });

  nodes.forEach((n) => g.setNode(n.id, { width: 280, height: 102 }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);

  const positioned = nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: { x: pos.x - 140, y: pos.y - 51 },
    };
  });

  return { nodes: positioned, edges };
}

function CausalCanvasInner({
  causalNodes,
  causalEdges,
  evidenceMap,
}: {
  causalNodes: CausalNode[];
  causalEdges: CausalEdge[];
  evidenceMap: Record<string, EvidenceItem>;
}) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const [direction, setDirection] = useState<"LR" | "TB">("LR");
  const [showList, setShowList] = useState(true);
  const [selected, setSelected] = useState<CausalNode | null>(
    causalNodes.find((n) => n.role === "ROOT_CAUSE") ?? causalNodes[0] ?? null
  );

  const { nodes, edges } = useMemo(() => {
    const rawNodes: Node[] = causalNodes.map((n) => ({
      id: n.node_id,
      type: "causalCustom",
      position: { x: 0, y: 0 },
      data: { node: n, direction },
    }));

    const rawEdges: Edge[] = causalEdges.map((e, idx) => ({
      id: `ce-${e.source}-${e.target}-${idx}`,
      source: e.source,
      target: e.target,
      label: e.relationship,
      animated: true,
      labelStyle: { fill: "#bae6fd", fontSize: 10, fontFamily: "JetBrains Mono, monospace", fontWeight: 600 },
      labelBgStyle: { fill: "#0a111f", fillOpacity: 0.92, rx: 4, ry: 4 },
      labelBgPadding: [6, 3],
      markerEnd: { type: MarkerType.ArrowClosed, color: "#38bdf8", width: 15, height: 15 },
      style: { stroke: "#38bdf8", strokeWidth: 1.8 },
    }));

    return layoutDagre(rawNodes, rawEdges, direction);
  }, [causalNodes, causalEdges, direction]);

  return (
    <div className="relative h-[460px] w-full rounded-xl border border-white/[0.08] bg-[#060911] overflow-hidden flex flex-col">
      {/* Floating Anveshi-style Graph Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.07] bg-[#0A101D]/95 z-10">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          {(["ROOT_CAUSE", "INTERMEDIATE", "SYMPTOM", "AFFECTED_DOWNSTREAM"] as const).map((r) => (
            <span key={r} className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ROLE_META[r].color }} />
              {ROLE_META[r].label}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowList((v) => !v)}
            className="px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <List className="w-3 h-3 text-cyan-400" />
            Nodes
          </button>
          <button
            type="button"
            onClick={() => setDirection((d) => (d === "LR" ? "TB" : "LR"))}
            className="px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-mono text-slate-200 cursor-pointer"
          >
            Layout: {direction === "LR" ? "Horizontal (LR)" : "Vertical (TB)"}
          </button>
          <button
            type="button"
            onClick={() => zoomIn()}
            className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomOut()}
            className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitView({ padding: 0.22 })}
            className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 cursor-pointer"
            title="Fit View"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex min-h-0 relative">
        {showList && (
          <aside className="hidden md:flex w-56 shrink-0 border-r border-white/[0.07] bg-[#080C16]/95 flex-col p-3 overflow-y-auto space-y-2 z-10">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Causal Topology ({causalNodes.length})
            </div>
            {causalNodes.map((n) => {
              const meta = ROLE_META[n.role] ?? ROLE_META.INTERMEDIATE;
              const isSel = selected?.node_id === n.node_id;
              return (
                <button
                  key={n.node_id}
                  type="button"
                  onClick={() => setSelected(n)}
                  className={`w-full text-left p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                    isSel
                      ? "bg-cyan-500/15 border-cyan-400/40 text-white"
                      : "bg-white/[0.02] border-white/[0.05] text-slate-300 hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-mono text-[9px]" style={{ color: meta.color }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
                    {meta.label}
                  </div>
                  <div className="font-medium truncate mt-0.5">{n.label}</div>
                </button>
              );
            })}
          </aside>
        )}

        <div className="flex-1 h-full relative">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={causalNodeTypes}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.35}
            maxZoom={1.7}
            onNodeClick={(_, rfNode) => {
              const found = causalNodes.find((c) => c.node_id === rfNode.id);
              if (found) setSelected(found);
            }}
          >
            <Background gap={22} size={1} color="rgba(148,163,184,0.12)" />
          </ReactFlow>
        </div>

        {/* Docked Evidence Inspector Panel (zero node overlap) */}
        {selected && (
          <aside className="w-72 shrink-0 border-l border-white/[0.07] bg-[#090E1B]/95 p-4 flex flex-col justify-between gap-3 overflow-y-auto text-xs z-10">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold" style={{ color: ROLE_META[selected.role]?.color }}>
                  <GitBranch className="w-3.5 h-3.5" />
                  {ROLE_META[selected.role]?.label}
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Close inspector"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="font-mono font-semibold text-white text-sm break-words">{selected.label}</div>
              <div className="px-2 py-1 rounded bg-white/[0.04] border border-white/[0.06] font-mono text-[10px] text-slate-400">
                type: {selected.component_type} · status: {selected.status}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {selected.details}
                {selected.timestamp ? ` · @ ${selected.timestamp}` : ""}
              </p>
            </div>
            <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
              <div className="font-mono text-[10px] uppercase text-slate-500">Linked Evidence</div>
              <div className="flex flex-wrap gap-1.5">
                {selected.evidence_ids.length ? (
                  selected.evidence_ids.map((eid) => (
                    <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                  ))
                ) : (
                  <span className="text-[10px] font-mono text-slate-500">Topology dependency node</span>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export function CausalGraphSvg({
  nodes,
  edges,
  evidenceMap,
}: {
  nodes: CausalNode[];
  edges: CausalEdge[];
  evidenceMap: Record<string, EvidenceItem>;
}) {
  if (!nodes.length) {
    return (
      <div className="p-6 text-center text-sm text-slate-400 rounded-xl panel-inset">
        No dependency topology available for this incident.
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <CausalCanvasInner causalNodes={nodes} causalEdges={edges} evidenceMap={evidenceMap} />
    </ReactFlowProvider>
  );
}
