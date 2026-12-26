import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { api, apiUrl } from "./api";
import type {
  ApprovalDecisionType,
  AuditEntry,
  ConnectorConfig,
  DashboardSummary,
  IncidentRecord,
  LlmStatus,
  PlatformConfig,
  PlaybookDefinition,
  SampleBundleItem,
  SubmissionPayload,
} from "./types";
import { SidebarNav, TopHeader, type ExperienceMode, type OpsPageId } from "./components/SidebarNav";
import { CommandPalette } from "./components/CommandPalette";
import { OpsOverviewSkeleton, PageSkeleton, TopProgress } from "./components/Skeleton";
import { buildPayload } from "./lib/bundle";
import { isTerminal } from "./lib/report";
import { ProductOverview } from "./pages/ProductOverview";

// The pitch deck (and its WebGL layer) is only fetched when someone opens it.
const PitchDeck = lazy(() => import("./pitch/PitchDeck"));

// The landing page stays in the main bundle (critical path). Everything else is
// split out and warmed up in the background once the first data has rendered.
const pageLoaders = {
  overview: () => import("./pages/OpsOverview").then((m) => ({ default: m.OpsOverview })),
  connectors: () => import("./pages/Connectors").then((m) => ({ default: m.Connectors })),
  investigation: () => import("./pages/NewInvestigation").then((m) => ({ default: m.NewInvestigation })),
  report: () => import("./pages/InvestigationReport").then((m) => ({ default: m.InvestigationReport })),
  resolution: () => import("./pages/Resolution").then((m) => ({ default: m.Resolution })),
  approval: () => import("./pages/ApprovalCentre").then((m) => ({ default: m.ApprovalCentre })),
  history: () => import("./pages/IncidentHistory").then((m) => ({ default: m.IncidentHistory })),
  audit: () => import("./pages/AuditLog").then((m) => ({ default: m.AuditLog })),
  configure: () => import("./pages/Configure").then((m) => ({ default: m.Configure })),
};

const OpsOverview = lazy(pageLoaders.overview);
const Connectors = lazy(pageLoaders.connectors);
const NewInvestigation = lazy(pageLoaders.investigation);
const InvestigationReport = lazy(pageLoaders.report);
const Resolution = lazy(pageLoaders.resolution);
const ApprovalCentre = lazy(pageLoaders.approval);
const IncidentHistory = lazy(pageLoaders.history);
const AuditLog = lazy(pageLoaders.audit);
const Configure = lazy(pageLoaders.configure);

/** Retired console pages land on the nearest equivalent. */
const PAGE_REDIRECT: Partial<Record<OpsPageId, OpsPageId>> = {
  inbox: "report",
  history: "report",
  remediation: "resolution",
};

function resolvePage(p: OpsPageId): OpsPageId {
  return PAGE_REDIRECT[p] ?? p;
}

const APP_PAGES: OpsPageId[] = ["overview", "investigation", "report", "resolution", "approval", "connectors", "audit", "configure"];
/** Pages that act on one investigation carry its id in the URL: /app/<page>/<incident>. */
const INCIDENT_PAGES: OpsPageId[] = ["report", "resolution", "approval"];

interface Route {
  mode: ExperienceMode;
  page: OpsPageId;
  reportId: string;
  pitch: boolean;
}

/** URL → app state. "/" is the landing page; "/app/<page>[/<incident>]" is the console. */
function parseRoute(pathname: string): Route {
  const parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] !== "app") return { mode: "product_overview", page: "overview", reportId: "", pitch: parts[0] === "pitch" };
  const page = resolvePage((parts[1] as OpsPageId) ?? "overview");
  return {
    mode: "agent_ops",
    page: APP_PAGES.includes(page) ? page : "overview",
    reportId: INCIDENT_PAGES.includes(page) ? parts[2] ?? "" : "",
    pitch: false,
  };
}

function buildPath(mode: ExperienceMode, page: OpsPageId, reportId: string, pitch = false): string {
  if (mode === "product_overview") return pitch ? "/pitch" : "/";
  return `/app/${page}${INCIDENT_PAGES.includes(page) && reportId ? `/${encodeURIComponent(reportId)}` : ""}`;
}

const INITIAL_ROUTE = parseRoute(typeof window === "undefined" ? "/" : window.location.pathname);

function preloadPages(): void {
  Object.values(pageLoaders).forEach((load) => void load().catch(() => undefined));
}

function errorMessage(reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason ?? "");
  return raw.length > 160 ? `${raw.slice(0, 157)}…` : raw;
}

export function App() {
  const [mode, setMode] = useState<ExperienceMode>(INITIAL_ROUTE.mode);
  const [pitchOpen, setPitchOpen] = useState(INITIAL_ROUTE.pitch);
  const [opsPage, setOpsPage] = useState<OpsPageId>(INITIAL_ROUTE.page);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [activeIncidentId, setActiveIncidentId] = useState<string>("");
  // Reports page is master-detail: empty = list of all investigations, set = that investigation's report.
  const [reportId, setReportId] = useState<string>(INITIAL_ROUTE.reportId);
  const [connectors, setConnectors] = useState<ConnectorConfig[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [config, setConfig] = useState<PlatformConfig | null>(null);
  const [llmStatus, setLlmStatus] = useState<LlmStatus | null>(null);
  const [playbooks, setPlaybooks] = useState<PlaybookDefinition[]>([]);
  const [sampleBundles, setSampleBundles] = useState<SampleBundleItem[]>([]);
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [booting, setBooting] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inflight, setInflight] = useState(0);
  const [isNavPending, startNav] = useTransition();
  // The run shown live on the New Investigation page, and what the user submitted for it (for the JSON package).
  const [runId, setRunId] = useState<string>("");
  const [submissions, setSubmissions] = useState<Record<string, SubmissionPayload>>({});

  const sseRef = useRef<EventSource | null>(null);
  const pendingReportRef = useRef("");
  const opsPageRef = useRef<OpsPageId>(INITIAL_ROUTE.page);
  const runIdRef = useRef("");
  const mainRef = useRef<HTMLElement | null>(null);

  // Navigation runs as a transition so the current screen stays put (no flash)
  // while a lazy page chunk is fetched.
  const goMode = useCallback((m: ExperienceMode) => startNav(() => setMode(m)), []);
  const goPage = useCallback((p: OpsPageId) => {
    startNav(() => {
      const next = resolvePage(p);
      if (next === "report") setReportId("");
      setOpsPage(next);
    });
  }, []);
  const goTo = useCallback((m: ExperienceMode, page?: OpsPageId) => {
    startNav(() => {
      setMode(m);
      if (page) {
        const next = resolvePage(page);
        if (next === "report") setReportId("");
        setOpsPage(next);
      }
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
        api.listConnectors().then(setConnectors),
        api.listAudit().then(setAudit),
        api.getConfig().then(setConfig),
        api.getLlmStatus().then(setLlmStatus),
        api.listPlaybooks().then(setPlaybooks),
        api.listSampleBundles().then(setSampleBundles),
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

  // Reports page: pick up runs and decisions made outside this tab (e.g. the `nirnay` CLI) without a manual reload.
  useEffect(() => {
    if (opsPage !== "report") return;
    let last: string | null = null;
    let busy = false;
    const pull = () => {
      if (document.visibilityState === "hidden" || busy) return;
      busy = true;
      api
        .incidentStamps()
        .then(async (stamps) => {
          const sig = Object.entries(stamps).map(([id, v]) => `${id}:${v}`).sort().join("|");
          if (last === null) {
            last = sig; // the initial load already fetched the list
            return;
          }
          if (sig === last) return;
          last = sig;
          setIncidents(await api.listIncidents()); // heavy call, only when something actually changed
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    pull();
    const id = window.setInterval(pull, 4000);
    document.addEventListener("visibilitychange", pull);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [opsPage]);

  useEffect(() => {
    if (booting) return;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preloadPages);
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preloadPages, 400);
    return () => window.clearTimeout(id);
  }, [booting]);

  // Keep the address bar in step with the app so refresh and back/forward land where the user was.
  useEffect(() => {
    const path = buildPath(mode, opsPage, reportId, pitchOpen);
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
  }, [mode, opsPage, reportId, pitchOpen]);

  useEffect(() => {
    const onPop = () => {
      const r = parseRoute(window.location.pathname);
      startNav(() => {
        setMode(r.mode);
        setOpsPage(r.page);
        setReportId(r.reportId);
        setPitchOpen(r.pitch);
      });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    opsPageRef.current = opsPage;
  }, [opsPage]);
  useEffect(() => {
    runIdRef.current = runId;
  }, [runId]);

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
      const es = new EventSource(apiUrl(`/api/incidents/${encodeURIComponent(incidentId)}/stream`));
      sseRef.current = es;

      // Every SSE message means the backend recorded something new. Pull the authoritative record,
      // coalescing bursts (the stream replays all past events on connect) into at most one trailing fetch.
      let pulling = false;
      let dirty = false;
      const pull = async () => {
        if (pulling) {
          dirty = true;
          return;
        }
        pulling = true;
        try {
          const updated = await api.getIncident(incidentId);
          setIncidents((prev) =>
            prev.some((i) => i.incident_id === incidentId)
              ? prev.map((i) => (i.incident_id === incidentId ? updated : i))
              : [updated, ...prev]
          );
        } catch {
          // transient; the next event or the completion refresh will catch up
        } finally {
          pulling = false;
          if (dirty) {
            dirty = false;
            void pull();
          }
        }
      };

      es.onmessage = () => void pull();

      es.addEventListener("complete", async () => {
        setIsStreaming(false);
        es.close();
        sseRef.current = null;
        await refreshAll();
        // The report opens once the workflow canvas has played the run through (openFinishedRun).
        if (opsPageRef.current === "investigation" && runIdRef.current === incidentId) pendingReportRef.current = incidentId;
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

  const beginRun = useCallback(
    (inc: IncidentRecord, submission: SubmissionPayload) => {
      setIncidents((prev) => [inc, ...prev.filter((i) => i.incident_id !== inc.incident_id)]);
      setSubmissions((prev) => ({ ...prev, [inc.incident_id]: submission }));
      setActiveIncidentId(inc.incident_id);
      setRunId(inc.incident_id);
      runIdRef.current = inc.incident_id;
      goTo("agent_ops", "investigation");
      subscribeLive(inc.incident_id);
    },
    [goTo, subscribeLive]
  );

  const handleStart = async (submission: SubmissionPayload) => {
    const { incident } = await api.ingestFlexible(buildPayload(submission), submission.title);
    beginRun(incident, submission);
  };

  const handleStartSample = async (sb: SampleBundleItem) => {
    const inc = await api.ingestBundle(sb.bundle, sb.bundle_id, true);
    beginRun(inc, { title: sb.title, files: { [`${sb.bundle_id}.json`]: JSON.stringify(sb.bundle) } });
  };

  const handleWatchLive = (id: string) => {
    setRunId(id);
    runIdRef.current = id;
    setActiveIncidentId(id);
    goTo("agent_ops", "investigation");
    const inc = incidents.find((i) => i.incident_id === id);
    if (inc && !isTerminal(inc.status)) subscribeLive(id);
  };

  /** Start a fresh intake. If a run is still in flight, just bring it back into view instead of discarding it. */
  const startNew = useCallback(() => {
    const current = incidents.find((i) => i.incident_id === runIdRef.current);
    if (!current || isTerminal(current.status)) {
      setRunId("");
      runIdRef.current = "";
    }
    goTo("agent_ops", "investigation");
  }, [incidents, goTo]);

  const openFinishedRun = useCallback((incidentId: string) => {
    if (pendingReportRef.current !== incidentId) return;
    pendingReportRef.current = "";
    setActiveIncidentId(incidentId);
    startNav(() => {
      setReportId(incidentId);
      setOpsPage("report");
    });
  }, []);

  const pitchActions = useMemo(
    () => ({
      onClose: () => setPitchOpen(false),
      onOpenConsole: () => {
        setPitchOpen(false);
        goTo("agent_ops", "overview");
      },
      onRunInvestigation: () => {
        setPitchOpen(false);
        startNew();
      },
    }),
    [goTo, startNew],
  );

  const openReport = (id: string) => {
    setActiveIncidentId(id);
    startNav(() => {
      setReportId(id);
      setMode("agent_ops");
      setOpsPage("report");
    });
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

  const selectIncidentAndGo = (id: string, _page: OpsPageId) => openReport(id);

  const openIncidentPage = (page: OpsPageId, id: string) => {
    setActiveIncidentId(id);
    startNav(() => {
      setReportId(id);
      setMode("agent_ops");
      setOpsPage(page);
    });
  };
  const handleDecision = async (id: string, decision: ApprovalDecisionType, reviewer: string, notes: string) => {
    await api.submitDecision(id, decision, reviewer, notes);
    await refreshAll();
  };

  const reportIncident = incidents.find((i) => i.incident_id === reportId) ?? null;
  // Resolution and Approvals default to the newest investigation that has something to show.
  const withResolution = incidents.filter((i) => i.resolution);
  const withPackage = incidents.filter((i) => i.approval_package);
  const resolutionIncident = incidents.find((i) => i.incident_id === reportId && i.resolution) ?? withResolution[0] ?? null;
  const approvalIncident = incidents.find((i) => i.incident_id === reportId && i.approval_package) ?? withPackage[0] ?? null;
  const runIncident = incidents.find((i) => i.incident_id === runId) ?? null;


  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <TopProgress active={booting || inflight > 0 || isStreaming || isNavPending} />
      <TopHeader
        mode={mode}
        setMode={goMode}
        onOpenIngest={startNew}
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
            onOpenIngest={startNew}
            onOpenPitch={() => setPitchOpen(true)}
          />
        </main>
      )}

      {pitchOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-[80] bg-canvas" aria-hidden="true" />}>
          <PitchDeck actions={pitchActions} />
        </Suspense>
      )}

      {mode === "agent_ops" && (
        <div className="page-enter flex flex-1 min-h-0">
          <SidebarNav
            activePage={opsPage}
            onSelectPage={(p) => (p === "investigation" ? startNew() : goPage(p))}
            onSwitchMode={goMode}
            totalIncidents={incidents.length}
            pendingApprovals={incidents.filter((i) => i.status === "PENDING_APPROVAL").length}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
          />
          <main ref={mainRef} className="dot-grid flex-1 min-w-0 p-5 sm:p-7 lg:p-9 overflow-y-auto">
            <div className="max-w-7xl mx-auto space-y-6">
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
                          onOpenIngest={startNew}
                        />
                      )}
                      {opsPage === "connectors" && (
                        <Connectors connectors={connectors} onTestConnector={handleTestConnector} />
                      )}
                      {opsPage === "investigation" && (
                        <NewInvestigation
                  onRunSettled={openFinishedRun}
                          run={runIncident}
                          isStreaming={isStreaming}
                          sampleBundles={sampleBundles}
                          onStart={handleStart}
                          onStartSample={handleStartSample}
                          onReset={startNew}
                          onOpenReport={openReport}
                        />
                      )}
                      {opsPage === "report" &&
                        (reportIncident ? (
                          <InvestigationReport
                            incident={reportIncident}
                            submission={submissions[reportIncident.incident_id] ?? null}
                            onNew={startNew}
                            onWatchLive={handleWatchLive}
                            onBack={() => setReportId("")}
                            onOpenResolution={(id) => openIncidentPage("resolution", id)}
                          />
                        ) : (
                          <IncidentHistory incidents={incidents} onOpenReport={openReport} onNew={startNew} />
                        ))}
                      {opsPage === "resolution" && (
                        <Resolution
                          incident={resolutionIncident}
                          incidents={withResolution}
                          onSelect={(id) => openIncidentPage("resolution", id)}
                          onOpenApproval={(id) => openIncidentPage("approval", id)}
                          onOpenReport={openReport}
                        />
                      )}
                      {opsPage === "approval" && (
                        <ApprovalCentre
                          incident={approvalIncident}
                          incidents={withPackage}
                          onSelect={(id) => openIncidentPage("approval", id)}
                          onOpenResolution={(id) => openIncidentPage("resolution", id)}
                          onDecision={handleDecision}
                        />
                      )}
                      {opsPage === "audit" && <AuditLog audit={audit} />}
                      {opsPage === "configure" && (
                        <Configure
                          config={config}
                          llmStatus={llmStatus}
                          playbooks={playbooks}
                          onSaveConfig={handleSaveConfig}
                          onSaveApiKey={handleSaveApiKey}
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

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        incidents={incidents}
        onNavigate={goTo}
        onSelectIncident={selectIncidentAndGo}
        onOpenIngest={startNew}
      />
    </div>
  );
}

export default App;
