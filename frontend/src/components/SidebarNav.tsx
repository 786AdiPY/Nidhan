import React from "react";
import {
  Activity,
  Archive,
  CheckSquare,
  FileSearch,
  FlaskConical,
  GitBranch,
  Inbox,
  LayoutDashboard,
  Lock,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Wrench,
} from "lucide-react";

export type ExperienceMode = "product_overview" | "agent_ops" | "testing";

export type OpsPageId =
  | "overview"
  | "inbox"
  | "investigation"
  | "rca"
  | "remediation"
  | "approval"
  | "history"
  | "connectors"
  | "audit"
  | "configure";

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: OpsPageId; label: string; icon: React.ReactNode; badgeKey?: string }>;
}> = [
  {
    label: "Operations",
    items: [
      { id: "overview", label: "Overview", icon: <LayoutDashboard className="w-4 h-4" /> },
      { id: "inbox", label: "Incident Inbox", icon: <Inbox className="w-4 h-4" />, badgeKey: "inbox" },
    ],
  },
  {
    label: "Incident Workbench",
    items: [
      { id: "investigation", label: "Investigation", icon: <Activity className="w-4 h-4" /> },
      { id: "rca", label: "RCA Workspace", icon: <GitBranch className="w-4 h-4" /> },
      { id: "remediation", label: "Remediation", icon: <Wrench className="w-4 h-4" /> },
      { id: "approval", label: "Approval Centre", icon: <CheckSquare className="w-4 h-4" />, badgeKey: "pending" },
    ],
  },
  {
    label: "Platform & Governance",
    items: [
      { id: "history", label: "Incident History", icon: <Archive className="w-4 h-4" /> },
      { id: "connectors", label: "Connectors", icon: <Plug className="w-4 h-4" /> },
      { id: "audit", label: "Audit Log", icon: <ScrollText className="w-4 h-4" /> },
      { id: "configure", label: "Configure", icon: <Settings className="w-4 h-4" /> },
    ],
  },
];

export function TopHeader({
  mode,
  setMode,
  pendingApprovals,
  onOpenIngest,
}: {
  mode: ExperienceMode;
  setMode: (m: ExperienceMode) => void;
  pendingApprovals: number;
  onOpenIngest: () => void;
}) {
  return (
    <header className="min-h-14 border-b border-slate-800/90 bg-[#090D16]/95 backdrop-blur px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5 sticky top-0 z-30">
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 shrink-0">
          <FileSearch className="w-4 h-4 text-white" />
        </div>
        <div className="whitespace-nowrap">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm tracking-tight text-slate-100">SHAASTRA 2027</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              INCIDENT INTEL
            </span>
          </div>
          <p className="text-[11px] text-slate-400 hidden lg:block">
            Evidence-Grounded Self-Healing Platform
          </p>
        </div>
      </div>

      <nav className="flex items-center gap-1 bg-[#0F1623] p-1 rounded-xl border border-slate-800 shrink-0">
        {[
          { id: "product_overview", label: "Product Overview", icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          { id: "agent_ops", label: "Agent Ops Dashboard", icon: <LayoutDashboard className="w-3.5 h-3.5" />, count: pendingApprovals },
          { id: "testing", label: "Testing & Eval", icon: <FlaskConical className="w-3.5 h-3.5" /> },
        ].map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id as ExperienceMode)}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 shadow-sm"
                  : "text-slate-400 hover:text-slate-200 border border-transparent"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-mono whitespace-nowrap">
          <Lock className="w-3 h-3" />
          READ-ONLY + HUMAN GATE
        </div>
        <button
          type="button"
          onClick={onOpenIngest}
          className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
        >
          + Ingest Signal
        </button>
      </div>
    </header>
  );
}

export function SidebarNav({
  activePage,
  onSelectPage,
  totalIncidents,
  pendingApprovals,
}: {
  activePage: OpsPageId;
  onSelectPage: (page: OpsPageId) => void;
  totalIncidents: number;
  pendingApprovals: number;
}) {
  return (
    <aside className="w-52 lg:w-60 shrink-0 border-r border-slate-800/90 bg-[#090D16] p-3 flex flex-col justify-between min-h-[calc(100vh-3.5rem)]">
      <div className="space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = activePage === item.id;
                const badge =
                  item.badgeKey === "pending"
                    ? pendingApprovals
                    : item.badgeKey === "inbox"
                    ? totalIncidents
                    : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectPage(item.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-cyan-500/15 text-cyan-200 border border-cyan-500/35"
                        : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={active ? "text-cyan-300" : "text-slate-500"}>{item.icon}</span>
                      {item.label}
                    </span>
                    {badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          item.badgeKey === "pending"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="p-3 rounded-xl bg-[#0F1623] border border-slate-800/80 space-y-2 text-[11px]">
        <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
          <Lock className="w-3.5 h-3.5" />
          Advisor Mode Only
        </div>
        <p className="text-slate-400 leading-relaxed">
          Agents observe, reason, and package evidence. Write operations are blocked at tool & API layers.
        </p>
      </div>
    </aside>
  );
}
