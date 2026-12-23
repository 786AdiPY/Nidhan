import React, { useState } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";

export function DiffViewer({ diff, title }: { diff: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  const lines = (diff || "").split("\n");

  const copyDiff = async () => {
    try {
      await navigator.clipboard.writeText(diff || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="rounded-xl border border-line bg-surface overflow-hidden shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-line bg-inset">
        <span className="font-mono text-xs font-semibold text-ink">{title || "Proposed Patch Preview"}</span>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={copyDiff}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface hover:bg-canvas border border-line-strong text-ink font-mono text-xs cursor-pointer transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-accent" />}
            {copied ? "Copied" : "Copy Patch"}
          </button>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30">
            <ShieldCheck className="w-3.5 h-3.5" />
            PROPOSED — NOT APPLIED
          </span>
        </div>
      </div>
      <div className="p-4 overflow-x-auto font-mono text-[13px] leading-6 bg-surface-1">
        {lines.map((line, i) => {
          let cls = "text-ink-2";
          if (line.startsWith("+") && !line.startsWith("+++")) {
            cls = "bg-emerald-500/10 text-emerald-300 border-l-2 border-emerald-600";
          } else if (line.startsWith("-") && !line.startsWith("---")) {
            cls = "bg-rose-500/10 text-rose-300 border-l-2 border-rose-600";
          } else if (line.startsWith("@@") || line.startsWith("#")) {
            cls = "text-accent-soft font-semibold";
          }
          return (
            <div key={i} className={`flex items-start gap-3 px-2.5 rounded ${cls} whitespace-pre`}>
              <span className="select-none text-xs text-mute-3 w-7 text-right shrink-0">{i + 1}</span>
              <span>{line || " "}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
