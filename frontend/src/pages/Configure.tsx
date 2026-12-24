import { PageHeader } from "../components/PageHeader";
import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Lock, Plus, Save, Settings } from "lucide-react";
import type { LlmStatus, PlatformConfig, PlaybookDefinition } from "../types";

export function Configure({
  config,
  llmStatus,
  playbooks,
  onSaveConfig,
  onSaveApiKey,
  onAddPlaybook,
}: {
  config: PlatformConfig | null;
  llmStatus: LlmStatus | null;
  playbooks: PlaybookDefinition[];
  onSaveConfig: (cfg: PlatformConfig) => Promise<void>;
  onSaveApiKey: (provider: string, apiKey: string) => Promise<void>;
  onAddPlaybook: (pb: PlaybookDefinition) => Promise<void>;
}) {
  const [draft, setDraft] = useState<PlatformConfig | null>(config);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [apiKeyProvider, setApiKeyProvider] = useState<"gemini" | "openai">("gemini");
  const [savingKey, setSavingKey] = useState(false);
  const [newClassId, setNewClassId] = useState("");
  const [newClassName, setNewClassName] = useState("");
  const [newKeywords, setNewKeywords] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newFixType, setNewFixType] = useState<PlaybookDefinition["default_fix_type"]>("config_change");

  React.useEffect(() => {
    if (config) setDraft(config);
  }, [config]);

  if (!draft) return null;

  const saveCfg = async () => {
    await onSaveConfig(draft);
    setSavedBanner("Platform settings saved & recorded in Audit Log.");
    setTimeout(() => setSavedBanner(null), 3500);
  };

  const submitApiKey = async () => {
    if (!apiKeyInput.trim()) return;
    setSavingKey(true);
    try {
      await onSaveApiKey(apiKeyProvider, apiKeyInput.trim());
      setApiKeyInput("");
      setSavedBanner(`${apiKeyProvider.toUpperCase()} API key configured locally in .env and LLM agent mode enabled.`);
      setTimeout(() => setSavedBanner(null), 4000);
    } finally {
      setSavingKey(false);
    }
  };

  const submitPlaybook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassId.trim() || !newClassName.trim()) return;
    await onAddPlaybook({
      class_id: newClassId.trim().toLowerCase().replaceAll(" ", "_"),
      class_number: playbooks.filter((p) => !p.is_fallback).length + 1,
      name: newClassName.trim(),
      description: newDesc.trim() || `Custom playbook for ${newClassName}`,
      version: "1.0.0",
      is_fallback: false,
      signal_keywords: newKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      preferred_tools: ["query_logs", "fetch_metrics", "trace_lineage", "read_git_diff", "fetch_config_history"],
      diagnostic_checks: ["Verify anomaly telemetry", "Check upstream changes and lineage"],
      hypothesis_templates: [
        {
          title: `Upstream regression in ${newClassName.trim()}`,
          description: "Retrieved telemetry indicates fault matching custom playbook keywords.",
        },
      ],
      default_fix_type: newFixType,
      min_evidence_for_confidence: 3,
      escalation_threshold: 0.55,
    });
    setNewClassId("");
    setNewClassName("");
    setNewKeywords("");
    setNewDesc("");
    setSavedBanner("New failure-class playbook registered cleanly without modifying agent code!");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        page="configure"
        section="Governance"
        title="Configure Engine & Playbooks"
        icon={<Settings className="size-6 text-mute-2" />}
        description="Reproducible engine parameters, investigation budgets, security policies, and runtime failure-class playbooks."
        actions={
          <button
            type="button"
            onClick={saveCfg}
            className="px-4 py-2.5 rounded-xl bg-ink hover:bg-ink-hover text-canvas font-semibold text-[13px] flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <Save className="w-4 h-4" />
            Save Configuration
          </button>
        }
      />

      {savedBanner && (
        <div className="p-4 rounded-xl bg-inset border border-line text-sm text-ink-2 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-mute" />
          {savedBanner}
        </div>
      )}

      {/* Engine, Budgets, Guardrails */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-[13px]">
        <div className="p-6 rounded-xl panel-surface space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">LLM Agents & Reproducibility</h2>
            {llmStatus?.key_configured ? (
              <span className="px-2.5 py-0.5 rounded-full bg-inset border border-line text-mute font-mono text-[11px] font-semibold">
                LLM LIVE ({llmStatus.provider.toUpperCase()})
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-inset border border-line text-mute font-mono text-[11px] font-semibold">
                NO KEY · FALLBACK
              </span>
            )}
          </div>

          {llmStatus && !llmStatus.key_configured && (
            <div className="p-3 rounded-xl bg-inset border border-line text-ink-2 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-mute" />
              <span>
                Add a <strong>Gemini</strong> or <strong>OpenAI</strong> API key below (or in <code>.env</code>) to run full live LLM multi-agent reasoning across Detection, Hypothesis/Challenger, and RCA.
              </span>
            </div>
          )}

          <div>
            <label className="block text-mute font-medium mb-1">Reasoning Engine Mode</label>
            <select
              value={draft.engine_mode}
              onChange={(e) => setDraft({ ...draft, engine_mode: e.target.value as PlatformConfig["engine_mode"] })}
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
            >
              <option value="gemini_agentic">Gemini LLM Multi-Agent Pipeline (Primary)</option>
              <option value="openai_agentic">OpenAI LLM Multi-Agent Pipeline (Primary)</option>
              <option value="gemini_augmented">Gemini Augmented Hybrid</option>
              <option value="openai_augmented">OpenAI Augmented Hybrid</option>
            </select>
          </div>
          <div>
            <label className="block text-mute font-medium mb-1">LLM Model ID</label>
            {(() => {
              const isOpenAI = draft.engine_mode.startsWith("openai");
              const known = isOpenAI
                ? ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"]
                : ["gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-3.1-pro-preview", "gemini-2.5-pro", "gemini-flash-latest"];
              const options = known.includes(draft.llm_model_id) ? known : [draft.llm_model_id, ...known];
              return (
                <select
                  value={draft.llm_model_id}
                  onChange={(e) => setDraft({ ...draft, llm_model_id: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
                >
                  {options.map((m) => (
                    <option key={m} value={m}>{m}{m === known[0] ? "  (recommended)" : ""}</option>
                  ))}
                </select>
              );
            })()}
          </div>
          <div className="p-3.5 rounded-xl panel-inset space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink">
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-accent-soft" />
                Configure Local LLM API Key
              </span>
              <span className="font-mono text-[11px] text-mute-2">Saved to .env</span>
            </div>
            <div className="flex gap-2">
              <select
                value={apiKeyProvider}
                onChange={(e) => setApiKeyProvider(e.target.value as "gemini" | "openai")}
                className="px-2.5 py-1.5 rounded-lg bg-surface border border-line-strong text-xs font-medium text-ink"
              >
                <option value="gemini">Gemini</option>
                <option value="openai">OpenAI</option>
              </select>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={apiKeyProvider === "gemini" ? "Paste GEMINI_API_KEY..." : "Paste OPENAI_API_KEY..."}
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-surface border border-line-strong text-xs font-mono text-ink"
              />
              <button
                type="button"
                disabled={!apiKeyInput.trim() || savingKey}
                onClick={submitApiKey}
                className="px-3 py-1.5 rounded-lg bg-ink hover:bg-ink disabled:opacity-40 text-canvas text-xs font-semibold cursor-pointer"
              >
                {savingKey ? "Saving..." : "Set Key"}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-mute font-medium mb-1">Seed</label>
              <input
                type="number"
                value={draft.seed}
                onChange={(e) => setDraft({ ...draft, seed: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-mute font-medium mb-1">Temperature</label>
              <input
                type="number"
                step="0.1"
                value={draft.temperature}
                onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>

        <div className="p-6 rounded-xl panel-surface space-y-4">
          <h2 className="text-base font-bold text-ink">Budgets & Thresholds</h2>
          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block text-mute font-medium mb-1">Max Wall-Clock (s)</label>
              <input
                type="number"
                value={draft.max_wall_clock_seconds}
                onChange={(e) => setDraft({ ...draft, max_wall_clock_seconds: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-mute font-medium mb-1">Max Loops</label>
              <input
                type="number"
                value={draft.max_investigation_loops}
                onChange={(e) => setDraft({ ...draft, max_investigation_loops: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-mute font-medium mb-1">Max Tool Calls</label>
              <input
                type="number"
                value={draft.max_tool_calls_per_incident}
                onChange={(e) => setDraft({ ...draft, max_tool_calls_per_incident: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-mute font-medium mb-1">Escalate Threshold</label>
              <input
                type="number"
                step="0.05"
                value={draft.confidence_escalation_threshold}
                onChange={(e) => setDraft({ ...draft, confidence_escalation_threshold: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>

        <div className="p-6 rounded-xl panel-surface space-y-3">
          <h2 className="text-base font-bold text-ink">Security Policies</h2>
          {[
            { key: "enable_secret_redaction", label: "Mask Secrets, Tokens & PII" },
            { key: "enable_prompt_injection_detection", label: "Quarantine Prompt Injections" },
            { key: "enforce_read_only_tools", label: "Enforce Read-Only Tool Proxy" },
            { key: "include_counterfactual_stretch", label: "Include Counterfactual Simulation" },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between p-3 rounded-xl panel-inset cursor-pointer"
            >
              <span className="text-ink font-medium">{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(draft[item.key as keyof PlatformConfig])}
                onChange={(e) => setDraft({ ...draft, [item.key]: e.target.checked })}
                className="accent-[var(--color-accent-soft)] w-4 h-4"
              />
            </label>
          ))}
          <div className="p-3 rounded-xl bg-inset border border-line text-mute flex items-center gap-2 font-mono text-xs font-semibold">
            <Lock className="w-4 h-4" />
            Mandatory Human Gate: LOCKED ON
          </div>
        </div>
      </div>

      {/* Playbooks Registry + Add New Playbook */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 p-6 rounded-xl panel-surface space-y-4">
          <h2 className="text-base font-bold text-ink">
            Failure-Class Playbooks ({playbooks.length} registered)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[440px] overflow-y-auto pr-1">
            {playbooks.map((pb) => (
              <div key={pb.class_id} className="p-4 rounded-xl panel-inset space-y-2 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink">
                    {pb.class_number ? `#${pb.class_number} ` : ""}
                    {pb.name}
                  </span>
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-surface border border-line text-accent-soft">
                    v{pb.version}
                  </span>
                </div>
                <p className="text-mute leading-snug text-xs">{pb.description}</p>
                <div className="font-mono text-xs text-mute-3 pt-1">
                  Tools: {pb.preferred_tools.slice(0, 4).join(", ")}
                </div>
              </div>
            ))}
          </div>
          <div className="p-4 rounded-xl bg-surface-1 border border-line text-xs text-mute space-y-1">
            <div className="font-mono font-bold uppercase text-mute-2">
              Add a Failure Class Without Rewriting Agents
            </div>
            <p className="leading-relaxed">
              Submit the form or call <code className="text-accent-soft font-semibold">POST /api/playbooks</code> with{" "}
              <code className="text-ink">class_id</code>, <code className="text-ink">signal_keywords</code>,{" "}
              <code className="text-ink">preferred_tools</code>, and <code className="text-ink">default_fix_type</code>.
              Unmatched signals route automatically to <code className="text-mute font-semibold">generic_fallback</code>.
            </p>
          </div>
        </div>

        <form onSubmit={submitPlaybook} className="lg:col-span-4 p-6 rounded-xl panel-surface space-y-3.5 text-[13px]">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <Plus className="w-4 h-4 text-accent-soft" />
            Add Failure Class
          </h2>
          <p className="text-xs text-mute-2">
            Register a new failure playbook dynamically at runtime.
          </p>
          <div>
            <label className="block text-mute font-medium mb-1">Class ID</label>
            <input
              required
              value={newClassId}
              onChange={(e) => setNewClassId(e.target.value)}
              placeholder="e.g. streaming_watermark_skew"
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-mute font-medium mb-1">Display Name</label>
            <input
              required
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="e.g. Streaming Watermark Skew"
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-mute font-medium mb-1">Signal Keywords (comma-separated)</label>
            <input
              value={newKeywords}
              onChange={(e) => setNewKeywords(e.target.value)}
              placeholder="watermark, late event, flink"
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink font-mono focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-mute font-medium mb-1">Default Fix Type</label>
            <select
              value={newFixType}
              onChange={(e) => setNewFixType(e.target.value as PlaybookDefinition["default_fix_type"])}
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
            >
              <option value="config_change">config_change</option>
              <option value="code_change">code_change</option>
              <option value="infrastructure">infrastructure</option>
              <option value="permission">permission</option>
              <option value="data_correction">data_correction</option>
              <option value="escalate">escalate</option>
            </select>
          </div>
          <div>
            <label className="block text-mute font-medium mb-1">Description</label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-inset border border-line-strong text-ink focus:outline-none focus:border-accent"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-ink hover:bg-ink-hover text-canvas font-semibold cursor-pointer transition-colors"
          >
            Register Playbook Dynamically
          </button>
        </form>
      </div>
    </div>
  );
}
