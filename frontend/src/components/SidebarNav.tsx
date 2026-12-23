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
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";
import nirnayLogo from "../assets/nirnay-logo.png";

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
  return (
    <header className="min-h-16 border-b border-[#D5E0EB] bg-white/95 backdrop-blur-sm px-5 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
      <div className="flex items-center gap-3 shrink-0">
        {mode === "agent_ops" && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="lg:hidden p-2 rounded-lg bg-[#F7F8F0] border border-[#D5E0EB] text-[#162544] cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => setMode("product_overview")}
          className="flex items-center gap-3 text-left cursor-pointer hover:opacity-85 transition-opacity"
          title="Back to Product Overview"
        >
          <img
            src={nirnayLogo}
            alt="NIRNAY"
            className="w-9 h-9 object-contain shrink-0 drop-shadow-2xs"
          />
          <div className="whitespace-nowrap">
            <div className="font-bold text-base tracking-tight text-[#162544]">NIRNAY</div>
            <p className="text-xs italic text-[#526580] hidden xl:block">Agentic Incident Intelligence</p>
          </div>
        </button>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onOpenCommand}
          className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#D5E0EB] text-[#475569] hover:text-[#162544] text-[13px] transition-colors cursor-pointer"
          title="Open Command Palette (Ctrl+K / Cmd+K)"
        >
          <Command className="w-3.5 h-3.5 text-[#4489BE]" />
          <span className="hidden md:inline">Search</span>
          <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#DCE5EE] font-mono text-[11px] text-[#526580]">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onOpenIngest}
          className="px-4 py-2 rounded-lg bg-[#2C4A8F] hover:bg-[#223B75] text-white font-semibold text-[13px] shadow-xs transition-colors cursor-pointer whitespace-nowrap"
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
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#526580]">Workspace</span>
            )}
            <button
              type="button"
              onClick={toggleCollapse}
              className="p-1.5 rounded-lg text-[#526580] hover:text-[#162544] hover:bg-[#EAEAD8] cursor-pointer transition-colors"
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
              <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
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
                        ? "bg-[#84D8EB]/35 text-[#162544] border border-[#4489BE]/40 shadow-2xs"
                        : "text-[#475569] hover:text-[#162544] hover:bg-[#F0F0E1] border border-transparent"
                    }`}
                  >
                    {active && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-[#2C4A8F]" />}
                    <span className="flex items-center gap-3">
                      <span className={active ? "text-[#2C4A8F]" : "text-[#64748B]"}>{item.icon}</span>
                      {!isCollapsed && <span>{item.label}</span>}
                    </span>
                    {!isCollapsed && badge > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold ${
                          item.badgeKey === "pending"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-white text-[#2C4A8F] border border-[#D5E0EB]"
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
              <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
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
                } py-2.5 rounded-xl text-[13px] font-medium text-[#475569] hover:text-[#162544] hover:bg-[#F0F0E1] transition-all cursor-pointer`}
              >
                <FlaskConical className="w-4 h-4 text-[#4489BE]" />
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
                } py-2.5 rounded-xl text-[13px] font-medium text-[#475569] hover:text-[#162544] hover:bg-[#F0F0E1] transition-all cursor-pointer`}
              >
                <ShieldCheck className="w-4 h-4 text-[#64748B]" />
                {!isCollapsed && <span>Product Overview</span>}
              </button>
            </div>
          </div>
        )}
      </div>

      {!isCollapsed ? (
        <div className="p-3.5 rounded-xl bg-[#F0F0E1] border border-[#DCE5EE] space-y-1.5 text-xs mt-6">
          <div className="flex items-center gap-1.5 text-[#2C4A8F] font-semibold">
            <Lock className="w-3.5 h-3.5" />
            Read-Only Advisor
          </div>
          <p className="text-[#475569] leading-relaxed">
            Mutations are blocked at tool & API layers pending human approval.
          </p>
        </div>
      ) : (
        <div className="flex justify-center mt-6" title="Read-Only Advisor Mode">
          <span className="p-2 rounded-lg bg-[#F0F0E1] border border-[#D5E0EB] text-[#2C4A8F]">
            <Lock className="w-4 h-4" />
          </span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 border-r border-[#D5E0EB] bg-[#FAFBF5] min-h-[calc(100vh-4rem)] transition-[width] duration-200 ease-out ${
          collapsed ? "w-[72px]" : "w-60"
        }`}
      >
        {renderContent(collapsed, true)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-[#162544]/35 backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative w-64 max-w-[80vw] bg-[#FAFBF5] border-r border-[#D5E0EB] h-full overflow-y-auto z-50">
            {renderContent(false, false)}
          </aside>
        </div>
      )}
    </>
  );
}
