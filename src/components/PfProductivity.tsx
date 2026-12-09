"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { ALL } from "@/lib/aggregate";
import { fmt, monthLabel, SERIES, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { byWelder, hasJointLayer, jointStats } from "@/lib/joints";
import { Dataset, Filters } from "@/lib/types";
import { Card, Empty, Legend, TooltipBox } from "./ui";

/** Xếp loại theo PF (MHR định mức ÷ MHR thực tế) */
export const PF_GRADES = [
  { g: "A", min: 1.0, label: "≥ 1,00", color: "#0a7d22", bg: "#dcf5e0" },
  { g: "B", min: 0.85, label: "0,85–1,00", color: "#1d4ed8", bg: "#dbe7fd" },
  { g: "C", min: 0.7, label: "0,70–0,85", color: "#9a5b00", bg: "#fdf0d5" },
  { g: "D", min: -Infinity, label: "< 0,70", color: "#b91c1c", bg: "#fde2e2" },
];
export const pfGrade = (v: number) => (isFinite(v) ? PF_GRADES.find((x) => v >= x.min)! : null);
export const MIN_EARNED = 8; // MHR ĐM tối thiểu để đưa thợ vào trung bình (≈ 1 công định mức)


interface WRow { id: string; name: string; crew: string; earned: number; actual: number; joints: number; pf: number; inAvg: boolean; gap: number }
interface CRow { id: string; name: string; n: number; nAll: number; earned: number; actual: number; pfAvg: number; pfPool: number; min: number; max: number; nOk: number; nLow: number }

export default function PfProductivity({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const [busy, setBusy] = useState(false);
  const has = hasJointLayer(ds);
  const crewName = (id: string) => shortCrew(ds.crews.find((c) => c.crew_id === id)?.crew_name ?? id);
  const crewColor = (id: string) => SERIES[Math.max(0, ds.crews.findIndex((c) => c.crew_id === id)) % SERIES.length];

  const { welders, crews } = useMemo(() => {
    if (!has) return { welders: [] as WRow[], crews: [] as CRow[] };
    const st = jointStats(ds, filters, byWelder);
    const info = new Map(ds.welders.map((w) => [w.welder_id, w]));
    const ws: WRow[] = [];
    for (const [id, s] of st) {
      if (!(s.earned > 0 || s.actualH > 0)) continue;
      const w = info.get(id);
      const pf = s.actualH > 0 ? s.earned / s.actualH : NaN;
      ws.push({ id, name: w?.welder_name ?? id, crew: w?.crew_id ?? "", earned: s.earned, actual: s.actualH, joints: s.jointsDone, pf, inAvg: s.earned >= MIN_EARNED && isFinite(pf), gap: NaN });
    }
    const cs: CRow[] = ds.crews.map((c) => {
      const all = ws.filter((w) => w.crew === c.crew_id), xs = all.filter((w) => w.inAvg);
      const earned = all.reduce((t, w) => t + w.earned, 0), actual = all.reduce((t, w) => t + w.actual, 0);
      const pfs = xs.map((w) => w.pf);
      return {
        id: c.crew_id, name: shortCrew(c.crew_name), n: xs.length, nAll: all.length, earned, actual,
        pfAvg: pfs.length ? pfs.reduce((t, v) => t + v, 0) / pfs.length : NaN, pfPool: actual > 0 ? earned / actual : NaN,
        min: pfs.length ? Math.min(...pfs) : NaN, max: pfs.length ? Math.max(...pfs) : NaN,
        nOk: pfs.filter((v) => v >= 1).length, nLow: pfs.filter((v) => v < 0.7).length,
      };
    }).filter((c) => c.nAll > 0);
    const avgOf = new Map(cs.map((c) => [c.id, c.pfAvg]));
    ws.forEach((w) => { const a = avgOf.get(w.crew); w.gap = w.inAvg && isFinite(a ?? NaN) ? w.pf - (a as number) : NaN; });
    return { welders: ws, crews: cs };
  }, [ds, filters, has]);

  const yard = useMemo(() => {
    const xs = welders.filter((w) => w.inAvg);
    return { avg: xs.length ? xs.reduce((t, w) => t + w.pf, 0) / xs.length : NaN, n: xs.length };
  }, [welders]);

  // Biểu đồ chấm: x = chỉ số tổ + độ lệch ngang để các chấm không chồng nhau
  const dots = useMemo(() => crews.flatMap((c, i) => {
    const xs = welders.filter((w) => w.crew === c.id && w.inAvg).sort((a, b) => a.pf - b.pf);
    return xs.map((w, k) => ({ x: i + (xs.length > 1 ? (k / (xs.length - 1) - 0.5) * 0.5 : 0), y: w.pf, w, crew: c.id }));
  }), [crews, welders]);
  const avgMarks = crews.map((c, i) => ({ x: i, y: c.pfAvg, c }));
  const yMax = Math.max(1.2, ...dots.map((d) => d.y)) * 1.08;

  if (!has) return null;
  const scope = `${monthLabel(filters.month)}${filters.project !== ALL ? " · " + filters.project : ""}`;
  if (!welders.length) return <Card title={`Năng suất tổ theo PF trung bình thợ – ${scope}`}><Empty text="Chưa có mối hoàn thành trong kỳ đang lọc." /></Card>;

  const onXlsx = async () => {
    setBusy(true);
    try {
      await exportXlsx([
        { name: "Nang_suat_to", rows: crews.map((r) => ({ to: r.name, so_tho_tinh_TB: r.n, so_tho_co_du_lieu: r.nAll, mhr_dm: +r.earned.toFixed(2), mhr_thuc_te: +r.actual.toFixed(2), pf_tb_tho: isFinite(r.pfAvg) ? +r.pfAvg.toFixed(3) : "", pf_gop: isFinite(r.pfPool) ? +r.pfPool.toFixed(3) : "", pf_min: isFinite(r.min) ? +r.min.toFixed(3) : "", pf_max: isFinite(r.max) ? +r.max.toFixed(3) : "", tho_dat: r.nOk, tho_duoi_07: r.nLow, xep_loai: pfGrade(r.pfAvg)?.g ?? "" })) },
        { name: "Nang_suat_tho", rows: welders.map((r) => ({ to: crewName(r.crew), welder_id: r.id, ho_ten: r.name, moi_hoan_thanh: +r.joints.toFixed(2), mhr_dm: +r.earned.toFixed(2), mhr_thuc_te: +r.actual.toFixed(2), pf: isFinite(r.pf) ? +r.pf.toFixed(3) : "", tinh_vao_TB: r.inAvg ? "Có" : "Không (< 8 MHR ĐM)", xep_loai: r.inAvg ? pfGrade(r.pf)?.g ?? "" : "", chenh_pf_tb_to: isFinite(r.gap) ? +r.gap.toFixed(3) : "" })) },
      ], `PTSC_MC_Nang_suat_PF_${filters.month}.xlsx`);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={`PF trung bình theo tổ – ${scope}`} sub={`PF thợ = MHR ĐM mối hoàn thành ÷ (giờ hàn + chờ) phiên NEW · PF tổ = TB các thợ (≥ ${MIN_EARNED} MHR ĐM) · TB yard ${fmt(yard.avg, 2)} (${yard.n} thợ)`}
          right={<button className="btn whitespace-nowrap" onClick={onXlsx} disabled={busy}>{busy ? "Đang xuất…" : "⬇ Excel"}</button>}>
          <Legend items={PF_GRADES.map((g) => ({ color: g.color, label: `${g.g} ${g.label}` }))} />
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={crews} margin={{ left: 8, right: 64, top: 24 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} domain={[0, (m: number) => Math.max(1.2, m * 1.1)]} tickFormatter={(v) => fmt(v, 1)} width={40} label={{ value: "PF", position: "top", offset: 10, fill: "#666", fontSize: 11 }} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(x: any) => x.active && x.payload?.length ? (() => { const r: CRow = x.payload[0].payload; return <TooltipBox title={r.name} rows={[
                  { label: "PF TB thợ", value: fmt(r.pfAvg, 2), color: pfGrade(r.pfAvg)?.color }, { label: "PF min – max", value: `${fmt(r.min, 2)} – ${fmt(r.max, 2)}` },
                  { label: "Số thợ", value: `${r.n}` }, { label: "Thợ đạt ≥ 1,0", value: `${r.nOk}` }, { label: "PF gộp (tham khảo)", value: fmt(r.pfPool, 2) }]} />; })() : null} />
                <ReferenceLine y={1} stroke="#0a7d22" strokeDasharray="4 4" label={{ value: "Đạt ĐM = 1,0", position: "right", fill: "#0a7d22", fontSize: 11 }} />
                <Bar dataKey="pfAvg" radius={[4, 4, 0, 0]} maxBarSize={48} label={{ position: "top", fill: "#334155", fontSize: 11, formatter: (v: any) => fmt(v, 2) }}>
                  {crews.map((c) => <Cell key={c.id} fill={pfGrade(c.pfAvg)?.color ?? "#9ca3af"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={`PF từng thợ theo tổ – ${scope}`} sub="Mỗi chấm = 1 thợ · vạch ngang đậm = PF TB của tổ · chấm càng trải rộng = tổ càng chênh lệch tay nghề/phân công">
          <div className="h-64">
            <ResponsiveContainer>
              <ScatterChart margin={{ left: 8, right: 64, top: 16, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis type="number" dataKey="x" domain={[-0.5, crews.length - 0.5]} ticks={crews.map((_, i) => i)} tickFormatter={(i) => crews[i]?.name ?? ""} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} allowDecimals={false} />
                <YAxis type="number" dataKey="y" domain={[0, yMax]} tickFormatter={(v) => fmt(v, 1)} tickLine={false} axisLine={false} width={40} label={{ value: "PF", position: "top", offset: 6, fill: "#666", fontSize: 11 }} />
                <ZAxis range={[60, 60]} />
                <ReferenceLine y={1} stroke="#0a7d22" strokeDasharray="4 4" label={{ value: "1,0", position: "right", fill: "#0a7d22", fontSize: 11 }} />
                <Tooltip cursor={false} content={(x: any) => {
                  const d = x.active && x.payload?.[0]?.payload; if (!d) return null;
                  if (d.w) return <TooltipBox title={`${d.w.id} · ${d.w.name}`} rows={[{ label: "Tổ", value: crewName(d.crew), color: crewColor(d.crew) }, { label: "PF", value: fmt(d.y, 2) }, { label: "MHR ĐM / thực tế", value: `${fmt(d.w.earned, 1)} / ${fmt(d.w.actual, 1)}` }, { label: "Xếp loại", value: pfGrade(d.y)?.g ?? "–" }]} />;
                  return <TooltipBox title={d.c.name} rows={[{ label: "PF TB thợ", value: fmt(d.c.pfAvg, 2) }]} />;
                }} />
                <Scatter data={dots} shape={(p: any) => <circle cx={p.cx} cy={p.cy} r={5} fill={crewColor(p.payload.crew)} fillOpacity={0.85} stroke="#fff" strokeWidth={1.5} />} />
                <Scatter data={avgMarks} shape={(p: any) => <line x1={p.cx - 34} x2={p.cx + 34} y1={p.cy} y2={p.cy} stroke="#0f172a" strokeWidth={3} strokeLinecap="round" />} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

    </div>
  );
}
