import React, { Suspense, lazy, useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Activity, CheckSquare, Wrench } from "lucide-react";
import { api } from "./api";
import type {
  ApprovalDecisionType,
  AuditEntry,
  ConnectorConfig,
  DashboardSummary,
  EvaluationResult,
  HistoricalIncident,
  IncidentRecord,
  LlmStatus,
  PlatformConfig,
  PlaybookDefinition,
  SampleBundleItem,
} from "./types";
import { SidebarNav, TopHeader, type ExperienceMode, type OpsPageId } from "./components/SidebarNav";
import { CommandPalette } from "./components/CommandPalette";
import { IngestModal } from "./components/IngestModal";
import { SeverityBadge, StatusBadge } from "./components/EvidenceBadge";
import { PAGE_INDEX } from "./components/PageHeader";
import { OpsOverviewSkeleton, PageSkeleton, TopProgress } from "./components/Skeleton";
import { ProductOverview } from "./pages/ProductOverview";

// The landing page stays in the main bundle (critical path). Everything else is
// split out and warmed up in the background once the first data has rendered.
const pageLoaders = {
  overview: () => import("./pages/OpsOverview").then((m) => ({ default: m.OpsOverview })),
  inbox: () => import("./pages/IncidentInbox").then((m) => ({ default: m.IncidentInbox })),
  investigation: () => import("./pages/Investigation").then((m) => ({ default: m.Investigation })),
  remediation: () => import("./pages/Remediation").then((m) => ({ default: m.Remediation })),
  approval: () => import("./pages/ApprovalCentre").then((m) => ({ default: m.ApprovalCentre })),
  history: () => import("./pages/IncidentHistory").then((m) => ({ default: m.IncidentHistory })),
  connectors: () => import("./pages/Connectors").then((m) => ({ default: m.Connectors })),
  audit: () => import("./pages/AuditLog").then((m) => ({ default: m.AuditLog })),
  configure: () => import("./pages/Configure").then((m) => ({ default: m.Configure })),
  testing: () => import("./pages/TestingEval").then((m) => ({ default: m.TestingEval })),
};

const OpsOverview = lazy(pageLoaders.overview);
const IncidentInbox = lazy(pageLoaders.inbox);
const Investigation = lazy(pageLoaders.investigation);
const Remediation = lazy(pageLoaders.remediation);
const ApprovalCentre = lazy(pageLoaders.approval);
const IncidentHistory = lazy(pageLoaders.history);
const Connectors = lazy(pageLoaders.connectors);
const AuditLog = lazy(pageLoaders.audit);
const Configure = lazy(pageLoaders.configure);
const TestingEval = lazy(pageLoaders.testing);

function preloadPages(): void {
  Object.values(pageLoaders).forEach((load) => void load().catch(() => undefined));
}

function errorMessage(reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason ?? "");
  return raw.length > 160 ? `${raw.slice(0, 157)}…` : raw;
}

const WORKBENCH_PAGES: OpsPageId[] = ["investigation", "remediation", "approval"];

const WORKBENCH_TABS: Array<{ id: OpsPageId; label: string; icon: React.ReactNode }> = [
  { id: "investigation", label: "Investigation", icon: <Activity className="w-4 h-4" /> },
  { id: "remediation", label: "Remediation", icon: <Wrench className="w-4 h-4" /> },
  { id: "approval", label: "Approval Gate", icon: <CheckSquare className="w-4 h-4" /> },
];

export function App() {
  const [mode, setMode] = useState<ExperienceMode>("product_overview");
  const [opsPage, setOpsPage] = useState<OpsPageId>("overview");
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [activeIncidentId, setActiveIncidentId] = useState<string>("");
  const [history, setHistory] = useState<HistoricalIncident[]>([]);
  const [connectors, setConnectors] = useState<ConnectorConfig[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [config, setConfig] = useState<PlatformConfig | null>(null);
  const [llmStatus, setLlmStatus] = useState<LlmStatus | null>(null);
  const [playbooks, setPlaybooks] = useState<PlaybookDefinition[]>([]);
  const [sampleBundles, setSampleBundles] = useState<SampleBundleItem[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationResult[]>([]);
  const [ingestOpen, setIngestOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [booting, setBooting] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inflight, setInflight] = useState(0);
  const [isNavPending, startNav] = useTransition();

  const sseRef = useRef<EventSource | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  // Navigation runs as a transition so the current screen stays put (no flash)
  // while a lazy page chunk is fetched.
  const goMode = useCallback((m: ExperienceMode) => startNav(() => setMode(m)), []);
  const goPage = useCallback((p: OpsPageId) => startNav(() => setOpsPage(p)), []);
  const goTo = useCallback((m: ExperienceMode, page?: OpsPageId) => {
    startNav(() => {
      setMode(m);
      if (page) setOpsPage(page);
    });
  }, []);

  const refreshAll = useCallback(async () => {
    setInflight((n) => n + 1);
    try {
      // Each resource lands as soon as it arrives, and one failing endpoint no
      // longer blanks the whole app. The first paint only waits on the two
      // resources the overview actually needs.
      const summaryTask = api.getSummary().then(setSummary);
      const incidentsTask = api.listIncidents().then((incs) => {
        setIncidents(incs);
        setActiveIncidentId((prev) =>
          prev && incs.some((i) => i.incident_id === prev) ? prev : incs[0]?.incident_id ?? ""
        );
      });
      const rest = [
        api.listHistory().then(setHistory),
        api.listConnectors().then(setConnectors),
        api.listAudit().then(setAudit),
        api.getConfig().then(setConfig),
        api.getLlmStatus().then(setLlmStatus),
        api.listPlaybooks().then(setPlaybooks),
        api.listSampleBundles().then(setSampleBundles),
        api.listEvaluations().then(setEvaluations),
      ];
      void Promise.allSettled([summaryTask, incidentsTask]).then(() => setBooting(false));
      const results = await Promise.allSettled([summaryTask, incidentsTask, ...rest]);
      const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      setLoadError(failed ? errorMessage(failed.reason) || "Request failed" : null);
    } finally {
      setBooting(false);
      setInflight((n) => Math.max(0, n - 1));
    }
  }, []);

  useEffect(() => {
    refreshAll().catch(console.error);
    return () => {
      if (sseRef.current) sseRef.current.close();
    };
  }, [refreshAll]);

  useEffect(() => {
    if (booting) return;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preloadPages);
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preloadPages, 400);
    return () => window.clearTimeout(id);
  }, [booting]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: "instant" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [mode, opsPage]);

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
    goTo("agent_ops", "investigation");
    subscribeLive(inc.incident_id);
  };

  const handleReplay = async (id: string) => {
    await api.replayIncident(id, true);
    setActiveIncidentId(id);
    goPage("investigation");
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

  const handleSaveApiKey = async (provider: string, apiKey: string) => {
    await api.saveApiKey(provider, apiKey, true);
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
    startNav(() => {
      setActiveIncidentId(id);
      setMode("agent_ops");
      setOpsPage(page);
    });
  };

  const activeIncident = incidents.find((i) => i.incident_id === activeIncidentId) ?? incidents[0] ?? null;
  const pendingApprovals = incidents.filter((i) => i.status === "PENDING_APPROVAL").length;

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <TopProgress active={booting || inflight > 0 || isStreaming || isNavPending} />
      <TopHeader
        mode={mode}
        setMode={goMode}
        pendingApprovals={pendingApprovals}
        onOpenIngest={() => setIngestOpen(true)}
        onOpenCommand={() => setCommandOpen(true)}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
      />

      {loadError && (
        <div
          role="alert"
          className="page-enter mx-auto mt-4 w-full max-w-7xl px-5 sm:px-7 lg:px-9"
        >
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-[13px] text-rose-400">
            <span className="font-semibold">Couldn’t load everything from the API.</span>
            <span className="min-w-0 truncate text-rose-300/80">{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={inflight > 0}
              className="ml-auto rounded-lg border border-rose-500/40 bg-surface px-3 py-1 text-xs font-semibold text-rose-400 transition-colors hover:bg-rose-500/15 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
            >
              {inflight > 0 ? "Retrying…" : "Retry"}
            </button>
          </div>
        </div>
      )}

      {mode === "product_overview" && (
        <main className="flex-1">
          <ProductOverview
            summary={summary}
            llmStatus={llmStatus}
            connectors={connectors}
            onNavigate={goTo}
            onOpenIngest={() => setIngestOpen(true)}
          />
        </main>
      )}

      {mode === "agent_ops" && (
        <div className="page-enter flex flex-1 min-h-0">
          <SidebarNav
            activePage={opsPage}
            onSelectPage={goPage}
            onSwitchMode={goMode}
            totalIncidents={incidents.length}
            pendingApprovals={pendingApprovals}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
          />
          <main ref={mainRef} className="dot-grid flex-1 min-w-0 p-5 sm:p-7 lg:p-9 overflow-y-auto">
            <div className="max-w-7xl mx-auto space-y-6">
              {WORKBENCH_PAGES.includes(opsPage) && incidents.length > 0 && (
                <p className="eyebrow">
                  <span className="mr-3 text-accent">{PAGE_INDEX[opsPage]}</span>
                  Workbench · {WORKBENCH_TABS.find((t) => t.id === opsPage)?.label}
                </p>
              )}
              {WORKBENCH_PAGES.includes(opsPage) && incidents.length > 0 && (
                <div className="px-5 py-3.5 rounded-xl panel-surface flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    <span className="text-xs font-semibold uppercase tracking-wider text-mute-2">
                      Incident
                    </span>
                    <select
                      value={activeIncident?.incident_id ?? ""}
                      onChange={(e) => setActiveIncidentId(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-inset border border-line-strong text-ink font-mono text-[13px] max-w-full sm:max-w-md focus:outline-none focus:border-accent"
                    >
                      {incidents.map((i) => (
                        <option key={i.incident_id} value={i.incident_id}>
                          {i.incident_id} — {i.title.slice(0, 56)}
                        </option>
                      ))}
                    </select>
                    {activeIncident && (
                      <div className="flex items-center gap-2">
                        <SeverityBadge severity={activeIncident.severity} />
                        <StatusBadge status={activeIncident.status} />
                      </div>
                    )}
                  </div>

                  {/* Clean 3-stage incident workbench switcher */}
                  <div className="flex items-center gap-1 bg-canvas p-1 rounded-xl border border-line">
                    {WORKBENCH_TABS.map((t) => {
                      const active = opsPage === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => goPage(t.id)}
                          className={`px-3 py-1.5 rounded-lg text-[13px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                            active
                              ? "bg-surface text-accent-soft border border-line-strong shadow-xs"
                              : "text-mute-2 hover:text-ink border border-transparent"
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

              {/* Keyed so each page (and the skeleton → content swap) plays its own entrance. */}
              <div key={`${opsPage}:${booting ? "boot" : "ready"}`} className="page-enter">
                <Suspense fallback={<PageSkeleton />}>
                  {booting ? (
                    opsPage === "overview" ? <OpsOverviewSkeleton /> : <PageSkeleton />
                  ) : (
                    <>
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
                        llmStatus={llmStatus}
                        playbooks={playbooks}
                        onSaveConfig={handleSaveConfig}
                        onSaveApiKey={handleSaveApiKey}
                        onAddPlaybook={handleAddPlaybook}
                      />
                    )}
                    </>
                  )}
                </Suspense>
              </div>
            </div>
          </main>
        </div>
      )}

      {mode === "testing" && (
        <main className="page-enter flex-1">
          <Suspense
            fallback={
              <div className="mx-auto max-w-7xl p-5 sm:p-7 lg:p-9">
                <PageSkeleton />
              </div>
            }
          >
            <TestingEval
              sampleBundles={sampleBundles}
              evaluations={evaluations}
              onRunEval={handleRunEval}
              onOpenIncident={selectIncidentAndGo}
              onNavigateMode={goMode}
            />
          </Suspense>
        </main>
      )}

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        incidents={incidents}
        onNavigate={goTo}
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
