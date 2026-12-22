import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Archive,
  ArrowRight,
  CheckSquare,
  FlaskConical,
  GitBranch,
  Inbox,
  LayoutDashboard,
  Plug,
  Plus,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import type { ExperienceMode, OpsPageId } from "./SidebarNav";
import { SeverityBadge } from "./EvidenceBadge";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  badge?: React.ReactNode;
  action: () => void;
}

export function CommandPalette({
  open,
  onClose,
  incidents,
  onNavigate,
  onSelectIncident,
  onOpenIngest,
}: {
  open: boolean;
  onClose: () => void;
  incidents: IncidentRecord[];
  onNavigate: (mode: ExperienceMode, page?: OpsPageId) => void;
  onSelectIncident: (id: string, page: OpsPageId) => void;
  onOpenIngest: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      {
        id: "act-ingest",
        group: "Quick Actions",
        label: "Ingest Abnormal Signal or Bundle",
        sublabel: "Launch 8-agent live investigation",
        icon: <Plus className="w-4 h-4 text-cyan-400" />,
        action: () => {
          onClose();
          onOpenIngest();
        },
      },
      {
        id: "mode-product",
        group: "Experiences",
        label: "Product Overview",
        sublabel: "Architecture, 8 agents, signature capabilities & guardrails",
        icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
        action: () => {
          onNavigate("product_overview");
          onClose();
        },
      },
      {
        id: "mode-testing",
        group: "Experiences",
        label: "Testing & Evaluation Workspace",
        sublabel: "Run curated bundles, upload JSON, compare ground truth",
        icon: <FlaskConical className="w-4 h-4 text-violet-400" />,
        action: () => {
          onNavigate("testing");
          onClose();
        },
      },
      {
        id: "ops-overview",
        group: "Agent Ops Pages",
        label: "Overview",
        sublabel: "KPIs, severity distribution, live queue",
        icon: <LayoutDashboard className="w-4 h-4 text-cyan-300" />,
        action: () => {
          onNavigate("agent_ops", "overview");
          onClose();
        },
      },
      {
        id: "ops-inbox",
        group: "Agent Ops Pages",
        label: "Incident Inbox",
        sublabel: "Correlated alerts, failure class & triage",
        icon: <Inbox className="w-4 h-4 text-cyan-300" />,
        action: () => {
          onNavigate("agent_ops", "inbox");
          onClose();
        },
      },
      {
        id: "ops-inv",
        group: "Agent Ops Pages",
        label: "Investigation",
        sublabel: "Live event feed, tool calls, EV-* ledger & Time Machine",
        icon: <Activity className="w-4 h-4 text-cyan-300" />,
        action: () => {
          onNavigate("agent_ops", "investigation");
          onClose();
        },
      },
      {
        id: "ops-rca",
        group: "Agent Ops Pages",
        label: "RCA Workspace",
        sublabel: "Causal Intelligence Graph, Adversarial RCA & uncertainty",
        icon: <GitBranch className="w-4 h-4 text-violet-300" />,
        action: () => {
          onNavigate("agent_ops", "rca");
          onClose();
        },
      },
      {
        id: "ops-rem",
        group: "Agent Ops Pages",
        label: "Remediation",
        sublabel: "Non-applied diff, risks, validation & rollback plan",
        icon: <Wrench className="w-4 h-4 text-amber-300" />,
        action: () => {
          onNavigate("agent_ops", "remediation");
          onClose();
        },
      },
      {
        id: "ops-app",
        group: "Agent Ops Pages",
        label: "Approval Centre",
        sublabel: "Human-in-the-loop gate & JSON package export",
        icon: <CheckSquare className="w-4 h-4 text-emerald-300" />,
        action: () => {
          onNavigate("agent_ops", "approval");
          onClose();
        },
      },
      {
        id: "ops-hist",
        group: "Platform & Governance",
        label: "Incident History",
        icon: <Archive className="w-4 h-4 text-slate-300" />,
        action: () => {
          onNavigate("agent_ops", "history");
          onClose();
        },
      },
      {
        id: "ops-conn",
        group: "Platform & Governance",
        label: "Connectors",
        icon: <Plug className="w-4 h-4 text-slate-300" />,
        action: () => {
          onNavigate("agent_ops", "connectors");
          onClose();
        },
      },
      {
        id: "ops-audit",
        group: "Platform & Governance",
        label: "Audit Log",
        icon: <ScrollText className="w-4 h-4 text-slate-300" />,
        action: () => {
          onNavigate("agent_ops", "audit");
          onClose();
        },
      },
      {
        id: "ops-cfg",
        group: "Platform & Governance",
        label: "Configure",
        icon: <Settings className="w-4 h-4 text-slate-300" />,
        action: () => {
          onNavigate("agent_ops", "configure");
          onClose();
        },
      },
    ];

    const incItems: CommandItem[] = incidents.map((inc) => ({
      id: `inc-${inc.incident_id}`,
      group: "Active Incidents",
      label: `${inc.incident_id} — ${inc.title}`,
      sublabel: `${inc.failure_class_name} · ${inc.first_affected_component}`,
      icon: <Activity className="w-4 h-4 text-rose-400" />,
      badge: <SeverityBadge severity={inc.severity} />,
      action: () => {
        onSelectIncident(inc.incident_id, "rca");
        onClose();
      },
    }));

    const all = [...incItems, ...base];
    const q = query.toLowerCase().trim();
    if (!q) return all;
    return all.filter((i) => `${i.label} ${i.sublabel ?? ""} ${i.group}`.toLowerCase().includes(q));
  }, [incidents, query, onClose, onNavigate, onOpenIngest, onSelectIncident]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && items[activeIdx]) {
        e.preventDefault();
        items[activeIdx].action();
      } else if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, items, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#0D1320] border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 bg-[#090E18]">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to incident, Ops view, capability, or action..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">No matching commands or incidents.</div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.action}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    selected ? "bg-cyan-500/15 border border-cyan-500/35" : "border border-transparent hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-1.5 rounded-lg bg-[#070B12] border border-white/10 shrink-0">{item.icon}</div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">{item.label}</div>
                      {item.sublabel && <div className="text-[11px] text-slate-400 truncate">{item.sublabel}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge}
                    <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">{item.group}</span>
                    {selected && <ArrowRight className="w-3.5 h-3.5 text-cyan-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-[#080C15] flex items-center justify-between text-[11px] font-mono text-slate-500">
          <span>↑↓ Navigate · ↵ Open · Esc Close</span>
          <span>SHAASTRA 2027 Command Palette</span>
        </div>
      </div>
    </div>
  );
}
