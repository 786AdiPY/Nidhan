import React from "react";
import { PixelText } from "./PixelText";

/** Page order, shared by the sidebar index, page headers and the workbench eyebrow. */
export const PAGE_INDEX: Record<string, string> = {
  investigation: "01",
  report: "02",
  history: "03",
  audit: "04",
  configure: "05",
  // Legacy console pages (hidden from navigation until Level 02).
  overview: "06",
  inbox: "07",
  remediation: "08",
  resolution: "08",
  approval: "09",
  connectors: "10",
  testing: "11",
};

/**
 * Console page header: mono index + section, display title, hairline with the
 * blue tick, and the page's pixel numeral — the landing page's language, indoors.
 */
export function PageHeader({
  page,
  section,
  title,
  description,
  icon,
  actions,
}: {
  page: keyof typeof PAGE_INDEX;
  section: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const index = PAGE_INDEX[page];
  return (
    <header className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="min-w-0 max-w-3xl">
          <p className="eyebrow">
            <span className="mr-3 text-accent">{index}</span>
            {section}
          </p>
          <h1 className="mt-3 flex items-center gap-3 text-[clamp(26px,2.4vw,34px)] font-medium leading-[1.08] tracking-[-0.035em] text-strong">
            {icon}
            {title}
          </h1>
          {description && <p className="mt-2.5 text-sm leading-relaxed text-mute">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {actions}
          <PixelText text={index} aria-hidden className="hidden h-9 w-auto text-line-strong xl:block" />
        </div>
      </div>
      <div className="hair-tick" />
    </header>
  );
}
