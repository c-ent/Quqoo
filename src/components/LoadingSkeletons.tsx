import type { ReactNode } from "react";

function SkeletonBar({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-[var(--surface-elevated)] ${className}`}
    />
  );
}

function SkeletonAppFrame({
  activeRoute,
  children,
}: {
  activeRoute: "overview" | "history";
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      aria-label={activeRoute === "overview" ? "Loading accounts" : "Loading history"}
      className="flex min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)]"
    >
      {/* Desktop rail skeleton */}
      <aside className="hidden w-56 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--surface-rail)] lg:block">
        <div className="flex h-14 items-center gap-2.5 border-b border-[var(--border-subtle)] px-4">
          <SkeletonBar className="h-6 w-6 rounded-md" />
          <SkeletonBar className="h-4 w-16" />
        </div>
        <div className="space-y-2 p-3">
          <SkeletonBar className="h-10 w-full rounded-lg" />
          <SkeletonBar className="h-10 w-full rounded-lg" />
        </div>
        <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-4">
          <SkeletonBar className="h-3 w-20" />
          <SkeletonBar className="h-8 w-full rounded-lg" />
          <SkeletonBar className="h-8 w-full rounded-lg" />
          <SkeletonBar className="h-8 w-full rounded-lg" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <SkeletonBar className="h-5 w-24" />
            <SkeletonBar className="hidden h-4 w-32 sm:block" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBar className="h-9 w-28 rounded-lg" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}

export function AccountsDashboardSkeleton() {
  return (
    <SkeletonAppFrame activeRoute="overview">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {/* Provider filter pills */}
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBar className="h-8 w-16 rounded-full" />
            <SkeletonBar className="h-8 w-24 rounded-full" />
            <SkeletonBar className="h-8 w-20 rounded-full" />
            <SkeletonBar className="h-8 w-24 rounded-full" />
          </div>

          {/* Account matrix card */}
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="flex items-center gap-2">
                <SkeletonBar className="h-4 w-4 rounded" />
                <SkeletonBar className="h-4 w-28" />
              </div>
              <SkeletonBar className="h-4 w-14" />
            </div>

            <div className="divide-y divide-[var(--border-subtle)]/70">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="grid grid-cols-1 gap-3 px-4 py-3.5 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1.25fr)_minmax(136px,1fr)_minmax(116px,0.85fr)_152px] md:items-center"
                >
                  <div className="flex items-center gap-2.5">
                    <SkeletonBar className="h-7 w-7 rounded-lg" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <SkeletonBar className="h-3.5 w-36" />
                      <SkeletonBar className="h-3 w-20" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <SkeletonBar className="h-3.5 w-24" />
                    <SkeletonBar className="h-3 w-16" />
                  </div>
                  <div className="space-y-1.5">
                    <SkeletonBar className="h-2 w-full rounded-full" />
                    <SkeletonBar className="h-3 w-16" />
                  </div>
                  <SkeletonBar className="h-3.5 w-20" />
                  <div className="flex justify-end gap-1.5">
                    <SkeletonBar className="h-8 w-20 rounded-md" />
                    <SkeletonBar className="h-8 w-8 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right rail skeleton */}
        <div className="hidden space-y-4 xl:block">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <SkeletonBar className="h-4 w-28" />
            <SkeletonBar className="h-10 w-full rounded-lg" />
            <SkeletonBar className="h-24 w-full rounded-lg" />
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <SkeletonBar className="h-4 w-32" />
            <SkeletonBar className="h-14 w-full rounded-lg" />
            <SkeletonBar className="h-14 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </SkeletonAppFrame>
  );
}

export function HistoryListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading history entries"
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)]"
    >
      <div className="divide-y divide-[var(--border-subtle)]/70">
        {[0, 1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
          >
            <div className="flex min-w-0 items-center gap-3">
              <SkeletonBar className="h-8 w-8 rounded-lg" />
              <div className="space-y-1.5">
                <SkeletonBar className="h-3.5 w-40" />
                <SkeletonBar className="h-3 w-28" />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <SkeletonBar className="h-5 w-16 rounded-full" />
              <SkeletonBar className="h-4 w-14" />
              <SkeletonBar className="h-3.5 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HistoryPageSkeleton() {
  return (
    <SkeletonAppFrame activeRoute="history">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((card) => (
            <div
              key={card}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-2"
            >
              <SkeletonBar className="h-3 w-24" />
              <SkeletonBar className="h-6 w-16" />
              <SkeletonBar className="h-3 w-32" />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3">
          <SkeletonBar className="h-10 w-48 rounded-lg" />
          <SkeletonBar className="h-10 w-36 rounded-lg" />
        </div>

        <HistoryListSkeleton />
      </div>
    </SkeletonAppFrame>
  );
}
