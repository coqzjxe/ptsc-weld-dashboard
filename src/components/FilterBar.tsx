"use client";
import { ALL } from "@/lib/aggregate";
import { monthLabel, shortCrew } from "@/lib/format";
import { Dataset, Filters } from "@/lib/types";

export default function FilterBar({ ds, months, filters, onChange }: { ds: Dataset; months: string[]; filters: Filters; onChange: (f: Filters) => void }) {
  const set = (k: keyof Filters, v: string) => onChange({ ...filters, [k]: v });
  const dirty = filters.project !== ALL || filters.crew !== ALL || filters.joint !== ALL || filters.welder !== "";
  return (
    <div className="card flex flex-wrap items-end gap-3 px-4 py-3">
      <Field label="Tháng">
        <select className="sel" value={filters.month} onChange={(e) => set("month", e.target.value)}>
          <option value={ALL}>Tất cả</option>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </Field>
      <Field label="Dự án">
        <select className="sel" value={filters.project} onChange={(e) => set("project", e.target.value)}>
          <option value={ALL}>Tất cả dự án</option>
          {ds.projects.map((p) => <option key={p.project_id} value={p.project_id}>{p.project_id} – {p.project_name}</option>)}
        </select>
      </Field>
      <Field label="Tổ hàn">
        <select className="sel" value={filters.crew} onChange={(e) => set("crew", e.target.value)}>
          <option value={ALL}>Tất cả tổ</option>
          {ds.crews.map((c) => <option key={c.crew_id} value={c.crew_id}>{shortCrew(c.crew_name)}</option>)}
        </select>
      </Field>
      {dirty && (
        <button className="btn" onClick={() => onChange({ month: filters.month, project: ALL, crew: ALL, joint: ALL, welder: "" })}>✕ Xóa lọc</button>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
