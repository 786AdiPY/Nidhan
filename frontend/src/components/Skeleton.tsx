import { useCountUp } from "../hooks/motion";

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

/** Generic page placeholder used while data or a lazy route chunk is loading. */
export function PageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label="Loading">
      <div className="space-y-2.5">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="panel-surface rounded-xl p-5 space-y-3">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ))}
      </div>
      <div className="panel-surface rounded-xl p-6 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

/** Mirrors the Operations Overview layout so the page doesn't shift when data arrives. */
export function OpsOverviewSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label="Loading operations overview">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-36 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="panel-surface rounded-xl p-5 space-y-3">
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="panel-surface rounded-xl p-5 space-y-3">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-full rounded-full" />
            {[0, 1, 2, 3].map((j) => (
              <Skeleton key={j} className="h-8 w-full" />
            ))}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 panel-surface rounded-xl p-6 space-y-3">
          <Skeleton className="h-5 w-64" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[76px] w-full" />
          ))}
        </div>
        <div className="lg:col-span-5 panel-surface rounded-xl p-6 space-y-3">
          <Skeleton className="h-5 w-48" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

/** Thin indeterminate bar pinned to the top of the viewport; fades in and out. */
export function TopProgress({ active }: { active: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden pointer-events-none transition-opacity duration-300 ${
        active ? "opacity-100" : "opacity-0"
      }`}
    >
      <div className={`h-full w-1/3 bg-[#4489BE] ${active ? "top-progress-bar" : ""}`} />
    </div>
  );
}

/** Integer that counts up to its value. */
export function CountUp({ value }: { value: number }) {
  const v = useCountUp(value);
  return <>{v}</>;
}
