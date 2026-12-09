"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Fragment, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ALL, filterLogs } from "@/lib/aggregate";
import { fmt, monthLabel, pct, SERIES, seqColor, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { Dataset, Filters } from "@/lib/types";
import DataTable, { Col } from "./DataTable";
import { Card, Empty, Legend, StatusChip, TooltipBox } from "./ui";

type WM = { id: string; name: string; crew: string; byM: Map<string, number>; dM: Map<string, Set<string>> };
type Grp = "Chủ lực" | "Ổn định" | "Thiếu việc" | "Cần kèm cặp";
const GRP: Record<Grp, { tone: "good" | "neutral" | "warning" | "serious"; act: string }> = {
  "Chủ lực": { tone: "good", act: "Giao mối khó / khối lượng lớn, làm thợ chính dẫn tổ" },
  "Ổn định": { tone: "neutral", act: "Duy trì phân công hiện tại" },
  "Thiếu việc": { tone: "warning", act: "Ít giờ đứng máy nhưng năng suất bình thường → giao thêm việc / điều sang tổ thiếu người" },
  "Cần kèm cặp": { tone: "serious", act: "Đủ giờ nhưng kg/h thấp → kèm cặp, kiểm tra WPS/máy, mối giao có quá nhỏ" },
};
const q = (xs: number[], p: number) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p; const lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };

/** Khối sắp xếp tổ/thợ dựa trên khối lượng hàn hàng tháng (kg dây IoT) */
export default function MonthlyAllocation({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const [busy, setBusy] = useState(false);
  const logs = useMemo(() => filterLogs(ds.logs, filters, { ignoreMonth: true }), [ds, filters]);
  const months = useMemo(() => Array.from(new Set(logs.map((l) => l.month))).sort(), [logs]);
  const sel = filters.month !== ALL && months.includes(filters.month) ? filters.month : months[months.length - 1];
  const prev = months[months.indexOf(sel) - 1];
  const crewName = (id: string) => shortCrew(ds.crews.find((c) => c.crew_id === id)?.crew_name ?? id);
  const crewIds = useMemo(() => ds.crews.map((c) => c.crew_id).filter((id) => logs.some((l) => l.crew_id === id)), [ds, logs]);
  const crewColor = (id: string) => SERIES[Math.max(0, ds.crews.findIndex((c) => c.crew_id === id)) % SERIES.length];

  // 1. Thợ × Tháng
  const wm = useMemo(() => {
    const m = new Map<string, WM>();
    for (const l of logs) {
      let r = m.get(l.welder_id);
      if (!r) { r = { id: l.welder_id, name: l.welder_name, crew: l.crew_id, byM: new Map(), dM: new Map() }; m.set(l.welder_id, r); }
      r.byM.set(l.month, (r.byM.get(l.month) ?? 0) + l.deposited_weight_kg);
      (r.dM.get(l.month) ?? r.dM.set(l.month, new Set()).get(l.month)!).add(l.date);
    }
    return Array.from(m.values()).sort((a, b) => a.crew.localeCompare(b.crew) || (b.byM.get(sel) ?? 0) - (a.byM.get(sel) ?? 0));
  }, [logs, sel]);
  const lastDate = useMemo(() => logs.reduce((m, l) => (l.date > m ? l.date : m), ""), [logs]);
  const partial = (mo: string) => { const [y, mm] = mo.split("-").map(Number); const end = new Date(y, mm, 0).getDate(); return lastDate.startsWith(mo) && Number(lastDate.slice(8, 10)) < end; };

  // 2. kg theo Tổ qua các tháng
  const crewMonth = useMemo(() => months.map((mo) => {
    const row: any = { key: monthLabel(mo) };
    crewIds.forEach((c) => (row[c] = 0));
    logs.forEach((l) => { if (l.month === mo) row[l.crew_id] = (row[l.crew_id] ?? 0) + l.deposited_weight_kg; });
    return row;
  }), [months, crewIds, logs]);

  // 3–4. Tháng đang chọn: theo tổ
  const cur = useMemo(() => logs.filter((l) => l.month === sel), [logs, sel]);
  const crewBal = useMemo(() => {
    const yardW = new Set(cur.map((l) => l.welder_id)).size;
    const yardKg = cur.reduce((s, l) => s + l.deposited_weight_kg, 0);
    const avg = yardW ? yardKg / yardW : NaN;
    const rows = crewIds.map((c) => {
      const xs = cur.filter((l) => l.crew_id === c);
      const n = new Set(xs.map((l) => l.welder_id)).size, kg = xs.reduce((s, l) => s + l.deposited_weight_kg, 0);
      const need = avg > 0 ? kg / avg : NaN, diff = n - need;
      return { id: c, name: crewName(c), n, kg, kgW: n ? kg / n : NaN, vs: avg > 0 && n ? (kg / n / avg) * 100 : NaN, need, diff };
    }).filter((r) => r.n > 0);
    return { rows, avg, yardW, yardKg };
  }, [cur, crewIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // 5. Phân nhóm thợ
  const groups = useMemo(() => {
    const m = new Map<string, { id: string; name: string; crew: string; kg: number; h: number; days: Set<string> }>();
    for (const l of cur) {
      let r = m.get(l.welder_id);
      if (!r) { r = { id: l.welder_id, name: l.welder_name, crew: l.crew_id, kg: 0, h: 0, days: new Set() }; m.set(l.welder_id, r); }
      r.kg += l.deposited_weight_kg; r.h += l.arc_on_hours + l.idle_hours; r.days.add(l.date);
    }
    const rs = Array.from(m.values()).map((r) => ({ ...r, nd: r.days.size, kgh: r.h > 0 ? r.kg / r.h : NaN }));
    const kg75 = q(rs.map((r) => r.kg), 0.75), h25 = q(rs.map((r) => r.h), 0.25);
    const r25 = q(rs.filter((r) => isFinite(r.kgh)).map((r) => r.kgh), 0.25), r50 = q(rs.filter((r) => isFinite(r.kgh)).map((r) => r.kgh), 0.5);
    const out = rs.map((r) => {
      let g: Grp = "Ổn định";
      if (r.kg >= kg75 && r.kgh >= r50) g = "Chủ lực";
      else if (r.h > h25 && r.kgh <= r25) g = "Cần kèm cặp";
      else if (r.h <= h25 && r.kgh > r25) g = "Thiếu việc";
      return { ...r, g };
    });
    return { rows: out, kg75, h25, r25, r50 };
  }, [cur]);

  if (!logs.length || !sel) return <Card title="Sắp xếp tổ/thợ theo khối lượng tháng"><Empty /></Card>;

  const onXlsx = async () => {
    setBusy(true);
    try {
      await exportXlsx([
        { name: "Tho_x_Thang_kg", rows: heatRows(wm, months, crewIds, crewName, partial) },
        { name: "Can_doi_to_" + sel, rows: crewBal.rows.map((r) => ({ to: r.name, so_tho: r.n, kg: +r.kg.toFixed(1), kg_tho: +r.kgW.toFixed(1), pct_tb_yard: +r.vs.toFixed(0), so_tho_can: +r.need.toFixed(1), chenh_lech: +r.diff.toFixed(1) })) },
        { name: "Phan_nhom_tho_" + sel, rows: groups.rows.map((r) => ({ to: crewName(r.crew), welder_id: r.id, ho_ten: r.name, kg: +r.kg.toFixed(1), gio_han_cho: +r.h.toFixed(1), ngay_iot: r.nd, kg_h: isFinite(r.kgh) ? +r.kgh.toFixed(3) : "", nhom: r.g, de_xuat: GRP[r.g].act })) },
      ], `PTSC_MC_Sap_xep_to_tho_${sel}.xlsx`);
    } finally { setBusy(false); }
  };

  const balCols: Col<(typeof crewBal.rows)[number]>[] = [
    { id: "name", label: "Tổ", get: (r) => r.name },
    { id: "n", label: "Số thợ", num: true, get: (r) => r.n },
    { id: "kg", label: "kg", num: true, get: (r) => r.kg, render: (r) => fmt(r.kg, 0) },
    { id: "kgW", label: "kg/thợ", num: true, get: (r) => r.kgW, render: (r) => fmt(r.kgW, 1) },
    { id: "vs", label: "% TB yard", num: true, get: (r) => r.vs, render: (r) => pct(r.vs, 0) },
    { id: "need", label: "Số thợ cần", num: true, get: (r) => r.need, render: (r) => fmt(r.need, 1), title: "= kg của tổ ÷ kg/thợ TB yard" },
    { id: "diff", label: "Chênh lệch", num: true, get: (r) => r.diff, render: (r) => <span className={r.diff >= 1 ? "text-amber-700" : r.diff <= -1 ? "text-red-600" : ""}>{r.diff > 0 ? "+" : ""}{fmt(r.diff, 1)}</span>, title: "Số thợ hiện có − số thợ cần. + dư / − thiếu" },
    { id: "nd", label: "Nhận định", get: (r) => r.diff, render: (r) => r.diff >= 1 ? <StatusChip tone="warning" label={`Dư ~${Math.round(r.diff)} thợ → hỗ trợ tổ thiếu`} /> : r.diff <= -1 ? <StatusChip tone="critical" label={`Thiếu ~${Math.round(-r.diff)} thợ`} /> : <StatusChip tone="good" label="Cân bằng" /> },
  ];
  const gCols: Col<(typeof groups.rows)[number]>[] = [
    { id: "crew", label: "Tổ", get: (r) => r.crew, render: (r) => crewName(r.crew) },
    { id: "id", label: "ID thợ", get: (r) => r.id, render: (r) => <span className="font-mono text-xs">{r.id}</span> },
    { id: "name", label: "Họ tên", get: (r) => r.name },
    { id: "kg", label: "kg tháng", num: true, get: (r) => r.kg, render: (r) => fmt(r.kg, 1) },
    { id: "h", label: "Giờ hàn + chờ", num: true, get: (r) => r.h, render: (r) => fmt(r.h, 1) },
    { id: "nd", label: "Ngày IoT", num: true, get: (r) => r.nd },
    { id: "kgh", label: "kg/h", num: true, get: (r) => r.kgh, render: (r) => fmt(r.kgh, 2), title: "kg ÷ (giờ hàn + giờ chờ)" },
    { id: "g", label: "Nhóm", get: (r) => (["Chủ lực", "Ổn định", "Thiếu việc", "Cần kèm cặp"] as Grp[]).indexOf(r.g), render: (r) => <StatusChip tone={GRP[r.g].tone as any} label={r.g} /> },
    { id: "act", label: "Đề xuất", get: (r) => GRP[r.g].act, render: (r) => <span className="text-xs text-slate-600">{GRP[r.g].act}</span> },
  ];
  const cnt = (g: Grp) => groups.rows.filter((r) => r.g === g).length;

  return (
    <div className="space-y-4">
      <WelderMonthHeat wm={wm} months={months} sel={sel} prev={prev} crewIds={crewIds} crewName={crewName} crewColor={crewColor} partial={partial} lastDate={lastDate}
        sub={filters.project !== ALL ? filters.project : ""} onXlsx={onXlsx} busy={busy} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Khối lượng hàn theo Tổ qua các tháng (kg)" right={<Legend items={crewIds.map((c) => ({ color: crewColor(c), label: crewName(c) }))} />}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={crewMonth} margin={{ left: 8, right: 8, top: 16 }} barGap={2}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="key" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} width={56} label={{ value: "kg", position: "top", offset: 6, fill: "#666", fontSize: 11 }} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(x: any) => x.active && x.payload?.length ? <TooltipBox title={x.label} rows={x.payload.map((p: any) => ({ label: crewName(p.dataKey), value: fmt(p.value, 0) + " kg", color: p.fill }))} /> : null} />
                {crewIds.map((c) => <Bar key={c} dataKey={c} fill={crewColor(c)} radius={[4, 4, 0, 0]} maxBarSize={22} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={`kg/thợ theo Tổ – ${monthLabel(sel)}`} sub={`Đường đứt = TB yard ${fmt(crewBal.avg, 1)} kg/thợ (${fmt(crewBal.yardKg, 0)} kg ÷ ${crewBal.yardW} thợ)`}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={crewBal.rows} margin={{ left: 8, right: 56, top: 20 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} width={48} label={{ value: "kg/thợ", position: "top", offset: 8, fill: "#666", fontSize: 11 }} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(x: any) => x.active && x.payload?.length ? <TooltipBox title={x.payload[0].payload.name} rows={[
                  { label: "kg/thợ", value: fmt(x.payload[0].payload.kgW, 1), color: crewColor(x.payload[0].payload.id) },
                  { label: "Số thợ", value: String(x.payload[0].payload.n) }, { label: "% TB yard", value: pct(x.payload[0].payload.vs, 0) }]} /> : null} />
                <ReferenceLine y={crewBal.avg} stroke="#334155" strokeDasharray="4 4" label={{ value: "TB yard", position: "right", fill: "#334155", fontSize: 11 }} />
                <Bar dataKey="kgW" radius={[4, 4, 0, 0]} maxBarSize={44} fill={SERIES[0]} label={{ position: "top", fill: "#334155", fontSize: 11, formatter: (v: any) => fmt(v, 0) }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title={`Cân đối nhân lực tổ – ${monthLabel(sel)}`} sub="Số thợ cần = kg của tổ ÷ kg/thợ TB yard · chênh lệch ≥ +1 = dư, ≤ −1 = thiếu">
        <DataTable rows={crewBal.rows} cols={balCols} rowKey={(r) => r.id} initialSort={{ k: "diff", desc: false }} maxH="40vh" />
      </Card>

      <Card title={`Phân nhóm thợ – ${monthLabel(sel)}`}
        sub={`Chủ lực: kg ≥ ${fmt(groups.kg75, 0)} (P75) & kg/h ≥ ${fmt(groups.r50, 2)} (trung vị) · Cần kèm cặp: giờ > ${fmt(groups.h25, 0)} h (P25) & kg/h ≤ ${fmt(groups.r25, 2)} (P25) · Thiếu việc: giờ ≤ ${fmt(groups.h25, 0)} h & kg/h > ${fmt(groups.r25, 2)}`}
        right={<div className="flex flex-wrap gap-1.5">{(Object.keys(GRP) as Grp[]).map((g) => <StatusChip key={g} tone={GRP[g].tone as any} label={`${g}: ${cnt(g)}`} />)}</div>}>
        <DataTable rows={groups.rows} cols={gCols} rowKey={(r) => r.id} initialSort={{ k: "g", desc: false }} maxH="50vh" />
      </Card>
    </div>
  );
}

// ---------- Bảng Thợ × Tháng ----------
type Metric = "kg" | "kgd";
type SortBy = "sel" | "avg" | "trend";
interface Agg { kg: Map<string, number>; d: Map<string, number>; n: number }
const kgOf = (g: Agg, mo: string) => g.kg.get(mo) ?? 0;
const kgdOf = (g: Agg, mo?: string) => { if (!mo) return NaN; const d = g.d.get(mo) ?? 0; return d ? kgOf(g, mo) / d : NaN; };
const fromW = (w: WM): Agg => ({ kg: w.byM, d: new Map(Array.from(w.dM.entries()).map(([k, v]) => [k, v.size])), n: 1 });
function sumAgg(xs: Agg[]): Agg {
  const kg = new Map<string, number>(), d = new Map<string, number>();
  xs.forEach((x) => { x.kg.forEach((v, k) => kg.set(k, (kg.get(k) ?? 0) + v)); x.d.forEach((v, k) => d.set(k, (d.get(k) ?? 0) + v)); });
  return { kg, d, n: xs.length };
}
const avgFull = (g: Agg, months: string[], partial: (m: string) => boolean, metric: Metric) => {
  const full = months.filter((mo) => !partial(mo)); const ms = metric === "kgd" ? months : full.length ? full : months;
  const vs = ms.map((mo) => (metric === "kg" ? kgOf(g, mo) : kgdOf(g, mo))).filter((v) => isFinite(v));
  return vs.length ? vs.reduce((s, v) => s + v, 0) / (metric === "kg" ? ms.length : vs.length) : NaN;
};
const trendOf = (g: Agg, sel: string, prev?: string) => { const a = kgdOf(g, sel), p = kgdOf(g, prev); if (!(isFinite(a) && isFinite(p) && p > 0)) return NaN; return Math.round(((a - p) / p) * 100) || 0; };

export function heatRows(wm: WM[], months: string[], crewIds: string[], crewName: (id: string) => string, partial: (m: string) => boolean) {
  const rows: Record<string, string | number>[] = [];
  const line = (to: string, id: string, name: string, g: Agg) => ({ to, welder_id: id, ho_ten: name, ...Object.fromEntries(months.map((mo) => [monthLabel(mo) + (partial(mo) ? "*" : ""), +kgOf(g, mo).toFixed(2)])), tb_thang_du: +(avgFull(g, months, partial, "kg") || 0).toFixed(2) });
  for (const c of crewIds) {
    const ws = wm.filter((w) => w.crew === c);
    if (!ws.length) continue;
    ws.forEach((w) => rows.push(line(crewName(c), w.id, w.name, fromW(w))));
    rows.push(line(crewName(c), "", `TỔNG ${crewName(c).toUpperCase()} (${ws.length} thợ)`, sumAgg(ws.map(fromW))));
  }
  rows.push(line("", "", `TỔNG YARD (${wm.length} thợ)`, sumAgg(wm.map(fromW))));
  return rows;
}

function WelderMonthHeat({ wm, months, sel, prev, crewIds, crewName, crewColor, partial, lastDate, sub, onXlsx, busy }: {
  wm: WM[]; months: string[]; sel: string; prev?: string; crewIds: string[]; crewName: (id: string) => string; crewColor: (id: string) => string;
  partial: (m: string) => boolean; lastDate: string; sub: string; onXlsx: () => void; busy: boolean;
}) {
  const [metric, setMetric] = useState<Metric>("kg");
  const [sortBy, setSortBy] = useState<SortBy>("sel");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const val = (g: Agg, mo: string) => (metric === "kg" ? kgOf(g, mo) : kgdOf(g, mo));
  const dec = metric === "kg" ? 0 : 1;
  const welders = useMemo(() => wm.map((w) => ({ w, g: fromW(w) })), [wm]);
  const max = useMemo(() => {
    let m = 0;
    for (const { g } of welders) for (const mo of months) { if (metric === "kg" && partial(mo)) continue; const v = val(g, mo); if (isFinite(v) && v > m) m = v; }
    return m || 1;
  }, [welders, months, metric]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = (g: Agg) => (sortBy === "sel" ? val(g, sel) : sortBy === "avg" ? avgFull(g, months, partial, metric) : trendOf(g, sel, prev));
  const groups = crewIds.map((c) => {
    const ws = welders.filter((x) => x.w.crew === c).sort((a, b) => (isFinite(key(b.g)) ? key(b.g) : -1e9) - (isFinite(key(a.g)) ? key(a.g) : -1e9));
    return { c, ws, g: sumAgg(ws.map((x) => x.g)) };
  }).filter((x) => x.ws.length);
  const yard = sumAgg(welders.map((x) => x.g));
  const dd = lastDate ? `${lastDate.slice(8, 10)}/${lastDate.slice(5, 7)}` : "";
  const hatch = "repeating-linear-gradient(135deg,#f1f5f9 0 6px,#e2e8f0 6px 8px)";

  const cells = (g: Agg, strong = false) => months.map((mo) => {
    const v = val(g, mo), isP = partial(mo) && metric === "kg";
    const c = seqColor(isFinite(v) ? v : 0, max);
    const style = strong ? undefined : isP ? { background: hatch } : isFinite(v) && v > 0 ? { background: c.bg, color: c.fg } : undefined;
    return <td key={mo} className={`td num w-24 ${mo === sel ? "ring-1 ring-inset ring-brand-600/40" : ""} ${strong ? "font-semibold" : ""}`} style={style}>{isFinite(v) && v > 0 ? fmt(v, dec) : "–"}</td>;
  });
  const trendCell = (g: Agg, strong = false) => {
    const t = trendOf(g, sel, prev);
    return <td title={prev ? `kg/ngày hàn ${monthLabel(prev)}: ${fmt(kgdOf(g, prev), 1)} → ${monthLabel(sel)}: ${fmt(kgdOf(g, sel), 1)}` : undefined}
      className={`td num w-28 ${strong ? "font-semibold" : ""} ${t >= 10 ? "text-emerald-700" : t <= -10 ? "text-red-600" : "text-slate-500"}`}>
      {isFinite(t) ? `${t >= 10 ? "▲" : t <= -10 ? "▼" : "▬"} ${t > 0 ? "+" : ""}${fmt(t, 0)}%` : "–"}</td>;
  };
  const avgCell = (g: Agg, strong = true) => <td className={`td num w-24 ${strong ? "font-semibold" : ""}`}>{fmt(avgFull(g, months, partial, metric), dec)}</td>;
  const toggle = (c: string) => setClosed((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const allClosed = closed.size === groups.length;

  return (
    <Card title={`Khối lượng hàn theo tháng – Thợ × Tháng (${metric === "kg" ? "kg" : "kg/ngày hàn"})`}
      sub={`Kg dây IoT · xu hướng = kg/ngày hàn ${monthLabel(sel)} so với ${prev ? monthLabel(prev) : "–"}${sub ? " · " + sub : ""}`}
      right={<>
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs">
          {(["kg", "kgd"] as const).map((m) => <button key={m} onClick={() => setMetric(m)} className={`px-2.5 py-1 ${metric === m ? "bg-brand-600 text-white" : "bg-white text-slate-600"}`}>{m === "kg" ? "kg" : "kg/ngày hàn"}</button>)}
        </div>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">Sắp xếp trong tổ
          <select className="sel" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)}>
            <option value="sel">{metric === "kg" ? "kg" : "kg/ngày"} {monthLabel(sel)}</option>
            <option value="avg">TB tháng</option>
            <option value="trend">Xu hướng</option>
          </select>
        </label>
        <button className="btn" onClick={() => setClosed(allClosed ? new Set() : new Set(groups.map((x) => x.c)))}>{allClosed ? "Mở tất cả tổ" : "Thu gọn tất cả tổ"}</button>
        <button className="btn-primary" onClick={onXlsx} disabled={busy}>{busy ? "Đang xuất…" : "⬇ Excel sắp xếp tổ/thợ"}</button>
      </>}>
      <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200">
        <table className="w-auto min-w-full table-fixed">
          <colgroup><col className="w-28" /><col className="w-52" />{months.map((mo) => <col key={mo} className="w-24" />)}<col className="w-24" /><col className="w-28" /><col /></colgroup>
          <thead className="sticky top-0 z-10"><tr>
            <th className="th">ID thợ</th><th className="th">Họ tên</th>
            {months.map((mo) => <th key={mo} title={partial(mo) ? `Tháng chưa đủ ngày – dữ liệu đến ${dd}` : undefined} className={`th text-right ${mo === sel ? "!text-brand-700" : ""}`}>{monthLabel(mo)}{partial(mo) ? "*" : ""}</th>)}
            <th className="th text-right" title={metric === "kg" ? "TB kg/tháng – chỉ tính các tháng đủ ngày" : "TB kg/ngày hàn các tháng"}>TB tháng</th>
            <th className="th text-right" title="So sánh kg/ngày hàn (kg ÷ số ngày có IoT) giữa 2 tháng → không bị lệch khi tháng chưa đủ ngày">Xu hướng</th>
            <th className="th" />
          </tr></thead>
          <tbody>
            {groups.map(({ c, ws, g }) => (
              <Fragment key={c}>
                <tr className="cursor-pointer bg-slate-100 hover:bg-slate-200/70" onClick={() => toggle(c)}>
                  <td className="td whitespace-nowrap font-semibold" colSpan={2}>
                    <span className="mr-1.5 inline-block w-3 text-slate-500">{closed.has(c) ? "▸" : "▾"}</span>
                    <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: crewColor(c) }} />
                    {crewName(c)} <span className="font-normal text-slate-500">· {ws.length} thợ</span>
                  </td>
                  {cells(g, true)}{avgCell(g)}{trendCell(g, true)}<td className="td" />
                </tr>
                {!closed.has(c) && ws.map(({ w, g: wg }) => (
                  <tr key={w.id} className="hover:bg-slate-50">
                    <td className="td pl-8 text-xs text-slate-600">{w.id}</td>
                    <td className="td truncate whitespace-nowrap" title={w.name}>{w.name}</td>
                    {cells(wg)}{avgCell(wg, false)}{trendCell(wg)}<td className="td" />
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0">
            <tr className="bg-slate-200 font-semibold [&>td]:bg-slate-200">
              <td className="td" colSpan={2}>Tổng yard <span className="font-normal text-slate-600">· {welders.length} thợ</span></td>
              {cells(yard, true)}{avgCell(yard)}{trendCell(yard, true)}<td className="td" />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Màu ô càng đậm = giá trị càng lớn · dòng tổ = tổng kg của tổ{metric === "kgd" ? " ÷ tổng ngày hàn của các thợ" : ""} · bấm dòng tổ để thu gọn/mở · ▲/▼ khi kg/ngày hàn tăng/giảm ≥ 10% (rê chuột để xem 2 giá trị) · Bộ lọc Tháng = “Tất cả” → so tháng gần nhất ({monthLabel(sel)})
        {months.some(partial) ? ` · * tháng chưa đủ ngày (dữ liệu đến ${dd})${metric === "kg" ? ": nền sọc, không tô màu, không tính vào TB tháng – chuyển sang “kg/ngày hàn” để so sánh" : ""}` : ""}.
      </p>
    </Card>
  );
}
