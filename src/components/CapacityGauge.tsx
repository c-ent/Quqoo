"use client";

import type { QuotaStatus } from "@/domain/quota";

export interface CapacityGaugeProps {
  percent: number;
  status: QuotaStatus;
  label?: string;
  size?: "sm" | "md";
}

const STATUS_BAR_VAR: Record<QuotaStatus, string> = {
  Available: "var(--status-available)",
  Low: "var(--status-low)",
  "Cooling Down": "var(--status-cooling)",
};

export function CapacityGauge({
  percent,
  status,
  label = "Quota capacity",
  size = "sm",
}: CapacityGaugeProps) {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const displayWidth = clamped > 0 && clamped < 3 ? 3 : clamped;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`w-full overflow-hidden rounded-full bg-(--surface-inset) ${
        size === "md" ? "h-2" : "h-1.5"
      }`}
    >
      <div
        aria-hidden="true"
        className="h-full rounded-full transition-[width] duration-300 ease-out"
        style={{
          width: `${displayWidth}%`,
          backgroundColor: STATUS_BAR_VAR[status],
        }}
      />
    </div>
  );
}
