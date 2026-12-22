import React, { useMemo, useState } from "react";
import { GitBranch, Info, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import type { CausalEdge, CausalNode, EvidenceItem } from "../types";
import { EvidencePill } from "./EvidenceBadge";

const ROLE_ORDER: Record<CausalNode["role"], number> = {
  UPSTREAM_CONTEXT: 0,
  ROOT_CAUSE: 1,
  INTERMEDIATE: 2,
  SYMPTOM: 3,
  AFFECTED_DOWNSTREAM: 4,
};

const ROLE_STYLE: Record<CausalNode["role"], { color: string; bg: string; badge: string; text: string }> = {
  ROOT_CAUSE: {
    color: "#F43F5E",
    bg: "rgba(244, 63, 94, 0.14)",
    badge: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    text: "ROOT CAUSE",
  },
  INTERMEDIATE: {
    color: "#F59E0B",
    bg: "rgba(245, 158, 11, 0.12)",
    badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    text: "INTERMEDIATE",
  },
  SYMPTOM: {
    color: "#06B6D4",
    bg: "rgba(6, 182, 212, 0.14)",
    badge: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    text: "ALERT SYMPTOM",
  },
  AFFECTED_DOWNSTREAM: {
    color: "#8B5CF6",
    bg: "rgba(139, 92, 246, 0.12)",
    badge: "bg-violet-500/20 text-violet-300 border-violet-500/40",
    text: "BLAST RADIUS",
  },
  UPSTREAM_CONTEXT: {
    color: "#64748B",
    bg: "rgba(100, 116, 139, 0.12)",
    badge: "bg-slate-500/20 text-slate-300 border-slate-500/40",
    text: "UPSTREAM",
  },
};

export function CausalGraphSvg({
  nodes,
  edges,
  evidenceMap,
}: {
  nodes: CausalNode[];
  edges: CausalEdge[];
  evidenceMap: Record<string, EvidenceItem>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(
    nodes.find((n) => n.role === "ROOT_CAUSE")?.node_id ?? nodes[0]?.node_id ?? null
  );
  const [zoom, setZoom] = useState<number>(1);

  const layout = useMemo(() => {
    const columns = new Map<number, CausalNode[]>();
    nodes.forEach((n) => {
      const col = ROLE_ORDER[n.role] ?? 2;
      const list = columns.get(col) ?? [];
      list.push(n);
      columns.set(col, list);
    });
    const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);
    const colIndexMap = new Map<number, number>();
    sortedCols.forEach((c, idx) => colIndexMap.set(c, idx));

    const nodeW = 228;
    const nodeH = 92;
    const gapX = 96;
    const gapY = 36;
    const padX = 32;
    const padY = 32;

    const maxRows = Math.max(1, ...Array.from(columns.values()).map((l) => l.length));
    const width = Math.max(760, sortedCols.length * (nodeW + gapX) - gapX + padX * 2);
    const height = Math.max(250, maxRows * (nodeH + gapY) - gapY + padY * 2);

    const pos = new Map<string, { x: number; y: number; node: CausalNode }>();
    sortedCols.forEach((colKey) => {
      const list = columns.get(colKey) ?? [];
      const colIdx = colIndexMap.get(colKey) ?? 0;
      const x = padX + colIdx * (nodeW + gapX);
      const totalColHeight = list.length * nodeH + (list.length - 1) * gapY;
      const startY = (height - totalColHeight) / 2;
      list.forEach((node, rowIdx) => {
        pos.set(node.node_id, {
          x,
          y: startY + rowIdx * (nodeH + gapY),
          node,
        });
      });
    });

    return { pos, nodeW, nodeH, width, height };
  }, [nodes]);

  const selectedNode = nodes.find((n) => n.node_id === selectedId) ?? nodes[0];

  const connectedNodeIds = useMemo(() => {
    if (!selectedNode) return new Set<string>();
    const set = new Set<string>([selectedNode.node_id]);
    edges.forEach((e) => {
      if (e.source === selectedNode.node_id) set.add(e.target);
      if (e.target === selectedNode.node_id) set.add(e.source);
    });
    return set;
  }, [edges, selectedNode]);

  if (!nodes.length) {
    return (
      <div className="p-6 text-center text-sm text-slate-400 rounded-xl panel-inset">
        No dependency topology available for this incident.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Legend & Zoom Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          {(["ROOT_CAUSE", "INTERMEDIATE", "SYMPTOM", "AFFECTED_DOWNSTREAM"] as const).map((role) => (
            <span key={role} className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ROLE_STYLE[role].color }} />
              {ROLE_STYLE[role].text}
            </span>
          ))}
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070B13] border border-white/[0.08] text-xs font-mono">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            className="p-1 rounded hover:bg-white/[0.06] text-slate-400 hover:text-white cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="px-2 text-[11px] text-slate-300">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.45, Number((z + 0.15).toFixed(2))))}
            className="p-1 rounded hover:bg-white/[0.06] text-slate-400 hover:text-white cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-1 rounded hover:bg-white/[0.06] text-slate-400 hover:text-white cursor-pointer"
            title="Reset zoom"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#060911] dot-grid p-3">
        <svg
          width={layout.width * zoom}
          height={layout.height * zoom}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="mx-auto select-none transition-all duration-150"
        >
          <defs>
            <marker id="causal-arrow-active" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#38BDF8" />
            </marker>
            <marker id="causal-arrow-dim" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#334155" />
            </marker>
            <filter id="root-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="#F43F5E" floodOpacity="0.28" />
            </filter>
          </defs>

          {edges.map((edge, idx) => {
            const src = layout.pos.get(edge.source);
            const dst = layout.pos.get(edge.target);
            if (!src || !dst) return null;
            const x1 = src.x + layout.nodeW;
            const y1 = src.y + layout.nodeH / 2;
            const x2 = dst.x;
            const y2 = dst.y + layout.nodeH / 2;
            const mx = (x1 + x2) / 2;
            const pathD = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2 - 4} ${y2}`;
            const isHighlighted =
              !selectedNode || edge.source === selectedNode.node_id || edge.target === selectedNode.node_id;

            return (
              <g key={`${edge.source}-${edge.target}-${idx}`} opacity={isHighlighted ? 1 : 0.25}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={isHighlighted ? "#38BDF8" : "#334155"}
                  strokeOpacity={isHighlighted ? 0.65 : 0.4}
                  strokeWidth={isHighlighted ? 2.2 : 1.4}
                  strokeDasharray="6 4"
                  className={isHighlighted ? "animate-dash-flow" : ""}
                  markerEnd={isHighlighted ? "url(#causal-arrow-active)" : "url(#causal-arrow-dim)"}
                />
                <rect
                  x={mx - 50}
                  y={(y1 + y2) / 2 - 11}
                  width={100}
                  height={20}
                  rx={6}
                  fill="#0B111E"
                  stroke={isHighlighted ? "#1E3A5F" : "#1E293B"}
                />
                <text
                  x={mx}
                  y={(y1 + y2) / 2 + 2}
                  textAnchor="middle"
                  fill={isHighlighted ? "#BAE6FD" : "#64748B"}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {edge.relationship.slice(0, 14)}
                </text>
              </g>
            );
          })}

          {Array.from(layout.pos.values()).map(({ x, y, node }) => {
            const style = ROLE_STYLE[node.role] ?? ROLE_STYLE.INTERMEDIATE;
            const isSelected = selectedNode?.node_id === node.node_id;
            const isNeighbor = connectedNodeIds.has(node.node_id);

            return (
              <g
                key={node.node_id}
                transform={`translate(${x}, ${y})`}
                onClick={() => setSelectedId(node.node_id)}
                className="cursor-pointer transition-opacity"
                opacity={isNeighbor ? 1 : 0.45}
                filter={node.role === "ROOT_CAUSE" ? "url(#root-glow)" : undefined}
              >
                <title>{`${node.label} (${style.text}) — ${node.details}`}</title>
                <rect
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx={12}
                  fill={isSelected ? style.bg : "#0C121E"}
                  stroke={style.color}
                  strokeWidth={isSelected ? 2 : 1.1}
                  strokeOpacity={isSelected ? 1 : 0.55}
                />
                {/* Left role accent bar */}
                <rect x={0} y={10} width={4} height={layout.nodeH - 20} rx={2} fill={style.color} />

                <text
                  x={14}
                  y={22}
                  fill={style.color}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {style.text}
                </text>
                <rect
                  x={layout.nodeW - 66}
                  y={10}
                  width={56}
                  height={16}
                  rx={4}
                  fill="rgba(255,255,255,0.05)"
                />
                <text
                  x={layout.nodeW - 38}
                  y={21}
                  textAnchor="middle"
                  fill="#94A3B8"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.component_type.slice(0, 9)}
                </text>

                <text
                  x={14}
                  y={47}
                  fill="#F8FAFC"
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="Inter, sans-serif"
                >
                  {node.label.length > 25 ? `${node.label.slice(0, 23)}..` : node.label}
                </text>

                <text
                  x={14}
                  y={70}
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.evidence_ids.length} EV link(s) · {node.status}
                </text>
                <circle cx={layout.nodeW - 14} cy={66} r={3.5} fill={style.color} />
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <div className="p-4 rounded-xl panel-inset flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <GitBranch className="w-4 h-4 text-cyan-400" />
              <span className="font-mono text-sm font-semibold text-white">{selectedNode.label}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono border ${
                  ROLE_STYLE[selectedNode.role]?.badge ?? ""
                }`}
              >
                {ROLE_STYLE[selectedNode.role]?.text ?? selectedNode.role}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-white/[0.05] text-slate-300">
                {selectedNode.component_type}
              </span>
            </div>
            <p className="text-xs text-slate-300 flex items-start gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <span>
                {selectedNode.details}
                {selectedNode.timestamp ? ` · Observed @ ${selectedNode.timestamp}` : ""}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {selectedNode.evidence_ids.length ? (
              selectedNode.evidence_ids.map((eid) => (
                <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
              ))
            ) : (
              <span className="text-xs text-slate-500 font-mono">Topology dependency node</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
