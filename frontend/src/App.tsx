import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, CheckSquare, GitBranch, Wrench } from "lucide-react";
import { api } from "./api";
import type {
  ApprovalDecisionType,
  AuditEntry,
  ConnectorConfig,
  DashboardSummary,
  EvaluationResult,
  HistoricalIncident,
  IncidentRecord,
  PlatformConfig,
  PlaybookDefinition,
  SampleBundleItem,
} from "./types";
import { SidebarNav, TopHeader, type ExperienceMode, type OpsPageId } from "./components/SidebarNav";
import { CommandPalette } from "./components/CommandPalette";
import { IngestModal } from "./components/IngestModal";
import { SeverityBadge, StatusBadge } from "./components/EvidenceBadge";
import { ProductOverview } from "./pages/ProductOverview";
import { OpsOverview } from "./pages/OpsOverview";
import { IncidentInbox } from "./pages/IncidentInbox";
import { Investigation } from "./pages/Investigation";
import { RcaWorkspace } from "./pages/RcaWorkspace";
import { Remediation } from "./pages/Remediation";
import { ApprovalCentre } from "./pages/ApprovalCentre";
import { IncidentHistory } from "./pages/IncidentHistory";
import { Connectors } from "./pages/Connectors";
import { AuditLog } from "./pages/AuditLog";
import { Configure } from "./pages/Configure";
import { TestingEval } from "./pages/TestingEval";

const WORKBENCH_PAGES: OpsPageId[] = ["investigation", "rca", "remediation", "approval"];

const WORKBENCH_TABS: Array<{ id: OpsPageId; label: string; icon: React.ReactNode }> = [
  { id: "investigation", label: "Investigation", icon: <Activity className="w-3.5 h-3.5" /> },
  { id: "rca", label: "RCA Workspace", icon: <GitBranch className="w-3.5 h-3.5" /> },
  { id: "remediation", label: "Remediation", icon: <Wrench className="w-3.5 h-3.5" /> },
  { id: "approval", label: "Approval Gate", icon: <CheckSquare className="w-3.5 h-3.5" /> },
];

export function App() {
  const [mode, setMode] = useState<ExperienceMode>("agent_ops");
  const [opsPage, setOpsPage] = useState<OpsPageId>("overview");
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [activeIncidentId, setActiveIncidentId] = useState<string>("");
  const [history, setHistory] = useState<HistoricalIncident[]>([]);
  const [connectors, setConnectors] = useState<ConnectorConfig[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [config, setConfig] = useState<PlatformConfig | null>(null);
  const [playbooks, setPlaybooks] = useState<PlaybookDefinition[]>([]);
  const [sampleBundles, setSampleBundles] = useState<SampleBundleItem[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationResult[]>([]);
  const [ingestOpen, setIngestOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);

  const sseRef = useRef<EventSource | null>(null);

  const refreshAll = useCallback(async () => {
    const [sum, incs, hist, conns, aud, cfg, pbs, bundles, evals] = await Promise.all([
      api.getSummary(),
      api.listIncidents(),
      api.listHistory(),
      api.listConnectors(),
      api.listAudit(),
      api.getConfig(),
      api.listPlaybooks(),
      api.listSampleBundles(),
      api.listEvaluations(),
    ]);
    setSummary(sum);
    setIncidents(incs);
    setHistory(hist);
    setConnectors(conns);
    setAudit(aud);
    setConfig(cfg);
    setPlaybooks(pbs);
    setSampleBundles(bundles);
    setEvaluations(evals);
    setActiveIncidentId((prev) => (prev && incs.some((i) => i.incident_id === prev) ? prev : incs[0]?.incident_id ?? ""));
  }, []);

  useEffect(() => {
    refreshAll().catch(console.error);
    return () => {
      if (sseRef.current) sseRef.current.close();
    };
  }, [refreshAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const subscribeLive = useCallback(
    (incidentId: string) => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      setIsStreaming(true);
      const es = new EventSource(`/api/incidents/${encodeURIComponent(incidentId)}/stream`);
      sseRef.current = es;

      es.onmessage = async () => {
        try {
          const updated = await api.getIncident(incidentId);
          setIncidents((prev) => {
            const exists = prev.some((i) => i.incident_id === incidentId);
            return exists ? prev.map((i) => (i.incident_id === incidentId ? updated : i)) : [updated, ...prev];
          });
        } catch {
          // ignore transient poll
        }
      };

      es.addEventListener("complete", async () => {
        setIsStreaming(false);
        es.close();
        sseRef.current = null;
        await refreshAll();
      });

      es.onerror = async () => {
        setIsStreaming(false);
        es.close();
        sseRef.current = null;
        await refreshAll();
      };
    },
    [refreshAll]
  );

  const handleIngest = async (bundle: Record<string, unknown>, sourceBundleId?: string) => {
    const inc = await api.ingestBundle(bundle, sourceBundleId, true);
    setIncidents((prev) => [inc, ...prev]);
    setActiveIncidentId(inc.incident_id);
    setMode("agent_ops");
    setOpsPage("investigation");
    subscribeLive(inc.incident_id);
  };

  const handleReplay = async (id: string) => {
    await api.replayIncident(id, true);
    setActiveIncidentId(id);
    setOpsPage("investigation");
    subscribeLive(id);
  };

  const handleDecision = async (id: string, decision: ApprovalDecisionType, reviewer: string, notes: string) => {
    await api.submitDecision(id, decision, reviewer, notes);
    await refreshAll();
  };

  const handleTestConnector = async (id: string, op = "commit_patch") => {
    await api.testConnector(id, op);
    await refreshAll();
  };

  const handleSaveConfig = async (cfg: PlatformConfig) => {
    await api.updateConfig(cfg);
    await refreshAll();
  };

  const handleAddPlaybook = async (pb: PlaybookDefinition) => {
    await api.upsertPlaybook(pb);
    await refreshAll();
  };

  const handleRunEval = async (payload: {
    bundle_id?: string;
    custom_bundle?: Record<string, unknown>;
    ground_truth?: Record<string, unknown>;
  }) => {
    const res = await api.runEvaluation(payload);
    await refreshAll();
    return res;
  };

  const selectIncidentAndGo = (id: string, page: OpsPageId) => {
    setActiveIncidentId(id);
    setMode("agent_ops");
    setOpsPage(page);
  };

  const activeIncident = incidents.find((i) => i.incident_id === activeIncidentId) ?? incidents[0] ?? null;
  const pendingApprovals = incidents.filter((i) => i.status === "PENDING_APPROVAL").length;

  return (
    <div className="min-h-screen bg-[#060911] text-slate-100 flex flex-col relative">
      {/* Ambient top atmospheric highlight */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,_rgba(6,182,212,0.08),transparent_65%)] z-0" />

      <TopHeader
        mode={mode}
        setMode={setMode}
        pendingApprovals={pendingApprovals}
        onOpenIngest={() => setIngestOpen(true)}
        onOpenCommand={() => setCommandOpen(true)}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
      />

      {mode === "product_overview" && (
        <main className="flex-1 relative z-10">
          <ProductOverview
            summary={summary}
            onNavigate={(m, page) => {
              setMode(m);
              if (page) setOpsPage(page);
            }}
            onOpenIngest={() => setIngestOpen(true)}
          />
        </main>
      )}

      {mode === "agent_ops" && (
        <div className="flex flex-1 min-h-0 relative z-10">
          <SidebarNav
            activePage={opsPage}
            onSelectPage={setOpsPage}
            totalIncidents={incidents.length}
            pendingApprovals={pendingApprovals}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
          />
          <main className="flex-1 min-w-0 p-4 sm:p-5 lg:p-7 overflow-y-auto space-y-5">
            {WORKBENCH_PAGES.includes(opsPage) && incidents.length > 0 && (
              <div className="px-4 py-3 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    Active Incident
                  </span>
                  <select
                    value={activeIncident?.incident_id ?? ""}
                    onChange={(e) => setActiveIncidentId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#070B13] border border-white/10 text-slate-100 font-mono text-xs max-w-full sm:max-w-md focus:outline-none focus:border-cyan-400/50"
                  >
                    {incidents.map((i) => (
                      <option key={i.incident_id} value={i.incident_id}>
                        {i.incident_id} — {i.title.slice(0, 62)}
                      </option>
                    ))}
                  </select>
                  {activeIncident && (
                    <div className="flex items-center gap-1.5">
                      <SeverityBadge severity={activeIncident.severity} />
                      <StatusBadge status={activeIncident.status} />
                    </div>
                  )}
                </div>

                {/* Quick 4-stage incident workflow stepper */}
                <div className="flex items-center gap-1 bg-[#070B13] p-1 rounded-lg border border-white/[0.07]">
                  {WORKBENCH_TABS.map((t) => {
                    const active = opsPage === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setOpsPage(t.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                          active
                            ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/35"
                            : "text-slate-400 hover:text-slate-200 border border-transparent"
                        }`}
                      >
                        {t.icon}
                        <span className="hidden sm:inline">{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {opsPage === "overview" && (
              <OpsOverview
                summary={summary}
                incidents={incidents}
                onSelectIncident={selectIncidentAndGo}
                onOpenIngest={() => setIngestOpen(true)}
              />
            )}
            {opsPage === "inbox" && (
              <IncidentInbox
                incidents={incidents}
                onSelectIncident={selectIncidentAndGo}
                onOpenIngest={() => setIngestOpen(true)}
              />
            )}
            {opsPage === "investigation" && (
              <Investigation incident={activeIncident} onReplay={handleReplay} isStreaming={isStreaming} />
            )}
            {opsPage === "rca" && <RcaWorkspace incident={activeIncident} />}
            {opsPage === "remediation" && <Remediation incident={activeIncident} />}
            {opsPage === "approval" && (
              <ApprovalCentre incident={activeIncident} onDecision={handleDecision} />
            )}
            {opsPage === "history" && <IncidentHistory history={history} />}
            {opsPage === "connectors" && (
              <Connectors connectors={connectors} onTestConnector={handleTestConnector} />
            )}
            {opsPage === "audit" && <AuditLog audit={audit} />}
            {opsPage === "configure" && (
              <Configure
                config={config}
                playbooks={playbooks}
                onSaveConfig={handleSaveConfig}
                onAddPlaybook={handleAddPlaybook}
              />
            )}
          </main>
        </div>
      )}

      {mode === "testing" && (
        <main className="flex-1 relative z-10">
          <TestingEval
            sampleBundles={sampleBundles}
            evaluations={evaluations}
            onRunEval={handleRunEval}
            onOpenIncident={selectIncidentAndGo}
          />
        </main>
      )}

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        incidents={incidents}
        onNavigate={(m, page) => {
          setMode(m);
          if (page) setOpsPage(page);
        }}
        onSelectIncident={selectIncidentAndGo}
        onOpenIngest={() => setIngestOpen(true)}
      />

      <IngestModal
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        sampleBundles={sampleBundles}
        onIngest={handleIngest}
      />
    </div>
  );
}

export default App;
