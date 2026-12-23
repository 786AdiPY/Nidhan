import React, { useEffect, useState } from "react";
import {
  Activity,
  Archive,
  CheckSquare,
  Command,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from "lucide-react";
import { PixelText } from "./PixelText";
import { PAGE_INDEX } from "./PageHeader";
import { toggleTheme, useTheme } from "../hooks/theme";

export type ExperienceMode = "product_overview" | "agent_ops" | "testing";

export type OpsPageId =
  | "overview"
  | "inbox"
  | "investigation"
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
    label: "Workbench",
    items: [
      { id: "investigation", label: "Investigation", icon: <Activity className="w-4 h-4" /> },
      { id: "remediation", label: "Remediation", icon: <Wrench className="w-4 h-4" /> },
      { id: "approval", label: "Approval Centre", icon: <CheckSquare className="w-4 h-4" />, badgeKey: "pending" },
    ],
  },
  {
    label: "Governance",
    items: [
      { id: "history", label: "History", icon: <Archive className="w-4 h-4" /> },
      { id: "connectors", label: "Connectors", icon: <Plug className="w-4 h-4" /> },
      { id: "audit", label: "Audit Log", icon: <ScrollText className="w-4 h-4" /> },
      { id: "configure", label: "Configure", icon: <Settings className="w-4 h-4" /> },
    ],
  },
];

export function TopHeader({
  mode,
  setMode,
  onOpenIngest,
  onOpenCommand,
  mobileMenuOpen,
  onToggleMobileMenu,
}: {
  mode: ExperienceMode;
  setMode: (m: ExperienceMode) => void;
  pendingApprovals?: number;
  onOpenIngest: () => void;
  onOpenCommand: () => void;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}) {
  const theme = useTheme();
  return (
    <header className="min-h-16 border-b border-line bg-surface/90 backdrop-blur-sm px-5 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
      <div className="flex items-center gap-3 shrink-0">
        {mode === "agent_ops" && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="lg:hidden p-2 rounded-lg bg-inset border border-line text-ink cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => setMode("product_overview")}
          className="group flex items-center gap-3.5 text-left cursor-pointer"
          title="Back to Product Overview"
        >
          <PixelText text="NIRNAY" className="h-[18px] w-auto text-strong transition-colors group-hover:text-accent-soft" />
        </button>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          className="grid size-9 place-items-center rounded-lg border border-line bg-inset text-mute transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={theme === "dark" ? "Light mode" : "Dark mode"}
        >
          <span key={theme} className="sea-swap grid place-items-center">
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenCommand}
          className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-inset hover:bg-hover border border-line text-mute hover:text-ink text-[13px] transition-colors cursor-pointer"
          title="Open Command Palette (Ctrl+K / Cmd+K)"
        >
          <Command className="w-3.5 h-3.5 text-accent" />
          <span className="hidden md:inline">Search</span>
          <kbd className="px-1.5 py-0.5 rounded bg-surface border border-line font-mono text-[11px] text-mute-2">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onOpenIngest}
          className="px-4 py-2 rounded-lg bg-ink hover:bg-ink-hover text-canvas font-semibold text-[13px] shadow-xs transition-colors cursor-pointer whitespace-nowrap"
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
  onSwitchMode,
  totalIncidents,
  pendingApprovals,
  mobileOpen,
  onCloseMobile,
}: {
  activePage: OpsPageId;
  onSelectPage: (page: OpsPageId) => void;
  onSwitchMode?: (mode: ExperienceMode) => void;
  totalIncidents: number;
  pendingApprovals: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("nirnay_sidebar_collapsed") === "true") {
        setCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("nirnay_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const renderContent = (isCollapsed: boolean, showDesktopToggle: boolean) => (
    <div className="p-4 flex flex-col justify-between h-full">
      <div className="space-y-6">
        {showDesktopToggle && (
          <div className={`flex items-center ${isCollapsed ? "justify-center" : "justify-between px-2"}`}>
            {!isCollapsed && (
              <span className="text-[11px] font-semibold uppercase tracking-wider text-mute-2">Workspace</span>
            )}
            <button
              type="button"
              onClick={toggleCollapse}
              className="p-1.5 rounded-lg text-mute-2 hover:text-ink hover:bg-hover cursor-pointer transition-colors"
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
              <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute-3">
                {group.label}
              </div>
            )}
            <div className="space-y-1">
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
                      isCollapsed ? "justify-center px-2" : "justify-between px-3"
                    } py-2.5 rounded-xl text-[13px] font-medium transition-all cursor-pointer ${
                      active
                        ? "bg-strong/[0.06] text-strong border border-transparent"
                        : "text-mute hover:text-ink hover:bg-strong/[0.04] border border-transparent"
                    }`}
                  >
                    {active && <span className="absolute -left-px top-2 bottom-2 w-0.5 rounded-full bg-accent shadow-[0_0_12px_2px_rgba(79,148,255,0.6)]" />}
                    <span className="flex items-center gap-3">
                      <span className={active ? "text-accent-soft" : "text-mute-3"}>{item.icon}</span>
                      {!isCollapsed && <span>{item.label}</span>}
                    </span>
                    {!isCollapsed && badge === 0 && (
                      <span className="font-mono text-[10px] tracking-wider text-faint">{PAGE_INDEX[item.id]}</span>
                    )}
                    {!isCollapsed && badge > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold ${
                          item.badgeKey === "pending"
                            ? "bg-inset text-mute"
                            : "bg-surface text-accent-soft border border-line"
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

        {onSwitchMode && (
          <div>
            {!isCollapsed && (
              <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-mute-3">
                Validation
              </div>
            )}
            <div className="space-y-1">
              <button
                type="button"
                title={isCollapsed ? "Test & Eval" : undefined}
                onClick={() => {
                  onSwitchMode("testing");
                  onCloseMobile();
                }}
                className={`w-full flex items-center ${
                  isCollapsed ? "justify-center px-2" : "gap-3 px-3"
                } py-2.5 rounded-xl text-[13px] font-medium text-mute hover:text-ink hover:bg-canvas transition-all cursor-pointer`}
              >
                <FlaskConical className="w-4 h-4 text-accent" />
                {!isCollapsed && <span>Test &amp; Eval</span>}
              </button>
              <button
                type="button"
                title={isCollapsed ? "Product Overview" : undefined}
                onClick={() => {
                  onSwitchMode("product_overview");
                  onCloseMobile();
                }}
                className={`w-full flex items-center ${
                  isCollapsed ? "justify-center px-2" : "gap-3 px-3"
                } py-2.5 rounded-xl text-[13px] font-medium text-mute hover:text-ink hover:bg-canvas transition-all cursor-pointer`}
              >
                <ShieldCheck className="w-4 h-4 text-mute-3" />
                {!isCollapsed && <span>Product Overview</span>}
              </button>
            </div>
          </div>
        )}
      </div>

      {!isCollapsed ? (
        <div className="p-3.5 rounded-xl bg-canvas border border-line space-y-1.5 text-xs mt-6">
          <div className="flex items-center gap-1.5 text-accent-soft font-semibold">
            <Lock className="w-3.5 h-3.5" />
            Read-Only Advisor
          </div>
          <p className="text-mute leading-relaxed">
            Mutations are blocked at tool & API layers pending human approval.
          </p>
        </div>
      ) : (
        <div className="flex justify-center mt-6" title="Read-Only Advisor Mode">
          <span className="p-2 rounded-lg bg-canvas border border-line text-accent-soft">
            <Lock className="w-4 h-4" />
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 border-r border-line bg-surface-1 min-h-[calc(100vh-4rem)] transition-[width] duration-200 ease-out ${
          collapsed ? "w-[72px]" : "w-60"
        }`}
      >
        {renderContent(collapsed, true)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-scrim backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative w-64 max-w-[80vw] bg-surface-1 border-r border-line h-full overflow-y-auto z-50">
            {renderContent(false, false)}
          </aside>
        </div>
      )}
    </>
  );
}
