"use client";
import { ReactNode } from "react";
import { STATUS } from "@/lib/format";

export function Card({ title, right, children, className = "", sub }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; sub?: ReactNode }) {
  return (
    <section className={`card ${className}`}>
      {title !== undefined && (
        <div className="card-h">
          <div>
            <h3 className="card-t">{title}</h3>
            {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
          </div>
          {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Kpi({ label, value, unit, sub, hint, tone }: { label: string; value: string; unit?: string; sub?: ReactNode; hint?: string; tone?: "good" | "warning" | "critical" }) {
  const bar = tone ? STATUS[tone] : "#257de0";
  return (
    <div className={`card relative overflow-hidden p-4 ${hint ? "cursor-help" : ""}`} title={hint}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: bar }} />
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tabular-nums text-slate-900">{value}</span>
        {unit && <span className="text-sm text-slate-500">{unit}</span>}
      </div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

type Tone = "good" | "warning" | "serious" | "critical" | "neutral";
const ICON: Record<Tone, string> = { good: "●", warning: "▲", serious: "◆", critical: "✖", neutral: "○" };
export function StatusChip({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-slate-700" style={{ borderColor: STATUS[tone], background: STATUS[tone] + "1f" }}>
      <span aria-hidden style={{ color: STATUS[tone] }}>{ICON[tone]}</span>{label}
    </span>
  );
}

export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />{i.label}
        </span>
      ))}
    </div>
  );
}

export function Empty({ text = "Không có dữ liệu cho bộ lọc hiện tại." }: { text?: string }) {
  return <div className="py-10 text-center text-sm text-slate-500">{text}</div>;
}

export function TooltipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-slate-800">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            {r.color && <span className="inline-block h-2 w-2 rounded-sm" style={{ background: r.color }} />}{r.label}
          </span>
          <span className="font-medium tabular-nums text-slate-900">{r.value}</span>
        </div>
      ))}
    </div>
  );
}
