import React, { useMemo, useState } from "react";
import { GitBranch, Info } from "lucide-react";
import type { CausalEdge, CausalNode, EvidenceItem } from "../types";
import { EvidencePill } from "./EvidenceBadge";

const ROLE_ORDER: Record<CausalNode["role"], number> = {
  UPSTREAM_CONTEXT: 0,
  ROOT_CAUSE: 1,
  INTERMEDIATE: 2,
  SYMPTOM: 3,
  AFFECTED_DOWNSTREAM: 4,
};

const ROLE_STYLE: Record<CausalNode["role"], { border: string; bg: string; badge: string; text: string }> = {
  ROOT_CAUSE: {
    border: "#F43F5E",
    bg: "rgba(244, 63, 94, 0.12)",
    badge: "bg-rose-500/20 text-rose-300 border-rose-500/40",
    text: "ROOT CAUSE",
  },
  INTERMEDIATE: {
    border: "#F59E0B",
    bg: "rgba(245, 158, 11, 0.12)",
    badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    text: "INTERMEDIATE",
  },
  SYMPTOM: {
    border: "#06B6D4",
    bg: "rgba(6, 182, 212, 0.12)",
    badge: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    text: "ALERT SYMPTOM",
  },
  AFFECTED_DOWNSTREAM: {
    border: "#8B5CF6",
    bg: "rgba(139, 92, 246, 0.12)",
    badge: "bg-violet-500/20 text-violet-300 border-violet-500/40",
    text: "BLAST RADIUS",
  },
  UPSTREAM_CONTEXT: {
    border: "#64748B",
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

    const nodeW = 210;
    const nodeH = 78;
    const gapX = 92;
    const gapY = 34;
    const padX = 28;
    const padY = 28;

    const maxRows = Math.max(1, ...Array.from(columns.values()).map((l) => l.length));
    const width = Math.max(760, sortedCols.length * (nodeW + gapX) - gapX + padX * 2);
    const height = Math.max(240, maxRows * (nodeH + gapY) - gapY + padY * 2);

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

  if (!nodes.length) {
    return (
      <div className="p-6 text-center text-sm text-slate-400 border border-slate-800 rounded-xl bg-[#0B111D]">
        No dependency topology available for this incident.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#070B12] p-3">
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="mx-auto select-none"
        >
          <defs>
            <marker
              id="causal-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#38BDF8" />
            </marker>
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
            return (
              <g key={`${edge.source}-${edge.target}-${idx}`}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="#38BDF8"
                  strokeOpacity={0.55}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  markerEnd="url(#causal-arrow)"
                />
                <rect
                  x={mx - 48}
                  y={(y1 + y2) / 2 - 11}
                  width={96}
                  height={18}
                  rx={4}
                  fill="#0F1623"
                  stroke="#1E293B"
                />
                <text
                  x={mx}
                  y={(y1 + y2) / 2 + 1}
                  textAnchor="middle"
                  fill="#94A3B8"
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
            return (
              <g
                key={node.node_id}
                transform={`translate(${x}, ${y})`}
                onClick={() => setSelectedId(node.node_id)}
                className="cursor-pointer"
              >
                <rect
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx={10}
                  fill={isSelected ? style.bg : "#0F1623"}
                  stroke={style.border}
                  strokeWidth={isSelected ? 2.2 : 1.2}
                />
                <text
                  x={12}
                  y={22}
                  fill={style.border}
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {style.text}
                </text>
                <text
                  x={12}
                  y={43}
                  fill="#F1F5F9"
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="Inter, sans-serif"
                >
                  {node.label.length > 24 ? `${node.label.slice(0, 22)}..` : node.label}
                </text>
                <text
                  x={12}
                  y={62}
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.evidence_ids.length} evidence link(s) · {node.status}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <div className="p-4 rounded-xl border border-slate-800 bg-[#0B111D] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-cyan-400" />
              <span className="font-mono text-sm font-semibold text-slate-100">{selectedNode.label}</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                  ROLE_STYLE[selectedNode.role]?.badge ?? ""
                }`}
              >
                {ROLE_STYLE[selectedNode.role]?.text ?? selectedNode.role}
              </span>
            </div>
            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-500" />
              {selectedNode.details} {selectedNode.timestamp ? `(${selectedNode.timestamp})` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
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
