import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Archive,
  ArrowRight,
  CheckSquare,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  Moon,
  Plug,
  Plus,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from "lucide-react";
import type { IncidentRecord } from "../types";
import type { ExperienceMode, OpsPageId } from "./SidebarNav";
import { SeverityBadge } from "./EvidenceBadge";
import { useFocusReturn, usePresence } from "../hooks/motion";
import { toggleTheme, useTheme } from "../hooks/theme";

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
  const { mounted, state } = usePresence(open, 180);
  const inputRef = useRef<HTMLInputElement>(null);
  useFocusReturn(open && mounted, inputRef);
  const theme = useTheme();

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
        icon: <Plus className="w-4 h-4 text-accent-soft" />,
        action: () => {
          onClose();
          onOpenIngest();
        },
      },
      {
        id: "toggle-theme",
        group: "Quick Actions",
        label: theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        sublabel: "Appearance",
        icon: theme === "dark" ? <Sun className="w-4 h-4 text-accent-soft" /> : <Moon className="w-4 h-4 text-accent-soft" />,
        action: () => {
          onClose();
          toggleTheme();
        },
      },
      {
        id: "mode-product",
        group: "Experiences",
        label: "Product Overview",
        sublabel: "Architecture, 8 agents, capabilities & guardrails",
        icon: <ShieldCheck className="w-4 h-4 text-mute" />,
        action: () => {
          onNavigate("product_overview");
          onClose();
        },
      },
      {
        id: "mode-testing",
        group: "Experiences",
        label: "Test & Eval (Investigation)",
        sublabel: "Open Investigation page to upload JSON or run sample bundles",
        icon: <FlaskConical className="w-4 h-4 text-accent" />,
        action: () => {
          onNavigate("agent_ops", "investigation");
          onClose();
        },
      },
      {
        id: "ops-overview",
        group: "Agent Ops Pages",
        label: "Overview",
        sublabel: "KPIs, severity distribution, active queue",
        icon: <LayoutDashboard className="w-4 h-4 text-accent-soft" />,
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
        icon: <Inbox className="w-4 h-4 text-accent" />,
        action: () => {
          onNavigate("agent_ops", "inbox");
          onClose();
        },
      },
      {
        id: "ops-inv",
        group: "Agent Ops Pages",
        label: "Investigation",
        sublabel: "Workflow graph, Causal Graph & RCA, evidence & timeline",
        icon: <Activity className="w-4 h-4 text-accent-soft" />,
        action: () => {
          onNavigate("agent_ops", "investigation");
          onClose();
        },
      },
      {
        id: "ops-rem",
        group: "Agent Ops Pages",
        label: "Remediation",
        sublabel: "Non-applied diff, risks, validation & rollback",
        icon: <Wrench className="w-4 h-4 text-mute" />,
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
        icon: <CheckSquare className="w-4 h-4 text-mute" />,
        action: () => {
          onNavigate("agent_ops", "approval");
          onClose();
        },
      },
      {
        id: "ops-hist",
        group: "Governance",
        label: "History",
        icon: <Archive className="w-4 h-4 text-mute" />,
        action: () => {
          onNavigate("agent_ops", "history");
          onClose();
        },
      },
      {
        id: "ops-conn",
        group: "Governance",
        label: "Connectors",
        icon: <Plug className="w-4 h-4 text-mute" />,
        action: () => {
          onNavigate("agent_ops", "connectors");
          onClose();
        },
      },
      {
        id: "ops-audit",
        group: "Governance",
        label: "Audit Log",
        icon: <ScrollText className="w-4 h-4 text-mute" />,
        action: () => {
          onNavigate("agent_ops", "audit");
          onClose();
        },
      },
      {
        id: "ops-cfg",
        group: "Governance",
        label: "Configure",
        icon: <Settings className="w-4 h-4 text-mute" />,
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
      icon: <Activity className="w-4 h-4 text-mute" />,
      badge: <SeverityBadge severity={inc.severity} />,
      action: () => {
        onSelectIncident(inc.incident_id, "investigation");
        onClose();
      },
    }));

    const all = [...incItems, ...base];
    const q = query.toLowerCase().trim();
    if (!q) return all;
    return all.filter((i) => `${i.label} ${i.sublabel ?? ""} ${i.group}`.toLowerCase().includes(q));
  }, [incidents, query, theme, onClose, onNavigate, onOpenIngest, onSelectIncident]);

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

  if (!mounted) return null;

  return (
    <div
      className="overlay-backdrop fixed inset-0 z-50 flex items-start justify-center pt-20 bg-scrim backdrop-blur-xs p-4"
      data-state={state}
      onClick={onClose}
    >
      <div
        className="modal-panel w-full max-w-2xl rounded-2xl bg-surface border border-line shadow-2xl overflow-hidden"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-line bg-surface-1">
          <Search className="w-4 h-4 text-accent shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search incident, view, or quick action..."
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-mute-3 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-mute-2 hover:text-ink hover:bg-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2.5 space-y-1">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-mute-2">No matching commands or incidents.</div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.action}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    selected
                      ? "bg-accent/10 border border-accent/40"
                      : "border border-transparent hover:bg-inset"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-lg bg-inset border border-line shrink-0">{item.icon}</div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-ink truncate">{item.label}</div>
                      {item.sublabel && <div className="text-xs text-mute-2 truncate">{item.sublabel}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge}
                    <span className="text-xs font-mono text-mute-3 hidden sm:inline">{item.group}</span>
                    {selected && <ArrowRight className="w-3.5 h-3.5 text-accent-soft" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-5 py-2.5 border-t border-line bg-surface-1 flex items-center justify-between text-xs font-mono text-mute-2">
          <span>↑↓ Navigate · ↵ Open · Esc Close</span>
          <span>NIRNAY Command Palette</span>
        </div>
      </div>
    </div>
  );
}
