"use client";
import { useEffect, useMemo, useState } from "react";
import { ALL, arcPctWork, bucketOf, congIndex, congOf, filterLogs, gradeOf, inSpec, kgPerArc, kgPerCong } from "@/lib/aggregate";
import { fmt, monthLabel, pct, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { byWelder, hasJointLayer, jointStats, JStat, pf, rejRate, reweldPct, score, scoreBand, scoreParts, wireRatio } from "@/lib/joints";
import { Dataset, Filters } from "@/lib/types";
import { Card, Empty, StatusChip } from "./ui";

export default function WelderCardTab({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const f0 = useMemo(() => ({ ...filters, welder: "" }), [filters]);
  const logs = useMemo(() => filterLogs(ds.logs, f0), [ds, f0]);
  const idx = useMemo(() => congIndex(ds.logs, ds.attendance), [ds]);
  const has = hasJointLayer(ds);
  const stats = useMemo(() => (has ? jointStats(ds, f0, byWelder) : new Map<string, JStat>()), [ds, f0, has]);

  const welders = useMemo(() => {
    const ids = Array.from(new Set(logs.map((l) => l.welder_id)));
    return ids.map((id) => ({ id, name: ds.welders.find((w) => w.welder_id === id)?.welder_name ?? id, crew: ds.welders.find((w) => w.welder_id === id)?.crew_id ?? "", sc: score(stats.get(id)) }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [logs, ds, stats]);
  const ranked = useMemo(() => welders.filter((w) => isFinite(w.sc)).sort((a, b) => b.sc - a.sc), [welders]);

  const q = filters.welder.trim().toLowerCase();
  const [sel, setSel] = useState("");
  useEffect(() => {
    const hit = q ? welders.find((w) => w.id.toLowerCase().includes(q) || w.name.toLowerCase().includes(q)) : undefined;
    if (hit) setSel(hit.id);
    else if (!welders.some((w) => w.id === sel)) setSel(ranked[0]?.id ?? welders[0]?.id ?? "");
  }, [welders, ranked, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const w = welders.find((x) => x.id === sel);
  const wl = useMemo(() => logs.filter((l) => l.welder_id === sel), [logs, sel]);
  const b = useMemo(() => bucketOf(wl), [wl]);
  if (!welders.length) return <Card title="Phiếu đánh giá thợ hàn"><Empty /></Card>;

  const s = stats.get(sel);
  const kc = kgPerCong(b, idx), g = gradeOf(kc);
  const sc = score(s), band = scoreBand(sc), parts = s ? scoreParts(s) : null;
  const rankAll = ranked.findIndex((x) => x.id === sel) + 1;
  const crewRanked = ranked.filter((x) => x.crew === w?.crew);
  const rankCrew = crewRanked.findIndex((x) => x.id === sel) + 1;
  const crewName = shortCrew(ds.crews.find((c) => c.crew_id === w?.crew)?.crew_name ?? w?.crew ?? "");
  const projects = Array.from(new Set(wl.map((l) => l.project_id))).sort().join(", ");
  const cats = s ? Object.entries(s.byCat).sort() : [];
  const types = s ? Object.entries(s.byType).sort() : [];

  const onXlsx = () => exportXlsx([
    { name: "Phieu_tho", rows: [{
      welder_id: sel, welder_name: w?.name, crew: crewName, period: monthLabel(filters.month), projects,
      deposited_kg: +b.kg.toFixed(2), so_cong: +congOf(b, idx).toFixed(2), kg_per_cong: +kc.toFixed(2), grade: g?.g ?? "",
      arc_h: +b.arc.toFixed(2), idle_h: +b.idle.toFixed(2), arc_on_pct: +(arcPctWork(b) || 0).toFixed(1), kg_per_arc_h: +(kgPerArc(b) || 0).toFixed(2), in_spec_pct: +(inSpec(b) || 0).toFixed(1),
      joints_done: s?.jointsDone ?? "", length_done_m: s ? +s.lengthDoneM.toFixed(2) : "", norm_mhr: s ? +s.earned.toFixed(2) : "", actual_mhr: s ? +s.actualH.toFixed(2) : "",
      pf: s ? +(pf(s) || 0).toFixed(3) : "", wire_ratio: s ? +(wireRatio(s) || 0).toFixed(3) : "", reweld_h: s ? +s.rwH.toFixed(2) : "", repair_rate_pct: s ? +(rejRate(s) || 0).toFixed(2) : "",
      confirmed_mhr: s ? +s.confirmedMhr.toFixed(2) : "", score: isFinite(sc) ? +sc.toFixed(1) : "", rating: band?.label ?? "", rank: rankAll ? `${rankAll}/${ranked.length}` : "",
    }] },
    { name: "Theo_phan_loai", rows: cats.map(([k, v]) => ({ category: k, joints_done: v.n, length_m: +v.m.toFixed(2), kg: +v.kg.toFixed(2), norm_mhr: +v.earned.toFixed(2), actual_mhr: +v.actual.toFixed(2), pf: v.actual > 0 ? +(v.earned / v.actual).toFixed(3) : "" })) },
    { name: "Theo_loai_han", rows: types.map(([k, v]) => ({ weld_type: k, joints_done: v.n, length_m: +v.m.toFixed(2), kg: +v.kg.toFixed(2), norm_mhr: +v.earned.toFixed(2), actual_mhr: +v.actual.toFixed(2), pf: v.actual > 0 ? +(v.earned / v.actual).toFixed(3) : "" })) },
  ], `PTSC_MC_Phieu_tho_han_${sel}_${filters.month}.xlsx`);

  const Line = ({ k, v, sub }: { k: string; v: React.ReactNode; sub?: React.ReactNode }) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-slate-200 py-1.5 text-sm">
      <span className="text-slate-600">{k}</span><span className="text-right font-medium tabular-nums text-slate-900">{v}{sub && <span className="ml-1 text-xs font-normal text-slate-500">{sub}</span>}</span>
    </div>
  );
  const Mini = ({ title, rows }: { title: string; rows: [string, { kg: number; earned: number; actual: number; n: number; m: number }][] }) => (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-slate-500"><th className="py-1 text-left font-medium"></th><th className="text-right font-medium">Mối</th><th className="text-right font-medium">m</th><th className="text-right font-medium">kg</th><th className="text-right font-medium">MHR ĐM</th><th className="text-right font-medium">MHR TT</th><th className="text-right font-medium">PF</th></tr></thead>
        <tbody>{rows.map(([k, v]) => (
          <tr key={k} className="border-t border-slate-100"><td className="py-1">{k}</td><td className="text-right tabular-nums">{fmt(v.n, 0)}</td><td className="text-right tabular-nums">{fmt(v.m, 1)}</td><td className="text-right tabular-nums">{fmt(v.kg, 1)}</td><td className="text-right tabular-nums">{fmt(v.earned, 1)}</td><td className="text-right tabular-nums">{fmt(v.actual, 1)}</td><td className="text-right font-semibold tabular-nums">{fmt(v.actual > 0 ? v.earned / v.actual : NaN, 2)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="card no-print flex flex-wrap items-center gap-2 p-3">
        <span className="text-sm text-slate-600">Chọn thợ:</span>
        <select className="sel min-w-[280px]" value={sel} onChange={(e) => setSel(e.target.value)}>
          {welders.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.name} · {x.crew}{isFinite(x.sc) ? ` · ${fmt(x.sc, 0)} điểm` : ""}</option>)}
        </select>
        <span className="text-xs text-slate-500">Kỳ: {monthLabel(filters.month)}{filters.project !== ALL ? " · " + filters.project : ""}</span>
        <div className="ml-auto flex gap-2">
          <button className="btn" onClick={() => window.print()}>🖨 In phiếu</button>
          <button className="btn-primary" onClick={onXlsx}>⬇ Excel</button>
        </div>
      </div>

      <section id="print-card" className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-slate-500">PTSC M&C · Phiếu đánh giá năng suất thợ hàn</div>
            <h2 className="mt-1 text-xl font-semibold text-slate-900">{w?.name} <span className="font-mono text-base text-slate-500">({sel})</span></h2>
            <div className="mt-1 text-sm text-slate-600">{crewName} · Kỳ {monthLabel(filters.month)} · Dự án: {projects || "–"}</div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-center">
              <div className="text-xs text-slate-500">Điểm tổng hợp</div>
              <div className="text-4xl font-bold tabular-nums text-slate-900">{fmt(sc, 0)}</div>
              {band ? <StatusChip tone={band.tone} label={band.label} /> : <span className="text-xs text-slate-500">Chưa có mối hoàn thành</span>}
            </div>
            <div className="text-center">
              <div className="text-xs text-slate-500">kg/công</div>
              <div className="text-4xl font-bold tabular-nums text-slate-900">{fmt(kc, 2)}</div>
              {g && <span className="inline-flex rounded px-2 py-0.5 text-xs font-bold" style={{ color: g.color, background: g.bg }}>Loại {g.g}</span>}
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">1. Năng suất theo IoT & chấm công</div>
            <Line k="Vật tư hàn tiêu hao" v={fmt(b.kg, 1)} sub="kg" />
            <Line k="Số công" v={fmt(congOf(b, idx), 1)} sub={idx.hasAttendance ? "chấm công" : "ngày có IoT"} />
            <Line k="Thời gian hàn" v={fmt(b.arc, 1)} sub="h" />
            <Line k="Thời gian chờ" v={fmt(b.idle, 1)} sub="h" />
            <Line k="Arc-On %" v={pct(arcPctWork(b), 0)} />
            <Line k="kg / h hàn" v={fmt(kgPerArc(b), 2)} />
            <Line k="% In-Spec WPS (tham khảo)" v={pct(inSpec(b), 1)} />
            <Line k="Số lần quét QR" v={fmt(wl.length, 0)} />
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">2. Theo mối hàn & định mức</div>
            {s ? (<>
              <Line k="Mối hoàn thành (báo DONE)" v={fmt(s.jointsDone, 0)} sub="mối" />
              <Line k="Chiều dài hoàn thành (phần của thợ)" v={fmt(s.lengthDoneM, 1)} sub="m" />
              <Line k="MHR định mức" v={fmt(s.earned, 1)} sub="MHR" />
              <Line k="MHR thực tế" v={fmt(s.actualH, 1)} sub="MHR" />
              <Line k="PF (định mức ÷ thực tế)" v={<span className={pf(s) >= 1 ? "text-emerald-700" : pf(s) < 0.8 ? "text-red-600" : ""}>{fmt(pf(s), 2)}</span>} />
              <Line k="Dây định mức" v={fmt(s.normKg, 1)} sub="kg" />
              <Line k="Dây thực tế" v={fmt(s.kgDone, 1)} sub="kg" />
              <Line k="Dây thực tế ÷ định mức" v={pct(wireRatio(s) * 100, 0)} />
              <Line k="Giờ reweld" v={fmt(s.rwH, 2)} sub="h" />
              <Line k="Dây reweld" v={fmt(s.rwKg, 2)} sub="kg" />
              <Line k="% giờ reweld" v={pct(reweldPct(s), 1)} />
              <Line k="Lượt NDT" v={fmt(s.ndtCount, 0)} />
              <Line k="Lượt REJ" v={fmt(s.ndtRej, 0)} />
              <Line k="Tỷ lệ sửa chữa (chiều dài)" v={pct(rejRate(s), 2)} />
              <Line k="Công thanh toán (xác nhận)" v={fmt(s.confirmedMhr, 1)} sub="MHR" />
              <Line k="Quy đổi công định mức (÷ 8)" v={fmt(s.confirmedMhr / 8, 1)} sub="công" />
            </>) : <Empty text={has ? "Thợ chưa có phiên gắn Joint ID trong kỳ (VD: tổ ống chưa có weld map)." : "Chưa có dữ liệu mối hàn / định mức."} />}
          </div>
        </div>

        {s && (
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            <Mini title="3. Theo phân loại mối" rows={cats} />
            <Mini title="4. Theo loại hàn" rows={types} />
          </div>
        )}

        {parts && (
          <div className="mt-5 rounded-lg bg-slate-50 p-3 text-sm">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">5. Cấu thành điểm 0–100</div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <div>PF (50%): <b>{fmt(parts.sPF, 0)}</b></div>
              <div>Tiêu hao dây (20%): <b>{fmt(parts.sWire, 0)}</b></div>
              <div>Chất lượng NDT (30%): <b>{fmt(parts.sQ, 0)}</b></div>
              <div>Xếp hạng: <b>{rankAll ? `${rankAll}/${ranked.length}` : "–"}</b> toàn yard · <b>{rankCrew ? `${rankCrew}/${crewRanked.length}` : "–"}</b> trong tổ</div>
            </div>
            <div className="mt-2 text-xs text-slate-500">Điểm = 0.5 × min(100, PF×100) + 0.2 × (100 nếu dây ≤ định mức, trừ 2 điểm mỗi 1 % vượt) + 0.3 × (100 − tỷ lệ sửa chữa % × 10). Đánh giá: Tốt ≥ 85 · Khá ≥ 70 · TB ≥ 55 · Yếu &lt; 55.</div>
          </div>
        )}

        <div className="mt-8 grid grid-cols-3 gap-4 text-center text-sm text-slate-600">
          <div>Thợ hàn<div className="mt-12 border-t border-slate-300 pt-1 text-xs">{w?.name}</div></div>
          <div>Tổ trưởng<div className="mt-12 border-t border-slate-300 pt-1 text-xs">{ds.crews.find((c) => c.crew_id === w?.crew)?.leader || " "}</div></div>
          <div>Giám sát kỹ thuật<div className="mt-12 border-t border-slate-300 pt-1 text-xs">&nbsp;</div></div>
        </div>
      </section>
    </div>
  );
}
