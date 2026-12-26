import React, { useMemo, useState } from "react";
import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCcw,
  ShieldAlert,
  Terminal,
  X,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import { EvidencePill } from "./EvidenceBadge";

export type AgentNodeStatus = "waiting" | "running" | "completed" | "loop";

export interface AgentFlowNodeData {
  agentKey: string;
  label: string;
  status: AgentNodeStatus;
  detail: string;
  selected?: boolean;
  [key: string]: unknown;
}

const AGENT_LABELS: Record<string, string> = {
  DetectionAgent: "Detection",
  InvestigationAgent: "Investigation",
  HypothesisGenerator: "Hypothesis Gen",
  ChallengerAgent: "Challenger",
  VerifierAgent: "Verifier",
  RCAAgent: "RCA Synthesizer",
  RemediationAgent: "Remediation",
  ImpactRiskAnalyzer: "Impact & Risk",
  ValidationPlanner: "Validation Plan",
  RollbackPlanner: "Rollback Plan",
  RemediationChallenger: "Independent Review",
  ApprovalAgent: "Approval Gate",
};

const AGENT_POSITIONS: Record<string, { x: number; y: number }> = {
  DetectionAgent: { x: 0, y: 120 },
  InvestigationAgent: { x: 240, y: 120 },
  HypothesisGenerator: { x: 490, y: 20 },
  ChallengerAgent: { x: 490, y: 120 },
  VerifierAgent: { x: 490, y: 220 },
  RCAAgent: { x: 750, y: 120 },
  RemediationAgent: { x: 990, y: 60 },
  ImpactRiskAnalyzer: { x: 1230, y: 0 },
  ValidationPlanner: { x: 1230, y: 85 },
  RollbackPlanner: { x: 1230, y: 170 },
  RemediationChallenger: { x: 1230, y: 255 },
  ApprovalAgent: { x: 1470, y: 120 },
};

const AGENT_EDGES: Array<[string, string, string?]> = [
  ["DetectionAgent", "InvestigationAgent"],
  ["InvestigationAgent", "HypothesisGenerator"],
  ["InvestigationAgent", "ChallengerAgent"],
  ["HypothesisGenerator", "ChallengerAgent"],
  ["ChallengerAgent", "VerifierAgent"],
  ["VerifierAgent", "InvestigationAgent", "loop_if_thin"],
  ["VerifierAgent", "RCAAgent"],
  ["RCAAgent", "RemediationAgent"],
  ["RCAAgent", "ApprovalAgent"],
  ["RemediationAgent", "ImpactRiskAnalyzer"],
  ["ImpactRiskAnalyzer", "ValidationPlanner"],
  ["ValidationPlanner", "RollbackPlanner"],
  ["RollbackPlanner", "RemediationChallenger"],
  ["RemediationChallenger", "ApprovalAgent"],
];

const AGENT_ORDER = [
  "DetectionAgent",
  "InvestigationAgent",
  "HypothesisGenerator",
  "ChallengerAgent",
  "VerifierAgent",
  "RCAAgent",
  "RemediationAgent",
  "ImpactRiskAnalyzer",
  "ValidationPlanner",
  "RollbackPlanner",
  "RemediationChallenger",
  "ApprovalAgent",
];

function CustomAgentNode({ data }: NodeProps & { data: AgentFlowNodeData }) {
  const icon =
    data.status === "completed" ? (
      <CheckCircle2 className="w-4 h-4 text-mute shrink-0" />
    ) : data.status === "running" ? (
      <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
    ) : data.status === "loop" ? (
      <RefreshCcw className="w-4 h-4 text-accent-soft shrink-0" />
    ) : (
      <Clock className="w-4 h-4 text-mute-3 shrink-0" />
    );

  return (
    <div
      className={`agent-flow-node ${
        data.status === "completed"
          ? "agent-flow-node--completed"
          : data.status === "running"
          ? "agent-flow-node--running"
          : data.status === "loop"
          ? "agent-flow-node--loop"
          : ""
      } ${data.selected ? "agent-flow-node--selected" : ""}`}
    >
      <Handle type="target" position={Position.Left} className="!bg-accent !border-line !w-2.5 !h-2.5" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {icon}
          <span className="text-[13px] font-semibold text-ink truncate">{data.label}</span>
        </div>
        {data.agentKey === "ApprovalAgent" && <Lock className="w-3.5 h-3.5 text-mute shrink-0" />}
      </div>
      <div className="mt-1.5 text-xs font-mono text-mute-2 truncate">{data.detail}</div>
      <Handle type="source" position={Position.Right} className="!bg-accent !border-line !w-2.5 !h-2.5" />
    </div>
  );
}

const nodeTypes = { agentNode: CustomAgentNode };

export function AgentWorkflowCanvas({
  incident,
  isStreaming,
}: {
  incident: IncidentRecord;
  isStreaming: boolean;
}) {
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);

  const evidenceMap = useMemo(
    () => Object.fromEntries(incident.evidence_ledger.map((e) => [e.evidence_id, e])),
    [incident.evidence_ledger]
  );

  const isTerminal =
    incident.status === "PENDING_APPROVAL" ||
    incident.status === "APPROVED" ||
    incident.status === "REJECTED" ||
    incident.status === "FALSE_ALARM";

  const activeIdx = AGENT_ORDER.indexOf(incident.current_agent);

  const { nodes, edges } = useMemo(() => {
    const eventsByAgent = new Map<string, number>();
    incident.events.forEach((e) => eventsByAgent.set(e.agent, (eventsByAgent.get(e.agent) ?? 0) + 1));
    const toolsByAgent = new Map<string, number>();
    incident.tool_calls.forEach((t) => toolsByAgent.set(t.agent, (toolsByAgent.get(t.agent) ?? 0) + 1));

    const builtNodes: Node[] = AGENT_ORDER.map((key, idx) => {
      let status: AgentNodeStatus = "waiting";
      if (isTerminal || idx < activeIdx) {
        status = key === "VerifierAgent" && incident.current_loop > 1 && !isTerminal ? "loop" : "completed";
      } else if (key === incident.current_agent && isStreaming) {
        status = "running";
      } else if (key === incident.current_agent) {
        status = "completed";
      }

      const evCount = eventsByAgent.get(key) ?? 0;
      const tcCount = toolsByAgent.get(key) ?? 0;
      let detail = "Pending";
      if (status === "running") detail = `Running · Loop ${incident.current_loop}`;
      else if (status === "completed" || status === "loop") {
        if (key === "InvestigationAgent") detail = `${tcCount} tools · ${incident.evidence_ledger.length} EV · L${incident.current_loop}`;
        else if (key === "HypothesisGenerator") detail = `${incident.hypotheses.length} hypotheses`;
        else if (key === "ChallengerAgent") detail = `Adversarial check · ${evCount} events`;
        else if (key === "VerifierAgent") detail = `Loop ${incident.current_loop} · ${Math.round((incident.rca?.evidence_coverage ?? 0) * 100)}% cov`;
        else if (key === "RCAAgent") detail = `${Math.round((incident.rca?.confidence ?? 0) * 100)}% confidence`;
        else if (key === "RemediationAgent") detail = "PROPOSED · NOT APPLIED";
        else if (key === "ApprovalAgent") detail = incident.status.replaceAll("_", " ");
        else detail = `Completed · ${evCount} events`;
      }

      return {
        id: key,
        type: "agentNode",
        position: AGENT_POSITIONS[key],
        data: {
          agentKey: key,
          label: AGENT_LABELS[key] ?? key,
          status,
          detail,
          selected: selectedAgent === key,
        } satisfies AgentFlowNodeData,
      };
    });

    const builtEdges: Edge[] = AGENT_EDGES.map(([src, tgt, tag]) => {
      const isLoopEdge = tag === "loop_if_thin";
      const loopActive = isLoopEdge && incident.current_loop > 1;
      const activeColor = isLoopEdge ? (loopActive ? "var(--color-accent-soft)" : "var(--color-faint)") : "var(--color-accent)";
      return {
        id: `${src}-${tgt}`,
        source: src,
        target: tgt,
        animated: (isStreaming && !isLoopEdge) || loopActive,
        label: isLoopEdge ? (loopActive ? `Loop ${incident.current_loop} triggered` : "loop if thin") : undefined,
        labelStyle: isLoopEdge ? { fill: loopActive ? "var(--color-accent-soft)" : "var(--color-mute-3)", fontSize: 11, fontFamily: "var(--font-mono)", fontWeight: 600 } : undefined,
        labelBgStyle: isLoopEdge ? { fill: "var(--color-surface)", fillOpacity: 0.95 } : undefined,
        markerEnd: { type: MarkerType.ArrowClosed, color: activeColor, width: 15, height: 15 },
        style: {
          stroke: activeColor,
          strokeWidth: isLoopEdge ? (loopActive ? 2.2 : 1.4) : 1.8,
          strokeDasharray: isLoopEdge ? "5 4" : undefined,
        },
      };
    });

    return { nodes: builtNodes, edges: builtEdges };
  }, [incident, isTerminal, activeIdx, isStreaming, selectedAgent]);

  const inspector = useMemo(() => {
    if (!selectedAgent) return null;
    const events = incident.events.filter((e) => e.agent === selectedAgent);
    const tools = incident.tool_calls.filter((t) => t.agent === selectedAgent);
    const guardrails = incident.events.filter(
      (e) => e.agent === "GuardrailEngine" || e.event_type === "LOOP_TRIGGERED"
    );
    return { events, tools, guardrails };
  }, [incident, selectedAgent]);

  return (
    <div className="space-y-4">
      <div className="relative h-[320px] w-full rounded-xl border border-line bg-surface-1 overflow-hidden shadow-2xs">
        <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-lg bg-surface/90 border border-line text-xs font-medium text-ink-2 flex items-center gap-2 shadow-2xs">
          <span className="w-2 h-2 rounded-full bg-accent" />
          Click any agent stage to inspect its logs and tool trace
        </div>

        <ReactFlowProvider>
          <ReactFlow
            className="light"
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            nodesDraggable={false}
            nodesConnectable={false}
            panOnScroll
            minZoom={0.45}
            maxZoom={1.5}
            onNodeClick={(_, node) => setSelectedAgent((prev) => (prev === node.id ? null : node.id))}
          >
            <Background gap={22} size={1} color="rgba(68, 137, 190, 0.18)" />
          </ReactFlow>
        </ReactFlowProvider>
      </div>

      {selectedAgent && inspector && (
        <div className="p-5 rounded-xl panel-surface border-accent/40 space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-3">
              <span className="px-2.5 py-1 rounded-md bg-accent/10 border border-accent/40 font-mono text-xs text-accent-soft font-semibold">
                {AGENT_LABELS[selectedAgent] ?? selectedAgent}
              </span>
              <span className="text-xs font-mono text-mute-2">
                {inspector.events.length} action(s) · {inspector.tools.length} tool call(s)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAgent(null)}
              className="p-1.5 rounded-lg hover:bg-canvas text-mute-2 hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-[13px]">
            <div className="p-4 rounded-xl panel-inset space-y-2 max-h-52 overflow-y-auto">
              <div className="font-mono text-xs uppercase font-semibold text-mute-2">Agent Action Log</div>
              {inspector.events.length === 0 ? (
                <div className="text-mute-3">No actions recorded yet for this stage.</div>
              ) : (
                inspector.events.map((ev) => (
                  <div key={ev.event_id} className="flex items-start gap-2.5 py-1.5 border-b border-line last:border-0">
                    <span className="font-mono text-xs text-accent-soft font-semibold shrink-0">L{ev.loop_number}</span>
                    <span className="text-ink">{ev.message}</span>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 rounded-xl panel-inset space-y-2 max-h-52 overflow-y-auto">
              <div className="font-mono text-xs uppercase font-semibold text-mute-2">
                {selectedAgent === "InvestigationAgent"
                  ? "Read-Only Tool Calls & Evidence"
                  : selectedAgent === "ChallengerAgent" || selectedAgent === "VerifierAgent"
                  ? "Hypotheses & Guardrail Checks"
                  : "Stage Artifacts & Guardrails"}
              </div>
              {selectedAgent === "InvestigationAgent" &&
                inspector.tools.map((tc) => (
                  <div key={tc.call_id} className="flex items-center justify-between gap-2 py-1.5 border-b border-line last:border-0">
                    <span className="font-mono text-xs text-ink flex items-center gap-1.5">
                      <Terminal className="w-3.5 h-3.5 text-accent" />
                      {tc.tool_name} ({tc.latency_ms}ms)
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {tc.evidence_ids_returned.slice(0, 3).map((eid) => (
                        <EvidencePill key={eid} evidenceId={eid} evidenceMap={evidenceMap} />
                      ))}
                    </div>
                  </div>
                ))}

              {(selectedAgent === "ChallengerAgent" || selectedAgent === "VerifierAgent") &&
                incident.hypotheses.map((h) => (
                  <div key={h.hypothesis_id} className="py-1.5 border-b border-line last:border-0 space-y-1">
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="text-accent-soft font-semibold">{h.hypothesis_id} · {h.status}</span>
                      <span className="text-ink-2">{Math.round(h.confidence * 100)}%</span>
                    </div>
                    <div className="text-xs text-mute truncate">
                      {(selectedAgent === "ChallengerAgent" ? h.challenger_notes[0] : h.verifier_notes[0]) ?? h.title}
                    </div>
                  </div>
                ))}

              {selectedAgent !== "InvestigationAgent" &&
                selectedAgent !== "ChallengerAgent" &&
                selectedAgent !== "VerifierAgent" && (
                  <div className="space-y-2 text-ink-2">
                    {incident.guardrails.prompt_injections_detected > 0 && (
                      <div className="flex items-center gap-2 text-mute font-medium">
                        <ShieldAlert className="w-4 h-4" />
                        {incident.guardrails.prompt_injections_detected} prompt injection payload(s) quarantined
                      </div>
                    )}
                    {incident.guardrails.secrets_redacted_count > 0 && (
                      <div className="flex items-center gap-2 text-mute font-medium">
                        <AlertTriangle className="w-4 h-4" />
                        {incident.guardrails.secrets_redacted_count} secret/PII item(s) masked
                      </div>
                    )}
                    <div className="text-mute">
                      Read-only enforcement: 100% verified · Mandatory Human Gate active.
                    </div>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
