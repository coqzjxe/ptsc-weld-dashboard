"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  add, ALL, monthsOf, arcPctWork, Bucket, CongIndex, congIndex, congOf, filterLogs, kgPerDay, gradeOf, groupBy, idleH, inSpec, kgPerArc, kgPerCong, kpis, newBucket, workH,
} from "@/lib/aggregate";
import { ACTUAL_COLOR, dateVN, fmt, monthLabel, pct, PLAN_COLOR, SERIES, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { WIRE_GRADES, wireGradeOf } from "@/lib/types";
import { Dataset, Filters, GRADES, JOINT_TYPES, LEGACY_NORM_KG_PER_DAY, RATE_FLAG, WeldLog, WIRE_RATE_REF } from "@/lib/types";
import { Card, Empty, Kpi, Legend, TooltipBox } from "./ui";
import { byAll, byCrew, byWelder, hasJointLayer, jointStats, JStat, pf, reweldPct, score, scoreBand, wireRatio } from "@/lib/joints";

const KG_Y = { value: "kg", position: "top", offset: 10, fill: "#666", fontSize: 11 } as const;
const H_Y = { value: "giờ", position: "top", offset: 10, fill: "#666", fontSize: 11 } as const;
const MIN_DAYS = 3; // thợ dưới 3 ngày công: không xếp loại
const ARC_COLOR = "#0aac23"; // Đang hàn (theo màn hình IoT)
const IDLE_COLOR = "#f2c14e"; // Chờ

export default function OverviewTab({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const k = useMemo(() => kpis(ds, filters), [ds, filters]);
  const logs = useMemo(() => filterLogs(ds.logs, filters), [ds, filters]);

  const idx = useMemo(() => congIndex(ds.logs, ds.attendance), [ds]);
  const hasJ = hasJointLayer(ds);
  const jAll = useMemo(() => (hasJ ? jointStats(ds, filters, byAll).get(ALL) : undefined), [ds, filters, hasJ]);
  const byProject = filters.project === ALL;
  /** Dự án = Tất cả → cột theo dự án (trong tháng đang chọn); chọn 1 dự án → cột theo tháng của dự án đó */
  const volume = useMemo(() => {
    const src = byProject ? logs : filterLogs(ds.logs, filters, { ignoreMonth: true });
    const g = groupBy(src, (l) => (byProject ? l.project_id : l.date.slice(0, 7)));
    return Array.from(g.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([k2, b]) => ({
      key: byProject ? k2 : monthLabel(k2), id: k2, name: byProject ? ds.projects.find((p) => p.project_id === k2)?.project_name ?? k2 : monthLabel(k2),
      kg: Math.round(b.kg), kgCong: kgPerCong(b, idx), cong: congOf(b, idx), welders: new Set(Array.from(b.days).map((d) => d.split("|")[0])).size,
      hi: byProject || filters.month === ALL || k2 === filters.month,
    }));
  }, [ds, filters, logs, byProject, idx]);
  const projName = ds.projects.find((p) => p.project_id === filters.project)?.project_id ?? filters.project;

  const daily = useMemo(() => {
    const g = groupBy(logs, (l) => l.date);
    return Array.from(g.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([d, b]) => ({
      key: dateVN(d).slice(0, 5), date: d, kgR: Math.round(b.kg * 10) / 10, kgDay: kgPerDay(b), arc: +b.arc.toFixed(1), idle: +idleH(b).toFixed(1), kg: b.kg, arcPct: arcPctWork(b), welders: b.days.size,
    }));
  }, [logs]);

  const byJoint = useMemo(() => {
    const g = groupBy(logs.filter((l) => (l.joint_type ?? "").trim() !== ""), (l) => l.joint_type);
    return Array.from(g.entries()).map(([j, b]) => ({ key: j, full: JOINT_TYPES.find((x) => x.code === j)?.label ?? j, kg: Math.round(b.kg), joints: b.joints, spec: inSpec(b) })).sort((a, b) => b.kg - a.kg);
  }, [logs]);

  const gradeDist = useMemo(() => {
    const g = groupBy(logs, (l) => l.welder_id);
    const cnt: Record<string, number> = {};
    for (const b of g.values()) { if (b.days.size < MIN_DAYS) continue; const gr = gradeOf(kgPerCong(b, idx)); if (gr) cnt[gr.g] = (cnt[gr.g] ?? 0) + 1; }
    const tot = Object.values(cnt).reduce((s, v) => s + v, 0);
    return GRADES.map((g) => ({ key: `Loại ${g.g}`, g: g.g, label: g.label, color: g.color, n: cnt[g.g] ?? 0, share: tot ? ((cnt[g.g] ?? 0) / tot) * 100 : 0 }));
  }, [logs, idx]);

  const b = k.b;
  const kgs = kgPerCong(b, idx);
  const cong = congOf(b, idx);
  const spec = inSpec(b);
  const ap = arcPctWork(b);

  if (!logs.length) return <Card><Empty /></Card>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Vật tư hàn tiêu hao" value={fmt(b.kg, 0)} unit="kg" hint="Khối lượng dây hàn tiêu hao ghi nhận từ IoT" />
        <Kpi label="Số công" value={fmt(cong, 0)} unit="công"
          hint={idx.hasAttendance ? "Theo bảng chấm công (lọc theo dự án: chia theo tỷ lệ ngày hàn ở dự án)" : `Chưa có bảng chấm công → tạm tính = số ngày có dữ liệu IoT (${fmt(b.days.size, 0)})`} />
        <Kpi label="Thời gian hàn" value={fmt(b.arc, 0)} unit="h" hint="Arc-On – IoT ghi nhận trong phiên thợ quét ID" />
        <Kpi label="Thời gian chờ" value={fmt(idleH(b), 0)} unit="h" hint={`Máy mở, không hàn – IoT · Tổng giờ làm việc: ${fmt(workH(b), 0)} h`} />
        <Kpi label="Arc-On %" value={pct(ap)} tone={ap >= 40 ? "good" : ap >= 30 ? "warning" : "critical"}
          hint={`Thời gian hàn ÷ (hàn + chờ) · Tốc độ tiêu hao: ${fmt(kgPerArc(b), 2)} kg/h hàn`} />
        <Kpi label="Năng suất TB" value={fmt(kgs, 2)} unit={`kg/công · Loại ${gradeOf(kgs)?.g ?? "–"}`}
          tone={kgs >= LEGACY_NORM_KG_PER_DAY.min ? "good" : kgs >= 2.5 ? "warning" : "critical"}
          hint={`Vật tư tiêu hao ÷ số công · Định mức ${LEGACY_NORM_KG_PER_DAY.min}–${LEGACY_NORM_KG_PER_DAY.max} kg/thợ/ngày`} />
      </div>
      {jAll && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="PF – định mức ÷ thực tế" value={fmt(pf(jAll), 2)} tone={pf(jAll) >= 1 ? "good" : pf(jAll) >= 0.8 ? "warning" : "critical"}
            sub={`${fmt(jAll.earned, 0)} / ${fmt(jAll.actualH, 0)} MHR (mối hoàn thành)`} hint="Lớp mối hàn: MHR định mức Rev9 ÷ MHR thực tế (hàn + chờ) của các phiên có Joint ID đã hoàn thành" />
          <Kpi label="Dây thực tế / định mức" value={pct(wireRatio(jAll) * 100, 0)} tone={wireRatio(jAll) <= 1.05 ? "good" : wireRatio(jAll) <= 1.15 ? "warning" : "critical"} sub={`${fmt(jAll.kgDone, 0)} / ${fmt(jAll.normKg, 0)} kg`} />
          <Kpi label="Reweld" value={pct(reweldPct(jAll), 2)} unit="giờ" tone={reweldPct(jAll) <= 1 ? "good" : reweldPct(jAll) <= 3 ? "warning" : "critical"} sub={`${fmt(jAll.rwH, 1)} h · ${fmt(jAll.rwKg, 1)} kg · 0 công`} />
          {(() => { const r = jAll.earned > 0 ? jAll.actualH / jAll.earned : NaN; return <Kpi label="MHR thực tế / định mức" value={pct(r * 100, 0)} tone={!isFinite(r) ? undefined : r <= 1.05 ? "good" : r <= 1.15 ? "warning" : "critical"} sub={`${fmt(jAll.actualH, 0)} / ${fmt(jAll.earned, 0)} MHR`} hint="Σ (giờ hàn + chờ) các phiên NEW ÷ Σ MHR định mức, mối hoàn thành. Reweld không tính. = 1 ÷ PF" />; })()}
          <Kpi label="Mối hoàn thành" value={fmt(jAll.jointsDone, 0)} unit="mối" sub={`${fmt(jAll.lengthDoneM, 0)} m đường hàn`} />
          <Kpi label="Điểm TB (0–100)" value={fmt(score(jAll), 0)} unit={scoreBand(score(jAll))?.label ?? ""} sub="50% PF · 20% dây · 30% NDT" />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={byProject ? `Khối lượng thực tế theo dự án (kg)${filters.month !== ALL ? " – " + monthLabel(filters.month) : ""}` : `Khối lượng thực tế theo tháng – ${projName} (kg)`}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={volume} margin={{ left: 8, right: 8, top: 24 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="key" tickLine={false} axisLine={false} interval={0} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} label={KG_Y} width={56} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(p: any) => p.active && p.payload?.length ? (
                  <TooltipBox title={p.payload[0].payload.name} rows={[
                    { label: "Khối lượng", value: fmt(p.payload[0].payload.kg, 0) + " kg", color: ACTUAL_COLOR },
                    { label: "Số công", value: fmt(p.payload[0].payload.cong, 0) },
                    { label: "kg/công", value: fmt(p.payload[0].payload.kgCong, 2) },
                    { label: "Số thợ", value: String(p.payload[0].payload.welders) },
                  ]} />) : null} />
                <Bar dataKey="kg" radius={[4, 4, 0, 0]} maxBarSize={48} label={{ position: "top", fill: "#334155", fontSize: 11, formatter: (v: any) => fmt(v, 0) }}>
                  {volume.map((v) => <Cell key={v.id} fill={v.hi ? ACTUAL_COLOR : PLAN_COLOR} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <CrewVolume ds={ds} logs={logs} filters={filters} idx={idx} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Giờ hàn và giờ chờ theo ngày (h)" right={<Legend items={[{ color: ARC_COLOR, label: "Giờ hàn" }, { color: IDLE_COLOR, label: "Giờ chờ" }]} />}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={daily} margin={{ left: 8, right: 12, top: 24 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="key" tickLine={false} axisLine={false} minTickGap={16} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} label={H_Y} width={52} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(p: any) => p.active && p.payload?.length ? (
                  <TooltipBox title={dateVN(p.payload[0].payload.date)} rows={[
                    { label: "Giờ hàn", value: fmt(p.payload[0].payload.arc, 1) + " h", color: ARC_COLOR },
                    { label: "Giờ chờ", value: fmt(p.payload[0].payload.idle, 1) + " h", color: IDLE_COLOR },
                    { label: "Arc-On %", value: pct(p.payload[0].payload.arcPct, 0) },
                    { label: "Vật tư", value: fmt(p.payload[0].payload.kg, 1) + " kg" },
                    { label: "Số công thợ", value: String(p.payload[0].payload.welders) },
                  ]} />) : null} />
                <Bar dataKey="arc" stackId="h" fill={ARC_COLOR} maxBarSize={18} />
                <Bar dataKey="idle" stackId="h" fill={IDLE_COLOR} radius={[3, 3, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Phân bố thợ theo xếp loại (số thợ)">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={gradeDist} layout="vertical" margin={{ left: 8, right: 56 }}>
                <CartesianGrid horizontal={false} />
                <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} label={{ value: "thợ", position: "right", offset: 18, fill: "#666", fontSize: 11 }} />
                <YAxis type="category" dataKey="key" width={64} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(p: any) => p.active && p.payload?.length ? (
                  <TooltipBox title={`${p.payload[0].payload.key} (${p.payload[0].payload.label})`} rows={[
                    { label: "Số thợ", value: String(p.payload[0].payload.n), color: p.payload[0].payload.color },
                    { label: "Tỷ lệ", value: pct(p.payload[0].payload.share, 0) },
                  ]} />) : null} />
                <Bar dataKey="n" radius={[0, 4, 4, 0]} maxBarSize={26} label={{ position: "right", fill: "#334155", fontSize: 12, formatter: (v: any) => String(v) }}>
                  {gradeDist.map((g) => <Cell key={g.g} fill={g.color} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <RankTable kind="crew" ds={ds} logs={logs} filters={filters} idx={idx} />
      <RankTable kind="welder" ds={ds} logs={logs} filters={filters} idx={idx} />
    </div>
  );
}

// ---------------- Khối lượng hàn theo Tổ (cột chồng theo Dự án / Tháng) ----------------
function CrewVolume({ ds, logs, filters, idx }: { ds: Dataset; logs: WeldLog[]; filters: Filters; idx: CongIndex }) {
  const [mode, setMode] = useState<"project" | "month">("project");
  const [busy, setBusy] = useState(false);
  const allMonths = useMemo(() => monthsOf(ds.logs), [ds]);
  const series = useMemo(() => {
    const present = new Set(logs.map((l) => (mode === "project" ? l.project_id : l.date.slice(0, 7))));
    const order = mode === "project" ? ds.projects.map((p) => p.project_id) : allMonths;
    const extra = Array.from(present).filter((x) => !order.includes(x)).sort();
    return [...order, ...extra].filter((x) => present.has(x)).map((id) => {
      const i = [...order, ...extra].indexOf(id);
      return { id, label: mode === "project" ? id : monthLabel(id), color: SERIES[i % SERIES.length] };
    });
  }, [logs, mode, ds, allMonths]);
  const crewName = (id: string) => shortCrew(ds.crews.find((c) => c.crew_id === id)?.crew_name ?? id);
  const data = useMemo(() => {
    const byCrew = groupBy(logs, (l) => l.crew_id);
    return Array.from(byCrew.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([c, b]) => {
      const row: Record<string, any> = { key: crewName(c), crew: c, total: b.kg, cap: 0.001, cong: congOf(b, idx), kgCong: kgPerCong(b, idx), welders: new Set(Array.from(b.days).map((d) => d.split("|")[0])).size };
      const g = groupBy(logs.filter((l) => l.crew_id === c), (l) => (mode === "project" ? l.project_id : l.date.slice(0, 7)));
      series.forEach((s2) => (row[s2.id] = +(g.get(s2.id)?.kg ?? 0).toFixed(1)));
      return row;
    });
  }, [logs, mode, series, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const sub = [filters.month !== ALL ? monthLabel(filters.month) : "", filters.project !== ALL ? filters.project : ""].filter(Boolean).join(" · ");
  const onExport = async () => {
    setBusy(true);
    try {
      const g = groupBy(logs, (l) => `${l.crew_id}|${l.project_id}|${l.date.slice(0, 7)}`);
      const rows = Array.from(g.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([k2, b]) => {
        const [crew_id, project_id, month] = k2.split("|");
        return { crew_id, crew_name: ds.crews.find((c) => c.crew_id === crew_id)?.crew_name ?? crew_id, project_id, month,
          welders: new Set(Array.from(b.days).map((d) => d.split("|")[0])).size, so_cong: +congOf(b, idx).toFixed(2),
          consumed_wire_kg: +b.kg.toFixed(2), kg_per_cong: +kgPerCong(b, idx).toFixed(2), arc_on_hours: +b.arc.toFixed(1), idle_hours: +b.idle.toFixed(1) };
      });
      await exportXlsx([{ name: "To_DuAn_Thang", rows }], `PTSC_MC_Khoi_luong_To_DuAn_Thang_${filters.month}.xlsx`);
    } finally { setBusy(false); }
  };
  return (
    <Card title="Khối lượng hàn theo Tổ (kg)" sub={sub || "Tất cả tháng · tất cả dự án"}
      right={<>
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs">
          {(["project", "month"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`px-2.5 py-1 ${mode === m ? "bg-brand-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>
              {m === "project" ? "Theo dự án" : "Theo tháng"}
            </button>
          ))}
        </div>
        <button className="btn !px-2 !py-1 text-xs" onClick={onExport} disabled={busy || !logs.length} title="Xuất bảng Tổ × Dự án × Tháng">{busy ? "…" : "⬇ Excel"}</button>
      </>}>
      <div className="h-56">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ left: 8, right: 8, top: 24 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="key" tickLine={false} axisLine={false} interval={0} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} label={KG_Y} width={52} domain={[0, (m: number) => { const x = m * 1.12; const st = 10 ** Math.floor(Math.log10(x || 1)) / 2; return Math.ceil(x / st) * st; }]} />
            <Tooltip cursor={{ fill: "#f1f5f9" }} content={(p: any) => p.active && p.payload?.length ? (
              <TooltipBox title={p.payload[0].payload.key} rows={[
                ...series.filter((s2) => p.payload[0].payload[s2.id] > 0).map((s2) => ({ label: s2.label, value: fmt(p.payload[0].payload[s2.id], 0) + " kg", color: s2.color })),
                { label: "Tổng", value: fmt(p.payload[0].payload.total, 0) + " kg" },
                { label: "Số công", value: fmt(p.payload[0].payload.cong, 0) },
                { label: "kg/công", value: fmt(p.payload[0].payload.kgCong, 2) },
                { label: "Số thợ", value: String(p.payload[0].payload.welders) },
              ]} />) : null} />
            {series.map((s2) => (
              <Bar key={s2.id} dataKey={s2.id} stackId="v" fill={s2.color} stroke="#fff" strokeWidth={1} maxBarSize={48}>
              </Bar>
            ))}
            <Bar key={"cap-" + mode + series.map((x) => x.id).join("|")} dataKey="cap" stackId="v" fill="transparent" isAnimationActive={false} legendType="none">
              <LabelList dataKey="total" position="top" fill="#334155" fontSize={11} formatter={(v: any) => fmt(v, 0)} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2"><Legend items={series.map((s2) => ({ color: s2.color, label: s2.label }))} /></div>
    </Card>
  );
}

// ---------------- Bảng xếp hạng Tổ / Thợ (chỉ dữ liệu IoT + QR) ----------------
interface RankRow { key: string; name: string; crew: string; projects: string; welders: number; b: Bucket; low: boolean }
type SortKey = "welders" | "cong" | "work" | "arc" | "idle" | "arcPct" | "kg" | "kgArc" | "spec" | "kgCong" | "pf" | "score" | "wNorm" | "wAct" | "wPct" | "wGrade";

function valueOf(r: RankRow, k: SortKey, idx: CongIndex, js?: Map<string, JStat>): number {
  const j = js?.get(r.key);
  switch (k) {
    case "pf": return j ? pf(j) : NaN;
    case "wNorm": return j ? j.normKg : NaN;
    case "wAct": return j ? j.kgDone : NaN;
    case "wPct": return j ? wireRatio(j) * 100 : NaN;
    case "wGrade": return j ? -wireRatio(j) : NaN;
    case "score": return score(j);
    case "welders": return r.welders;
    case "cong": return congOf(r.b, idx);
    case "work": return workH(r.b);
    case "arc": return r.b.arc;
    case "idle": return idleH(r.b);
    case "arcPct": return arcPctWork(r.b);
    case "kg": return r.b.kg;
    case "kgArc": return kgPerArc(r.b);
    case "spec": return inSpec(r.b);
    case "kgCong": return kgPerCong(r.b, idx);
  }
}
const rateOff = (v: number) => v < RATE_FLAG.min || v > RATE_FLAG.max;

function RankTable({ kind, ds, logs, filters, idx }: { kind: "crew" | "welder"; ds: Dataset; logs: WeldLog[]; filters: Filters; idx: CongIndex }) {
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: "kgCong", desc: true });
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const crewFull = (id: string) => ds.crews.find((c) => c.crew_id === id)?.crew_name ?? id;
  const hasJ = hasJointLayer(ds);
  const js = useMemo(() => (hasJ ? jointStats(ds, filters, kind === "crew" ? byCrew : byWelder) : undefined), [ds, filters, kind, hasJ]);

  const rows = useMemo<RankRow[]>(() => {
    const m = new Map<string, { name: string; crew: string; b: Bucket; ws: Set<string>; ps: Set<string> }>();
    for (const l of logs) {
      const key = kind === "crew" ? l.crew_id : l.welder_id;
      let v = m.get(key);
      if (!v) { v = { name: kind === "crew" ? shortCrew(crewFull(l.crew_id)) : l.welder_name, crew: l.crew_id, b: newBucket(), ws: new Set(), ps: new Set() }; m.set(key, v); }
      add(v.b, l); v.ws.add(l.welder_id); v.ps.add(l.project_id);
    }
    return Array.from(m.entries()).map(([key, v]) => ({
      key, name: v.name, crew: v.crew, projects: Array.from(v.ps).sort().join(", "), welders: v.ws.size, b: v.b,
      low: kind === "welder" && v.b.days.size < MIN_DAYS,
    }));
  }, [logs, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const ranked = useMemo(() => {
    const s = [...rows].sort((a, b) => {
      if (a.low !== b.low) return a.low ? 1 : -1;
      const va = valueOf(a, sort.k, idx, js), vb = valueOf(b, sort.k, idx, js);
      const x = (isFinite(va) ? va : -Infinity) - (isFinite(vb) ? vb : -Infinity);
      return sort.desc ? -x : x;
    });
    let n = 0;
    return s.map((row) => ({ row, rank: row.low ? null : ++n }));
  }, [rows, sort, idx, js]);
  const ql = q.trim().toLowerCase();
  const shown = ranked.filter(({ row }) => !ql || [row.key, row.name, row.crew, row.projects].some((x) => x.toLowerCase().includes(ql)));
  const total = useMemo(() => { const t = newBucket(); logs.forEach((l) => add(t, l)); return t; }, [logs]);

  const H = (k: SortKey, label: string, title?: string) => (
    <th title={title} className={`th cursor-pointer select-none text-right hover:text-brand-700 ${sort.k === k ? "text-brand-700" : ""} ${k === "kgCong" ? "sticky right-16 z-20 border-l border-slate-300 bg-blue-100" : ""}`}
      onClick={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : true }))}>
      {label}{sort.k === k ? (sort.desc ? " ↓" : " ↑") : ""}
    </th>
  );

  const onExport = async () => {
    setBusy(true);
    try {
      const data = ranked.map(({ row, rank }) => {
        const o: Record<string, string | number> = kind === "crew"
          ? { rank: rank ?? "", crew_id: row.key, crew_name: crewFull(row.key), welders: row.welders }
          : { rank: rank ?? "", welder_id: row.key, welder_name: row.name, crew_id: row.crew, project_id: row.projects };
        const ks = kgPerCong(row.b, idx);
        Object.assign(o, {
          so_cong: +congOf(row.b, idx).toFixed(2), arc_on_hours: +row.b.arc.toFixed(1), idle_hours: +row.b.idle.toFixed(1), work_hours: +workH(row.b).toFixed(1),
          arc_on_pct: +arcPctWork(row.b).toFixed(1), consumed_wire_kg: +row.b.kg.toFixed(2), kg_per_arc_hour: +kgPerArc(row.b).toFixed(2),
          kg_per_cong: +ks.toFixed(2), grade: row.low ? "" : gradeOf(ks)?.g ?? "",
        });
        if (js) { const j = js.get(row.key), wp = j ? wireRatio(j) * 100 : NaN; o.norm_wire_kg = j ? +j.normKg.toFixed(2) : ""; o.actual_wire_kg = j ? +j.kgDone.toFixed(2) : ""; o.wire_actual_vs_norm_pct = isFinite(wp) ? +wp.toFixed(1) : ""; o.wire_grade = wireGradeOf(wp)?.g ?? ""; }
        if (kind === "welder") o.note = row.low ? `< ${MIN_DAYS} ngày công – không xếp loại` : "";
        return o;
      });
      await exportXlsx([{ name: kind === "crew" ? "Xep_hang_To" : "Xep_hang_Tho", rows: data }],
        `PTSC_MC_Xep_hang_${kind === "crew" ? "To" : "Tho"}_${filters.month}.xlsx`);
    } finally { setBusy(false); }
  };

  const ft = "td num border-t-2 border-slate-300";
  return (
    <Card title={kind === "crew" ? "Xếp hạng Tổ hàn theo năng suất" : "Xếp hạng Thợ hàn theo năng suất"}
      right={<>
        {kind === "welder" && <input className="sel w-52" placeholder="Tìm ID, tên, tổ, dự án…" value={q} onChange={(e) => setQ(e.target.value)} />}
        <button className="btn" onClick={onExport} disabled={busy || !rows.length}>{busy ? "Đang xuất…" : "⬇ Excel (.xlsx)"}</button>
      </>}>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
        <span>Xếp loại theo kg/công = vật tư tiêu hao ÷ số công ({idx.hasAttendance ? "bảng chấm công" : "chưa có chấm công → số ngày có IoT"}):</span>
        {GRADES.map((g) => <span key={g.g} className="inline-flex items-center gap-1"><span className="inline-flex h-5 w-6 items-center justify-center rounded font-bold" style={{ color: g.color, background: g.bg }}>{g.g}</span>{g.label}</span>)}
        {kind === "welder" && <span className="text-slate-400">· Thợ &lt; {MIN_DAYS} ngày công không xếp loại</span>}
        {js && <span className="inline-flex flex-wrap items-center gap-2 border-l border-slate-300 pl-3">Loại dây (thực tế ÷ định mức, mối hoàn thành):
          {WIRE_GRADES.map((g) => <span key={g.g} className="inline-flex items-center gap-1"><span className="inline-flex h-5 w-6 items-center justify-center rounded font-bold" style={{ color: g.color, background: g.bg }}>{g.g}</span>{g.label}</span>)}</span>}
      </div>
      {!rows.length ? <Empty /> : (
        <div className={`overflow-auto rounded-lg border border-slate-200 ${kind === "welder" ? "max-h-[60vh]" : ""}`}>
          <table className="w-full">
            <thead className="sticky top-0 z-10"><tr>
              <th className="th w-12 text-center">Hạng</th>
              {kind === "crew" ? <th className="th">Tổ hàn</th> : <><th className="th">ID Thợ hàn</th><th className="th">Họ tên</th><th className="th">Tổ</th><th className="th">Dự án</th></>}
              {kind === "crew" && H("welders", "Số thợ")}
              {H("cong", "Số công", idx.hasAttendance ? "Theo bảng chấm công" : "Chưa có chấm công → số ngày có IoT")}
              {H("arc", "Thời gian hàn (h)", "IoT")}
              {H("idle", "Thời gian chờ (h)", "IoT")}
              {H("work", "Tổng giờ (h)", "Hàn + chờ")}
              {H("arcPct", "Arc-On %", "Thời gian hàn ÷ (hàn + chờ)")}
              {H("kg", "Vật tư (kg)", "Dây hàn tiêu hao – IoT")}
              {H("kgArc", "kg/h hàn", `kg ÷ thời gian hàn · ngoài ${RATE_FLAG.min}–${RATE_FLAG.max} → nghi dữ liệu IoT`)}
              {js && H("wNorm", "Dây ĐM (kg)", "Σ kg dây định mức của mối hoàn thành, chia theo kg từng thợ hàn")}
              {js && H("wAct", "Dây thực tế (kg)", "Σ kg dây thực tế (phiên NEW) của các mối hoàn thành đó – không tính reweld")}
              {js && H("wPct", "% thực tế/ĐM", "Dây thực tế ÷ dây định mức (mối hoàn thành)")}
              {js && H("wGrade", "Loại dây", `Loại dây: ${WIRE_GRADES.map((g) => g.g + " " + g.label).join(" · ")}`)}
              {H("kgCong", "kg/công")}
              <th className="th sticky right-0 z-20 w-16 min-w-[4rem] bg-blue-100 text-center" title="Xếp loại theo kg/công">Xếp loại</th>
            </tr></thead>
            <tbody>
              {shown.map(({ row, rank }) => {
                const ks = kgPerCong(row.b, idx), gr = gradeOf(ks), ka = kgPerArc(row.b), cg = congOf(row.b, idx);
                return (
                  <tr key={row.key} className={`hover:bg-slate-50 ${row.low ? "text-slate-400" : ""}`} title={row.low ? `Dưới ${MIN_DAYS} ngày công – không xếp loại` : undefined}>
                    <td className="td text-center">
                      {rank === null ? "–" : rank <= 3
                        ? <span className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: ["#0e3d7e", "#2370cd", "#6aabf1"][rank - 1] }}>{rank}</span>
                        : <span className="tabular-nums text-slate-500">{rank}</span>}
                    </td>
                    {kind === "crew" ? <td className="td font-medium">{row.name}</td> : <>
                      <td className="td font-mono font-medium">{row.key}</td><td className="td">{row.name}</td>
                      <td className="td">{row.crew}</td><td className="td text-xs">{row.projects}</td></>}
                    {kind === "crew" && <td className="td num">{row.welders}</td>}
                    <td className="td num">{fmt(cg, 1)}</td>
                    <td className="td num">{fmt(row.b.arc, 1)}</td>
                    <td className="td num">{fmt(row.b.idle, 1)}</td>
                    <td className="td num">{fmt(workH(row.b), 1)}</td>
                    <td className={`td num ${arcPctWork(row.b) < 30 ? "font-semibold text-red-600" : ""}`}>{pct(arcPctWork(row.b), 0)}</td>
                    <td className="td num font-medium">{fmt(row.b.kg, 1)}</td>
                    <td className={`td num ${rateOff(ka) ? "font-semibold text-amber-600" : ""}`} title={rateOff(ka) ? `Ngoài ${RATE_FLAG.min}–${RATE_FLAG.max} kg/h – kiểm tra dữ liệu IoT` : undefined}>{fmt(ka, 2)}</td>
                    {js && (() => { const j = js.get(row.key), wp = j ? wireRatio(j) * 100 : NaN, wg = wireGradeOf(wp); return isFinite(wp) ? <>
                      <td className="td num">{fmt(j!.normKg, 1)}</td>
                      <td className="td num">{fmt(j!.kgDone, 1)}</td>
                      <td className={`td num ${wp <= 100 ? "text-emerald-700" : wp <= 110 ? "font-semibold text-amber-700" : "font-semibold text-red-600"}`}>{pct(wp, 0)}</td>
                      <td className="td text-center">{wg && <span className="inline-flex h-6 w-7 items-center justify-center rounded text-xs font-bold" style={{ color: wg.color, background: wg.bg }}>{wg.g}</span>}</td>
                    </> : <><td className="td num text-slate-400">–</td><td className="td num text-slate-400">–</td><td className="td num text-slate-400" title="Chưa có phiên gắn Joint ID / mối hoàn thành">–</td><td className="td text-center text-slate-400">–</td></>; })()}
                    <td className="td num sticky right-16 z-[5] border-l border-slate-300 bg-blue-50 text-base font-bold"
                      title={`${fmt(row.b.kg, 1)} kg ÷ ${fmt(cg, 1)} công = ${fmt(ks, 2)} kg/công`}>{fmt(ks, 2)}</td>
                    <td className="td sticky right-0 z-[5] w-16 min-w-[4rem] bg-blue-50 text-center">
                      {row.low || !gr ? "–" : <span className="inline-flex h-6 w-7 items-center justify-center rounded text-xs font-bold" style={{ color: gr.color, background: gr.bg }}>{gr.g}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0"><tr className="bg-slate-100 font-semibold">
              <td className="td border-t-2 border-slate-300" colSpan={kind === "crew" ? 2 : 5}>TỔNG</td>
              {kind === "crew" && <td className={ft}>{new Set(logs.map((l) => l.welder_id)).size}</td>}
              <td className={ft}>{fmt(congOf(total, idx), 0)}</td>
              <td className={ft}>{fmt(total.arc, 1)}</td>
              <td className={ft}>{fmt(total.idle, 1)}</td>
              <td className={ft}>{fmt(workH(total), 1)}</td>
              <td className={ft}>{pct(arcPctWork(total), 0)}</td>
              <td className={ft}>{fmt(total.kg, 1)}</td>
              <td className={ft}>{fmt(kgPerArc(total), 2)}</td>
              {js && (() => { let n = 0, a = 0; js.forEach((v) => { n += v.normKg; a += v.kgDone; }); return <><td className={ft}>{fmt(n, 1)}</td><td className={ft}>{fmt(a, 1)}</td><td className={ft}>{pct(n > 0 ? (a / n) * 100 : NaN, 0)}</td><td className={ft}></td></>; })()}
              <td className={`${ft} sticky right-16 border-l bg-slate-100 text-base`}>{fmt(kgPerCong(total, idx), 2)}</td>
              <td className="td sticky right-0 w-16 min-w-[4rem] border-t-2 border-slate-300 bg-slate-100 text-center font-bold">{gradeOf(kgPerCong(total, idx))?.g ?? ""}</td>
            </tr></tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}
