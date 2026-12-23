import React from "react";

/** Line-art empty state: a small lighthouse sweeping a quiet sea. */
export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <svg viewBox="0 0 200 96" className="h-24 w-auto" fill="none" stroke="var(--scene-ink)" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M0 70 H200" strokeOpacity="0.5" />
        <path d="M76 70 L84 30 H100 L108 70 Z" fill="var(--scene-bg)" />
        <path d="M82 50 H102 M79 62 H105" strokeOpacity="0.5" />
        <path d="M82 30 H102 M85 22 H99 V30 M83 22 C86 14 92 12 92 12 C92 12 98 14 101 22 Z" fill="var(--scene-bg)" />
        <path d="M92 12 V6" />
        <path d="M99 24 L190 8 M99 24 L190 44" stroke="var(--color-accent)" strokeOpacity="0.7" className="beam" style={{ "--ox": "99px", "--oy": "24px" } as React.CSSProperties} />
        <circle cx="92" cy="24" r="2" fill="var(--color-accent)" stroke="none" />
        {[78, 86, 94].map((y, i) => (
          <path key={y} d={`M${20 + i * 26} ${y} q8 -3 16 0 t16 0 t16 0`} stroke={i === 1 ? "var(--color-accent)" : "var(--scene-ink)"} strokeOpacity={i === 1 ? 0.7 : 0.35} />
        ))}
      </svg>
      <div>
        <p className="text-sm font-medium text-ink">{title}</p>
        {hint && <p className="mt-1 text-xs text-mute-2">{hint}</p>}
      </div>
    </div>
  );
}
