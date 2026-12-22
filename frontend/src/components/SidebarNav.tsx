import React, { useEffect, useState } from "react";
import {
  Activity,
  Archive,
  CheckSquare,
  Command,
  FileSearch,
  FlaskConical,
  GitBranch,
  Inbox,
  LayoutDashboard,
  Lock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Wrench,
  X,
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
  onOpenCommand,
  mobileMenuOpen,
  onToggleMobileMenu,
}: {
  mode: ExperienceMode;
  setMode: (m: ExperienceMode) => void;
  pendingApprovals: number;
  onOpenIngest: () => void;
  onOpenCommand: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}) {
  return (
    <header className="min-h-14 border-b border-white/[0.08] bg-[#070B13]/90 backdrop-blur-md px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5 sticky top-0 z-30">
      <div className="flex items-center gap-2.5 shrink-0">
        {mode === "agent_ops" && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="lg:hidden p-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        )}
        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400 via-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 ring-1 ring-white/20 shrink-0">
          <FileSearch className="w-4 h-4 text-white" />
        </div>
        <div className="whitespace-nowrap">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm tracking-tight text-white">SHAASTRA 2027</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
              INCIDENT INTEL
            </span>
          </div>
          <p className="text-[11px] text-slate-400 hidden xl:block">
            Evidence-Grounded Self-Healing Platform
          </p>
        </div>
      </div>

      <nav className="flex items-center gap-1 bg-[#0C121E] p-1 rounded-xl border border-white/[0.08] shrink-0">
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
                  ? "bg-gradient-to-b from-cyan-500/25 to-cyan-500/10 text-cyan-100 border border-cyan-400/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                  : "text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-400/40">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCommand}
          className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0C121E] hover:bg-white/[0.06] border border-white/[0.09] text-slate-400 hover:text-slate-200 text-xs transition-colors cursor-pointer"
          title="Open Quick Command Palette (Ctrl+K / Cmd+K)"
        >
          <Command className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden md:inline">Jump</span>
          <kbd className="px-1.5 py-0.2 rounded bg-white/[0.06] font-mono text-[10px] text-slate-300">⌘K</kbd>
        </button>

        <div className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-mono whitespace-nowrap">
          <Lock className="w-3 h-3" />
          READ-ONLY + HUMAN GATE
        </div>

        <button
          type="button"
          onClick={onOpenIngest}
          className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-semibold text-xs shadow-lg shadow-cyan-500/20 transition-all cursor-pointer whitespace-nowrap"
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
  mobileOpen,
  onCloseMobile,
}: {
  activePage: OpsPageId;
  onSelectPage: (page: OpsPageId) => void;
  totalIncidents: number;
  pendingApprovals: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("shaastra_sidebar_collapsed") === "true") {
        setCollapsed(true);
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("shaastra_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const renderContent = (isCollapsed: boolean, showDesktopToggle: boolean) => (
    <div className="p-3 flex flex-col justify-between h-full">
      <div className="space-y-4">
        {showDesktopToggle && (
          <div className={`flex items-center ${isCollapsed ? "justify-center" : "justify-between px-2"}`}>
            {!isCollapsed && (
              <span className="text-[10px] font-mono uppercase tracking-widest text-slate-500">Console Rail</span>
            )}
            <button
              type="button"
              onClick={toggleCollapse}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
              title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>
        )}

        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!isCollapsed && (
              <div className="px-2.5 mb-1.5 text-[10px] font-mono uppercase tracking-widest text-slate-500">
                {group.label}
              </div>
            )}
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
                    title={isCollapsed ? item.label : undefined}
                    onClick={() => {
                      onSelectPage(item.id);
                      onCloseMobile();
                    }}
                    className={`relative w-full flex items-center ${
                      isCollapsed ? "justify-center px-2" : "justify-between px-2.5"
                    } py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? "bg-cyan-500/12 text-cyan-100 border border-cyan-400/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                        : "text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent"
                    }`}
                  >
                    {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-cyan-400" />}
                    <span className="flex items-center gap-2.5">
                      <span className={active ? "text-cyan-300" : "text-slate-500"}>{item.icon}</span>
                      {!isCollapsed && <span>{item.label}</span>}
                    </span>
                    {!isCollapsed && badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                          item.badgeKey === "pending"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                            : "bg-white/[0.06] text-slate-300"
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

      {!isCollapsed ? (
        <div className="p-3 rounded-xl panel-inset space-y-2 text-[11px] mt-6">
          <div className="flex items-center justify-between text-emerald-300 font-semibold">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Advisor Mode
            </span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 font-mono text-[9px]">100% RO</span>
          </div>
          <p className="text-slate-400 leading-relaxed text-[11px]">
            Agents read, reason & package evidence. Write/deploy operations are blocked at tool & API layers.
          </p>
        </div>
      ) : (
        <div className="flex justify-center mt-6" title="Advisor Mode: 100% Read-Only">
          <span className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
            <Lock className="w-4 h-4" />
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop collapsible rail (Anveshi-AI pattern) */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-white/[0.07] bg-[#070B13] min-h-[calc(100vh-3.5rem)] transition-[width] duration-200 ease-out ${
          collapsed ? "w-[68px]" : "w-60"
        }`}
      >
        {renderContent(collapsed, true)}
      </aside>

      {/* Mobile / Tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative w-64 max-w-[80vw] bg-[#080D17] border-r border-white/10 h-full overflow-y-auto z-50">
            {renderContent(false, false)}
          </aside>
        </div>
      )}
    </>
  );
}
