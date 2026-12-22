import React, { useState } from "react";
import { CheckCircle2, Lock, Plus, Save, Settings } from "lucide-react";
import type { PlatformConfig, PlaybookDefinition } from "../types";

export function Configure({
  config,
  playbooks,
  onSaveConfig,
  onAddPlaybook,
}: {
  config: PlatformConfig | null;
  playbooks: PlaybookDefinition[];
  onSaveConfig: (cfg: PlatformConfig) => Promise<void>;
  onAddPlaybook: (pb: PlaybookDefinition) => Promise<void>;
}) {
  const [draft, setDraft] = useState<PlatformConfig | null>(config);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <Settings className="w-5 h-5 text-cyan-400" />
            Configure Engine, Budgets, Guardrails & Playbooks
          </h1>
          <p className="text-xs text-slate-400">
            Reproducible run parameters, per-incident investigation budgets, redaction policies, and extensible failure-class playbooks.
          </p>
        </div>
        <button
          type="button"
          onClick={saveCfg}
          className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          Save Configuration
        </button>
      </div>

      {savedBanner && (
        <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {savedBanner}
        </div>
      )}

      {/* Engine, Budgets, Guardrails */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Model & Reproducibility</h2>
          <div>
            <label className="block text-slate-400 mb-1">Reasoning Engine Mode</label>
            <select
              value={draft.engine_mode}
              onChange={(e) => setDraft({ ...draft, engine_mode: e.target.value as PlatformConfig["engine_mode"] })}
              className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
            >
              <option value="deterministic_framework">Deterministic Offline Framework (Zero-Key)</option>
              <option value="gemini_augmented">Gemini API Augmented (Sanitized Context)</option>
              <option value="openai_augmented">OpenAI API Augmented (Sanitized Context)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">LLM Model ID (when augmented)</label>
            <input
              value={draft.llm_model_id}
              onChange={(e) => setDraft({ ...draft, llm_model_id: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Seed</label>
              <input
                type="number"
                value={draft.seed}
                onChange={(e) => setDraft({ ...draft, seed: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Temperature</label>
              <input
                type="number"
                step="0.1"
                value={draft.temperature}
                onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Budgets & Escalation Thresholds</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Max Wall-Clock (s)</label>
              <input
                type="number"
                value={draft.max_wall_clock_seconds}
                onChange={(e) => setDraft({ ...draft, max_wall_clock_seconds: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Investigation Loops</label>
              <input
                type="number"
                value={draft.max_investigation_loops}
                onChange={(e) => setDraft({ ...draft, max_investigation_loops: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Tool Calls</label>
              <input
                type="number"
                value={draft.max_tool_calls_per_incident}
                onChange={(e) => setDraft({ ...draft, max_tool_calls_per_incident: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Confidence Escalate Threshold</label>
              <input
                type="number"
                step="0.05"
                value={draft.confidence_escalation_threshold}
                onChange={(e) => setDraft({ ...draft, confidence_escalation_threshold: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Guardrails & Security Policies</h2>
          {[
            { key: "enable_secret_redaction", label: "Mask Secrets, Tokens & PII Before Packaging" },
            { key: "enable_prompt_injection_detection", label: "Quarantine Prompt Injection in Untrusted Data" },
            { key: "enforce_read_only_tools", label: "Enforce Read-Only Tool Execution Proxy" },
            { key: "include_counterfactual_stretch", label: "Include Counterfactual Simulation (Stretch)" },
          ].map((item) => (
            <label key={item.key} className="flex items-center justify-between p-2.5 rounded-lg bg-[#090D16] border border-slate-800 cursor-pointer">
              <span className="text-slate-200">{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(draft[item.key as keyof PlatformConfig])}
                onChange={(e) => setDraft({ ...draft, [item.key]: e.target.checked })}
                className="accent-cyan-500"
              />
            </label>
          ))}
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 flex items-center gap-2 font-mono text-[11px]">
            <Lock className="w-3.5 h-3.5" />
            Mandatory Human Gate: LOCKED ON
          </div>
        </div>
      </div>

      {/* Playbooks Registry + Add New Playbook */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Failure-Class Playbooks ({playbooks.length} registered: 9 core + generic fallback + custom)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
            {playbooks.map((pb) => (
              <div key={pb.class_id} className="p-3.5 rounded-xl bg-[#090D16] border border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">
                    {pb.class_number ? `#${pb.class_number} ` : ""}
                    {pb.name}
                  </span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                    v{pb.version}
                  </span>
                </div>
                <p className="text-slate-400 leading-snug">{pb.description}</p>
                <div className="font-mono text-[10px] text-slate-500 pt-1">
                  Tools: {pb.preferred_tools.slice(0, 4).join(", ")}
                </div>
              </div>
            ))}
          </div>
          <div className="p-3 rounded-lg bg-[#070B12] border border-slate-800 text-[11px] text-slate-300 space-y-1">
            <div className="font-mono text-[10px] uppercase text-cyan-400">
              How to Add a Failure Class Without Rewriting Agents
            </div>
            <p className="text-slate-400">
              Use the form on the right or <code className="text-cyan-300">POST /api/playbooks</code> with{" "}
              <code className="text-slate-200">class_id</code>, <code className="text-slate-200">signal_keywords</code>,{" "}
              <code className="text-slate-200">preferred_tools</code>, and <code className="text-slate-200">default_fix_type</code>.
              Unmatched signals automatically route to <code className="text-amber-300">generic_fallback</code>.
            </p>
          </div>
        </div>

        <form onSubmit={submitPlaybook} className="lg:col-span-4 p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-cyan-400" />
            Add Failure Class (No Code Rewrite)
          </h2>
          <p className="text-slate-400">
            Demonstrates framework extensibility: register a new failure playbook dynamically at runtime.
          </p>
          <div>
            <label className="block text-slate-400 mb-1">Class ID</label>
            <input
              required
              value={newClassId}
              onChange={(e) => setNewClassId(e.target.value)}
              placeholder="e.g. streaming_watermark_skew"
              className="w-full px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Display Name</label>
            <input
              required
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="e.g. Streaming Watermark Skew"
              className="w-full px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Signal Keywords (comma-separated)</label>
            <input
              value={newKeywords}
              onChange={(e) => setNewKeywords(e.target.value)}
              placeholder="watermark, late event, flink"
              className="w-full px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Default Fix Type</label>
            <select
              value={newFixType}
              onChange={(e) => setNewFixType(e.target.value as PlaybookDefinition["default_fix_type"])}
              className="w-full px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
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
            <label className="block text-slate-400 mb-1">Description</label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-700 text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
          >
            Register Playbook Dynamically
          </button>
        </form>
      </div>
    </div>
  );
}
