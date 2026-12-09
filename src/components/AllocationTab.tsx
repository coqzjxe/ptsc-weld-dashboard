"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ALL, crewCapacity, CrewCapacity, LOAD_LABEL, LoadStatus, welderLoads, welderNormalKgDay, workdaysInMonth,
} from "@/lib/aggregate";
import { fmt, monthLabel, pct, PLAN_COLOR, ACTUAL_COLOR, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { Dataset, Filters, Welder } from "@/lib/types";
import { Card, Empty, Legend, StatusChip, TooltipBox } from "./ui";

const STATUS_TONE: Record<LoadStatus, "critical" | "good" | "warning"> = { overload: "critical", balanced: "good", under: "warning" };
const procOf = (q: string) => q.split("-")[0].toUpperCase();

export default function AllocationTab({ ds, filters, months }: { ds: Dataset; filters: Filters; months: string[] }) {
  const planMonths = Array.from(new Set(ds.plans.map((p) => p.month))).sort();
  const month = filters.month !== ALL ? filters.month : planMonths[planMonths.length - 1] ?? months[months.length - 1];
  const [statusF, setStatusF] = useState<string>(ALL);
  const [skillF, setSkillF] = useState<string>(ALL);

  const monthLogs = useMemo(() => ds.logs.filter((l) => l.date.startsWith(month) && (filters.project === ALL || l.project_id === filters.project)), [ds, month, filters.project]);
  const loads = useMemo(() => welderLoads(monthLogs, ds.welders), [monthLogs, ds.welders]);
  const normal = useMemo(() => welderNormalKgDay(ds.logs), [ds.logs]);
  const crews = ds.crews.map((c) => c.crew_id);
  const plans = useMemo(() => ds.plans.filter((p) => filters.project === ALL || p.project_id === filters.project), [ds.plans, filters.project]);

  const homeCrew = useMemo(() => Object.fromEntries(ds.welders.map((w) => [w.welder_id, w.crew_id])), [ds.welders]);
  const crewAvg = useMemo(() => {
    const m: Record<string, number> = {};
    crews.forEach((c) => { const v = ds.welders.filter((w) => w.crew_id === c && normal[w.welder_id]).map((w) => normal[w.welder_id]); m[c] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; });
    return m;
  }, [ds.welders, normal]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Năng suất hiệu dụng khi chuyển tổ: giữ hệ số tay nghề tương đối, áp vào mức trung bình tổ đích */
  const effKgDay = (wid: string, crew: string) => {
    const own = normal[wid] ?? 0; const home = homeCrew[wid];
    if (crew === home || !crewAvg[home]) return own;
    return (own / crewAvg[home]) * crewAvg[crew];
  };
  const capacity = (assign: Record<string, string>): CrewCapacity[] => {
    const kgd: Record<string, number> = {};
    Object.entries(assign).forEach(([w, c]) => (kgd[w] = effKgDay(w, c)));
    return crewCapacity(crews, assign, kgd, plans, month, monthLogs);
  };
  const before = useMemo(() => capacity(homeCrew), [homeCrew, plans, month, monthLogs, normal]); // eslint-disable-line react-hooks/exhaustive-deps

  const allSkills = Array.from(new Set(ds.welders.flatMap((w) => w.qualifications))).sort();
  const shown = loads.filter((l) => (statusF === ALL || l.status === statusF) && (skillF === ALL || l.welder.qualifications.includes(skillF))
    && (filters.crew === ALL || l.welder.crew_id === filters.crew)
    && (!filters.welder || (l.welder.welder_id + l.welder.welder_name).toLowerCase().includes(filters.welder.toLowerCase())))
    .sort((a, b) => a.welder.crew_id.localeCompare(b.welder.crew_id) || b.utilAvail - a.utilAvail);

  const crewFull = (id: string) => ds.crews.find((c) => c.crew_id === id)?.crew_name ?? id;
  const crewName = (id: string) => shortCrew(crewFull(id));
  const chartData = before.map((b) => ({ crew: b.crew_id, name: crewName(b.crew_id), before: isFinite(b.loadPct) ? Math.round(b.loadPct) : 0, b }));
  const yMax = Math.ceil(Math.max(125, ...chartData.map((d) => d.before)) / 25) * 25;
  const gapKg = before.reduce((s, c) => s + Math.max(0, c.plannedKg - c.capacityKg), 0);
  const avgKgDay = Object.values(normal).reduce((a, b) => a + b, 0) / Math.max(1, Object.values(normal).length);

  const exportPlan = () => exportXlsx([
    { name: "Crew_Load", rows: before.map((b) => ({ month, crew_id: b.crew_id, crew_name: crewFull(b.crew_id), planned_kg: Math.round(b.plannedKg), capacity_kg: Math.round(b.capacityKg), load_pct: +b.loadPct.toFixed(1), welders: b.welders.length })) },
    { name: "Welder_Workload", rows: loads.map((l) => ({ month, welder_id: l.welder.welder_id, welder_name: l.welder.welder_name, crew_id: l.welder.crew_id, qualifications: l.welder.qualifications.join(" | "), days_present: l.daysPresent, idle_days: l.idleDays, arc_on_hours: +l.bucket.arc.toFixed(1), idle_hours: +l.idleHours.toFixed(1), arc_on_per_day: +l.arcPerDay.toFixed(2), util_vs_available_pct: +l.utilAvail.toFixed(1), kg_per_day: +l.kgPerDay.toFixed(2), status: LOAD_LABEL[l.status] })) },
  ], `PTSC_MC_Crew_Allocation_${month}.xlsx`);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3" title={`Tải tổ hàn ${monthLabel(month)} – Kế hoạch / Năng lực (%)`}
          sub={`Năng lực = Σ năng suất lịch sử (kg/ngày, ngày có hàn) × ${workdaysInMonth(month)} ngày công × 93% hiện diện. >100% = quá tải.`}
          right={<Legend items={[{ color: ACTUAL_COLOR, label: "Tải hiện tại" }]} />}>
          {!plans.some((p) => p.month === month) ? <Empty text={`Chưa có kế hoạch cho ${monthLabel(month)} – tải lên plan_monthly.csv ở tab Dữ liệu.`} /> : (
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={chartData} barGap={2} margin={{ left: 8, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} unit="%" width={48} domain={[0, yMax]} ticks={Array.from({ length: yMax / 25 + 1 }, (_, i) => i * 25)} />
                  <ReferenceLine y={100} stroke="#dc3c3d" strokeDasharray="4 3" label={{ value: "100% năng lực", position: "insideBottomLeft", fill: "#dc3c3d", fontSize: 11 }} />
                  <Tooltip cursor={{ fill: "#f1f5f9" }} content={(p: any) => {
                    if (!p.active || !p.payload?.length) return null;
                    const d = p.payload[0].payload;
                    return <TooltipBox title={d.name} rows={[
                      { label: "Kế hoạch", value: fmt(d.b.plannedKg, 0) + " kg" },
                      { label: "Năng lực", value: `${fmt(d.b.capacityKg, 0)} kg · ${d.b.welders.length} thợ` },
                      { label: "Tải hiện tại", value: pct(d.b.loadPct, 0), color: ACTUAL_COLOR },
                    ]} />;
                  }} />
                  <Bar dataKey="before" fill={ACTUAL_COLOR} radius={[4, 4, 0, 0]} maxBarSize={44} label={{ position: "top", fill: "#334155", fontSize: 11, formatter: (v: any) => v + "%" }} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2" title="Tải tổ hàn – kế hoạch vs năng lực"
          right={<button className="btn" onClick={exportPlan}>⬇ Xlsx</button>}>
          <div className="space-y-3 text-sm">
            <table className="w-full">
              <thead><tr>{["Tổ", "KH (kg)", "Năng lực (kg)", "Thợ", "Tải hiện tại"].map((h, i) => <th key={h} className={`th ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
              <tbody>
                {before.map((b) => {
                  const chip = (v: number) => !isFinite(v) ? "–" : <StatusChip tone={v > 100 ? "critical" : v < 80 ? "warning" : "good"} label={pct(v, 0)} />;
                  return (
                    <tr key={b.crew_id}>
                      <td className="td font-medium" title={crewName(b.crew_id)}>{b.crew_id}</td>
                      <td className="td num">{fmt(b.plannedKg, 0)}</td>
                      <td className="td num">{fmt(b.capacityKg, 0)}</td>
                      <td className="td num">{b.welders.length}</td>
                      <td className="td text-right">{chip(b.loadPct)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {gapKg > 0 ? (
                <div className="mt-1">Thiếu hụt năng lực: <b>{fmt(gapKg, 0)} kg</b> ≈ <b>{fmt(gapKg / (avgKgDay * workdaysInMonth(month)), 1)}</b> thợ-tháng → cân nhắc điều chuyển thợ chờ việc từ tổ tải thấp, tăng ca hoặc thuê subcontractor.</div>
              ) : <div className="mt-1 text-emerald-700">✓ Năng lực nội bộ đủ đáp ứng kế hoạch – không cần thuê subcontractor.</div>}
            </div>
          </div>
        </Card>
      </div>

      <Card title={`Ma trận tải thợ hàn (Welder Workload & Capacity) – ${monthLabel(month)}`}
        sub="Quá tải: Arc-On ≥ 3.9 h/ngày · Chờ việc: ≥ 20% ngày công có Arc-On < 1 h hoặc Arc-On < 2.0 h/ngày · Idle = Power-On − Arc-On"
        right={<>
          <select className="sel" value={statusF} onChange={(e) => setStatusF(e.target.value)}>
            <option value={ALL}>Mọi trạng thái</option>
            {(Object.keys(LOAD_LABEL) as LoadStatus[]).map((s) => <option key={s} value={s}>{LOAD_LABEL[s]} ({loads.filter((l) => l.status === s).length})</option>)}
          </select>
          <select className="sel" value={skillF} onChange={(e) => setSkillF(e.target.value)}>
            <option value={ALL}>Mọi chứng chỉ (6G, FCAW, GTAW, SAW…)</option>
            {allSkills.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </>}>
        {!shown.length ? <Empty /> : (
          <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full">
              <thead className="sticky top-0 z-10"><tr>
                {["ID Thợ hàn", "Họ tên", "Tổ", "Chứng chỉ", "Dự án", "Ngày công", "Ngày chờ việc", "Arc-On (h)", "Arc-On/ngày", "Idle (h)", "% Arc-On / giờ khả dụng", "kg/ngày", "Trạng thái"].map((h, i) => <th key={h} className={`th ${i >= 5 && i <= 11 ? "text-right" : ""}`}>{h}</th>)}
              </tr></thead>
              <tbody>
                {shown.map((l) => {
                  const w = l.welder;
                  return (
                    <tr key={w.welder_id} className="hover:bg-slate-50">
                      <td className="td font-mono font-medium">{w.welder_id}</td>
                      <td className="td">{w.welder_name}</td>
                      <td className="td">{w.crew_id}</td>
                      <td className="td"><div className="flex flex-wrap gap-1">{w.qualifications.map((q) => <span key={q} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">{q}</span>)}</div></td>
                      <td className="td text-xs">{l.projects.join(", ")}</td>
                      <td className="td num">{l.daysPresent}</td>
                      <td className="td num">{l.idleDays}</td>
                      <td className="td num">{fmt(l.bucket.arc, 1)}</td>
                      <td className="td num">{fmt(l.arcPerDay, 2)}</td>
                      <td className="td num">{fmt(l.idleHours, 1)}</td>
                      <td className="td num">
                        <div className="flex items-center justify-end gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded bg-slate-100"><div className="h-full rounded" style={{ width: `${Math.min(100, l.utilAvail)}%`, background: ACTUAL_COLOR }} /></div>
                          {pct(l.utilAvail, 0)}
                        </div>
                      </td>
                      <td className="td num">{fmt(l.kgPerDay, 2)}</td>
                      <td className="td"><StatusChip tone={STATUS_TONE[l.status]} label={LOAD_LABEL[l.status]} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
