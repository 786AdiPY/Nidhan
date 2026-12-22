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
  ROOT_CAUSE: { color: "#DC2626", label: "ROOT CAUSE", cls: "causal-node-root" },
  INTERMEDIATE: { color: "#D97706", label: "INTERMEDIATE", cls: "causal-node-intermediate" },
  SYMPTOM: { color: "#4489BE", label: "ALERT SYMPTOM", cls: "causal-node-symptom" },
  AFFECTED_DOWNSTREAM: { color: "#2C4A8F", label: "BLAST RADIUS", cls: "causal-node-downstream" },
  UPSTREAM_CONTEXT: { color: "#526580", label: "UPSTREAM", cls: "causal-node-downstream" },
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
      <Handle type="target" position={targetPos} className="!bg-[#4489BE] !border-white !w-2.5 !h-2.5" />
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider" style={{ color: meta.color }}>
          {isRoot ? <AlertTriangle className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
          {meta.label}
        </span>
        <span className="px-2 py-0.5 rounded text-[10px] font-mono border border-[#D5E0EB] bg-white text-[#475569] uppercase">
          {node.component_type}
        </span>
      </div>
      <div className="text-[13px] font-semibold text-[#162544] leading-snug">{node.label}</div>
      <div className="mt-2 flex items-center justify-between text-xs font-mono text-[#526580]">
        <span>{node.evidence_ids.length} EV link(s)</span>
        <span className="font-semibold" style={{ color: meta.color }}>{node.status}</span>
      </div>
      <Handle type="source" position={sourcePos} className="!bg-[#4489BE] !border-white !w-2.5 !h-2.5" />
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
      labelStyle: { fill: "#2C4A8F", fontSize: 11, fontFamily: "JetBrains Mono, monospace", fontWeight: 600 },
      labelBgStyle: { fill: "#FFFFFF", fillOpacity: 0.96, stroke: "#D5E0EB", strokeWidth: 1, rx: 5, ry: 5 },
      labelBgPadding: [8, 4],
      markerEnd: { type: MarkerType.ArrowClosed, color: "#4489BE", width: 16, height: 16 },
      style: { stroke: "#4489BE", strokeWidth: 2 },
    }));

    return layoutDagre(rawNodes, rawEdges, direction);
  }, [causalNodes, causalEdges, direction]);

  return (
    <div className="relative h-[460px] w-full rounded-xl border border-[#D5E0EB] bg-[#FAFAF4] overflow-hidden flex flex-col">
      {/* Clean Graph Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E2E8F0] bg-white z-10">
        <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
          {(["ROOT_CAUSE", "INTERMEDIATE", "SYMPTOM", "AFFECTED_DOWNSTREAM"] as const).map((r) => (
            <span key={r} className="inline-flex items-center gap-1.5 text-[#334155] font-medium">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ROLE_META[r].color }} />
              {ROLE_META[r].label}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowList((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#D5E0EB] text-xs font-medium text-[#162544] flex items-center gap-1.5 cursor-pointer"
          >
            <List className="w-3.5 h-3.5 text-[#4489BE]" />
            Nodes
          </button>
          <button
            type="button"
            onClick={() => setDirection((d) => (d === "LR" ? "TB" : "LR"))}
            className="px-2.5 py-1 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#D5E0EB] text-xs font-medium text-[#162544] cursor-pointer"
          >
            Layout: {direction === "LR" ? "Horizontal (LR)" : "Vertical (TB)"}
          </button>
          <button
            type="button"
            onClick={() => zoomIn()}
            className="p-1.5 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#D5E0EB] text-[#162544] cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomOut()}
            className="p-1.5 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#D5E0EB] text-[#162544] cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitView({ padding: 0.22 })}
            className="p-1.5 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#D5E0EB] text-[#162544] cursor-pointer"
            title="Fit View"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex min-h-0 relative">
        {showList && (
          <aside className="hidden md:flex w-56 shrink-0 border-r border-[#E2E8F0] bg-white flex-col p-3.5 overflow-y-auto space-y-2 z-10">
            <div className="text-[11px] font-mono uppercase font-semibold tracking-wider text-[#526580]">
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
                  className={`w-full text-left p-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                    isSel
                      ? "bg-[#84D8EB]/30 border-[#4489BE] text-[#162544]"
                      : "bg-[#FAFBF5] border-[#DCE5EE] text-[#334155] hover:bg-[#F0F0E1]"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold" style={{ color: meta.color }}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
                    {meta.label}
                  </div>
                  <div className="font-semibold truncate mt-1 text-[#162544]">{n.label}</div>
                </button>
              );
            })}
          </aside>
        )}

        <div className="flex-1 h-full relative">
          <ReactFlow
            className="light"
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
            <Background gap={22} size={1} color="rgba(68, 137, 190, 0.18)" />
          </ReactFlow>
        </div>

        {/* Docked Evidence Inspector Panel */}
        {selected && (
          <aside className="w-72 shrink-0 border-l border-[#E2E8F0] bg-white p-4 flex flex-col justify-between gap-3 overflow-y-auto text-[13px] z-10">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold" style={{ color: ROLE_META[selected.role]?.color }}>
                  <GitBranch className="w-3.5 h-3.5" />
                  {ROLE_META[selected.role]?.label}
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="p-1 rounded-lg hover:bg-[#F0F0E1] text-[#526580] hover:text-[#162544] cursor-pointer"
                  aria-label="Close inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="font-mono font-bold text-[#162544] text-sm break-words">{selected.label}</div>
              <div className="px-2.5 py-1.5 rounded-lg bg-[#F7F8F0] border border-[#DCE5EE] font-mono text-xs text-[#475569]">
                type: {selected.component_type} · status: {selected.status}
              </div>
              <p className="text-[13px] text-[#334155] leading-relaxed">
                {selected.details}
                {selected.timestamp ? ` · @ ${selected.timestamp}` : ""}
              </p>
            </div>
            <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
              <div className="font-mono text-xs uppercase font-semibold text-[#526580]">Linked Evidence</div>
              <div className="flex flex-wrap gap-1.5">
                {selected.evidence_ids.length ? (
                  selected.evidence_ids.map((eid) => (
                    <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                  ))
                ) : (
                  <span className="text-xs font-mono text-[#64748B]">Topology dependency node</span>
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
      <div className="p-6 text-center text-sm text-[#526580] rounded-xl panel-inset">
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
