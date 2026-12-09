"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ALL } from "@/lib/aggregate";
import { ACTUAL_COLOR, dateVN, fmt, monthLabel, pct, PLAN_COLOR, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { byAll, byCrew, filterJoints, hasJointLayer, JointFact, jointStats, JStatus, pf, STATUS_ORDER, wireRatio } from "@/lib/joints";
import { CATEGORIES, Dataset, Filters, WELD_TYPE_LABEL } from "@/lib/types";
import DataTable, { Col } from "./DataTable";
import { Card, Empty, Kpi, Legend, StatusChip, TooltipBox } from "./ui";

export const OVER_LIMIT = 1.1; // MHR thực tế > 110% định mức → "vượt"
const actualPct = (f: JointFact) => (f.doneDate && f.normMhr > 0 ? (f.newH / f.normMhr) * 100 : NaN);
const ndtRes = (f: JointFact) => (f.ndt.length ? f.ndt.map((r) => r.result).join("→") : "–");
const wirePct = (f: JointFact) => (f.doneDate && f.normKg > 0 ? (f.newKg / f.normKg) * 100 : NaN);

export function NoJointData() {
  return (
    <Card title="Chưa có dữ liệu mối hàn">
      <Empty text="Dữ liệu hiện tại chưa có Joint ID / weld map / định mức. Tải lên 'Weld map (joint_master)', 'Định mức (norm_master)' và cột joint_id trong file IoT ở nút Tải lên để kích hoạt tab này. Các tab cũ vẫn hoạt động bình thường." />
    </Card>
  );
}

export default function JointsTab({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const [status, setStatus] = useState<string>(ALL);
  const [cat, setCat] = useState<string>(ALL);
  const [overOnly, setOverOnly] = useState(false);
  const [q, setQ] = useState("");
  const [unit, setUnit] = useState<"mhr" | "kg">("mhr");
  const [busy, setBusy] = useState(false);
  const [crewUnit, setCrewUnit] = useState<"mhr" | "kg">("mhr");
  const has = hasJointLayer(ds);

  const joints = useMemo(() => (has ? filterJoints(ds, filters) : []), [ds, filters, has]);
  const all = useMemo(() => (has ? jointStats(ds, filters, byAll).get(ALL) : undefined), [ds, filters, has]);

  const scope = useMemo(() => {
    // tiến độ theo chiều dài (toàn bộ weld map của dự án / tổ đang lọc, không lọc tháng)
    const base = has ? filterJoints(ds, { ...filters, month: ALL }) : [];
    const allJ = ds.joints.filter((j) => filters.project === ALL || j.project_id === filters.project);
    const tot = filters.crew === ALL && !filters.welder ? allJ.reduce((s, j) => s + j.length_mm, 0) / 1000 : base.reduce((s, f) => s + f.lengthM, 0);
    const done = base.filter((f) => f.doneDate).reduce((s, f) => s + f.lengthM, 0);
    const conf = base.filter((f) => f.confirmed).reduce((s, f) => s + f.lengthM, 0);
    return { tot, done, conf, n: filters.crew === ALL && !filters.welder ? allJ.length : base.length, nDone: base.filter((f) => f.doneDate).length };
  }, [ds, filters, has]);

  const doneInMonth = useMemo(() => joints.filter((f) => f.doneDate && (filters.month === ALL || f.doneDate.startsWith(filters.month))), [joints, filters.month]);
  const overN = doneInMonth.filter((f) => actualPct(f) > OVER_LIMIT * 100).length;

  const chart = useMemo(() => CATEGORIES.map((c) => {
    const xs = doneInMonth.filter((f) => f.j.category === c);
    const norm = unit === "mhr" ? xs.reduce((s, f) => s + (f.normMhr || 0), 0) : xs.reduce((s, f) => s + (f.normKg || 0), 0);
    const act = unit === "mhr" ? xs.reduce((s, f) => s + f.newH, 0) : xs.reduce((s, f) => s + f.newKg, 0);
    return { key: c, norm, act, n: xs.length, ratio: norm > 0 ? (act / norm) * 100 : NaN, m: xs.reduce((s, f) => s + f.lengthM, 0) };
  }), [doneInMonth, unit]);

  const crewChart = useMemo(() => {
    if (!has) return [];
    const m = jointStats(ds, filters, byCrew);
    return ds.crews.filter((c) => m.has(c.crew_id)).map((c) => {
      const s = m.get(c.crew_id)!;
      const norm = crewUnit === "mhr" ? s.earned : s.normKg, act = crewUnit === "mhr" ? s.actualH : s.kgDone;
      return { key: shortCrew(c.crew_name), full: c.crew_name, norm, act, ratio: crewUnit === "mhr" ? (s.actualH > 0 ? (s.earned / s.actualH) : NaN) : (norm > 0 ? (act / norm) * 100 : NaN) };
    }).filter((x) => x.norm > 0 || x.act > 0);
  }, [ds, filters, has, crewUnit]);

  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return joints.filter((f) => (status === ALL || (status === "DONE" ? f.confirmed : !f.confirmed)) && (cat === ALL || f.j.category === cat) && (!overOnly || actualPct(f) > OVER_LIMIT * 100)
      && (!qq || [f.j.joint_id, f.j.drawing_no, f.j.piece_mark, f.j.norm_code, f.mainWelder, f.mainName].some((x) => x.toLowerCase().includes(qq))));
  }, [joints, status, cat, overOnly, q]);

  if (!has) return <NoJointData />;
  const p = all ? pf(all) : NaN, w = all ? wireRatio(all) : NaN;
  const showCost = ds.norms.some((n) => n.unit_cost_vnd > 0);

  const cols: Col<JointFact>[] = [
    { id: "id", label: "Joint ID", get: (f) => f.j.joint_id, render: (f) => <span className="font-mono font-medium">{f.j.joint_id}</span> },
    { id: "proj", label: "Dự án", get: (f) => f.j.project_id },
    { id: "dwg", label: "Bản vẽ", get: (f) => f.j.drawing_no },
    { id: "pm", label: "Piece mark", get: (f) => f.j.piece_mark },
    { id: "cat", label: "Phân loại", get: (f) => f.j.category },
    { id: "wt", label: "Loại mối", get: (f) => f.j.weld_type, render: (f) => <span title={WELD_TYPE_LABEL[f.j.weld_type]}>{f.j.weld_type || "–"}</span> },
    { id: "t", label: "t (mm)", num: true, get: (f) => f.j.thickness_mm },
    { id: "len", label: "Chiều dài (mm)", num: true, get: (f) => f.j.length_mm, render: (f) => fmt(f.j.length_mm, 0) },
    { id: "wps", label: "WPS", get: (f) => f.j.wps_id },
    { id: "norm", label: "Mã định mức", get: (f) => f.j.norm_code, render: (f) => <span title={f.norm?.description}>{f.j.norm_code}{!f.norm && <span className="text-red-600"> (thiếu)</span>}</span> },
    { id: "nMhr", label: "MHR định mức", num: true, get: (f) => f.normMhr, render: (f) => fmt(f.normMhr, 2) },
    { id: "aMhr", label: "MHR thực tế", num: true, get: (f) => f.newH, render: (f) => fmt(f.newH, 2), title: "Σ (thời gian hàn + chờ) các phiên NEW gắn mối" },
    { id: "aPct", label: "Thực tế / ĐM", num: true, get: actualPct, title: "Chỉ tính khi mối đã hoàn thành",
      render: (f) => { const v = actualPct(f); return <span className={v > OVER_LIMIT * 100 ? "font-semibold text-red-600" : v <= 100 ? "text-emerald-700" : ""}>{pct(v, 0)}</span>; } },
    { id: "nKg", label: "Dây ĐM (kg)", num: true, get: (f) => f.normKg, render: (f) => fmt(f.normKg, 2) },
    { id: "aKg", label: "Dây thực tế (kg)", num: true, get: (f) => f.newKg, render: (f) => fmt(f.newKg, 2) },
    { id: "wPct", label: "Dây %", num: true, get: wirePct, render: (f) => { const v = wirePct(f); return <span className={v > 110 ? "font-semibold text-amber-700" : ""}>{pct(v, 0)}</span>; } },
    { id: "rw", label: "Reweld (h)", num: true, get: (f) => f.rwH, render: (f) => (f.rwH > 0 ? <span className="font-semibold text-red-600">{fmt(f.rwH, 2)}</span> : "–") },
    { id: "wid", label: "ID thợ hàn", get: (f) => f.mainWelder, render: (f) => f.mainWelder ? <span className="font-mono">{f.mainWelder}</span> : "–", title: "Thợ chính = thợ hàn nhiều kg nhất trên mối" },
    { id: "crew", label: "Tổ", get: (f) => f.mainCrew, render: (f) => f.mainCrew || "–" },
    { id: "welder", label: "Tên thợ", get: (f) => f.mainName, render: (f) => f.mainName || "–" },
    { id: "nw", label: "Số thợ", num: true, get: (f) => f.welders.size, render: (f) => (f.welders.size ? String(f.welders.size) : "–") },
    { id: "done", label: "Ngày xong", get: (f) => f.doneDate, render: (f) => dateVN(f.doneDate) || "–" },
    { id: "ndtReq", label: "NDT yêu cầu", num: true, get: (f) => f.j.ndt_pct, render: (f) => `${f.j.ndt_pct}%` },
    { id: "ndt", label: "Kết quả NDT", get: (f) => ndtRes(f), title: "Rê chuột để xem ngày / phương pháp",
      render: (f) => { const v = ndtRes(f); return <span title={f.ndt.map((r) => `${dateVN(r.date)} ${r.method} ${r.result}`).join("\n")} className={v.endsWith("REJ") ? "font-semibold text-red-600" : v === "ACC" ? "text-emerald-700" : v.includes("REJ") ? "text-amber-700" : "text-slate-400"}>{v}</span>; } },
    { id: "st", label: "Trạng thái", get: (f) => (f.confirmed ? 1 : 0), title: `Hoàn thành = đã hàn xong và Đạt NDT / không yêu cầu NDT. Chi tiết: ${STATUS_ORDER.join(" · ")}`,
      render: (f) => <span title={f.status}><StatusChip tone={f.confirmed ? "good" : "warning"} label={f.confirmed ? "Hoàn thành" : "Chưa hoàn thành"} /></span> },
  ];

  const onXlsx = async () => {
    setBusy(true);
    try {
      await exportXlsx([{
        name: "Moi_han", rows: rows.map((f) => ({
          joint_id: f.j.joint_id, project_id: f.j.project_id, drawing_no: f.j.drawing_no, module: f.j.module, piece_mark: f.j.piece_mark, category: f.j.category,
          weld_type: f.j.weld_type, thickness_mm: f.j.thickness_mm, length_m: +f.lengthM.toFixed(3), wps_id: f.j.wps_id, norm_code: f.j.norm_code,
          norm_mhr: +(f.normMhr || 0).toFixed(2), actual_mhr: +f.newH.toFixed(2), actual_vs_norm_pct: isFinite(actualPct(f)) ? +actualPct(f).toFixed(1) : "",
          norm_wire_kg: +(f.normKg || 0).toFixed(2), actual_wire_kg: +f.newKg.toFixed(2), reweld_h: +f.rwH.toFixed(2), reweld_kg: +f.rwKg.toFixed(2),
          main_welder: f.mainWelder, crew_id: f.mainCrew, welder_name: f.mainName, welder_count: f.welders.size, welders: Array.from(f.welders.keys()).join(", "), first_date: f.firstDate, done_date: f.doneDate,
          ndt_pct: f.j.ndt_pct, ndt_result: ndtRes(f), ndt_history: f.ndt.map((r) => `${r.date} ${r.method} ${r.result}`).join("; "), status: f.confirmed ? "Hoàn thành" : "Chưa hoàn thành", status_detail: f.status, confirmed: f.confirmed ? "Y" : "", confirm_date: f.confirmDate,
        })),
      }], `PTSC_MC_Moi_han_Dinh_muc_${filters.month}${filters.project !== ALL ? "_" + filters.project : ""}.xlsx`);
    } finally { setBusy(false); }
  };

  const unitLbl = unit === "mhr" ? "MHR" : "kg dây";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Tiến độ hàn (chiều dài)" value={pct(scope.tot > 0 ? (scope.done / scope.tot) * 100 : NaN, 0)}
          sub={`${fmt(scope.done, 0)} / ${fmt(scope.tot, 0)} m · ${fmt(scope.nDone, 0)}/${fmt(scope.n, 0)} mối`} hint="Mối đã hoàn thành ÷ toàn bộ weld map (theo dự án/tổ đang lọc, không lọc tháng)" />
        <Kpi label="Khối lượng xác nhận" value={pct(scope.tot > 0 ? (scope.conf / scope.tot) * 100 : NaN, 0)} sub={`${fmt(scope.conf, 0)} m · Đạt NDT hoặc không yêu cầu NDT`} tone="good" />
        <Kpi label="PF (định mức ÷ thực tế)" value={fmt(p, 2)} tone={p >= 1 ? "good" : p >= 0.8 ? "warning" : "critical"}
          sub={`${fmt(all?.earned, 0)} / ${fmt(all?.actualH, 0)} MHR · ${monthLabel(filters.month)}`} hint="PF = MHR định mức của phần mối đã hoàn thành ÷ MHR thực tế (hàn + chờ) của các phiên đó. PF ≥ 1 = nhanh hơn định mức." />
        <Kpi label="Tiêu hao dây vs định mức" value={pct(w * 100, 0)} tone={w <= 1.05 ? "good" : w <= 1.15 ? "warning" : "critical"} sub={`${fmt(all?.kgDone, 0)} / ${fmt(all?.normKg, 0)} kg`} />
        <Kpi label="Công thanh toán (xác nhận)" value={fmt(all?.confirmedMhr, 0)} unit="MHR"
          sub={`≈ ${fmt((all?.confirmedMhr ?? 0) / 8, 0)} công định mức${showCost ? ` · ${fmt((all?.confirmedCost ?? 0) / 1e6, 1)} tr.đ` : ""}`} hint="Σ MHR định mức của mối đã xác nhận (Đạt NDT / không yêu cầu NDT) theo ngày xác nhận. Reweld = 0 công. Quy đổi công theo định mức Rev9 (1 công = 8 MHR)." />
        <Kpi label="Mối vượt định mức" value={fmt(overN, 0)} unit={`/ ${fmt(doneInMonth.length, 0)} mối`} tone={overN / Math.max(1, doneInMonth.length) > 0.2 ? "critical" : overN ? "warning" : "good"}
          sub={`MHR thực tế > ${Math.round(OVER_LIMIT * 100)}% định mức`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title={`Định mức vs thực tế theo phân loại mối (${unitLbl}) – mối hoàn thành ${monthLabel(filters.month)}`}
          right={<>
            <Legend items={[{ color: PLAN_COLOR, label: "Định mức" }, { color: ACTUAL_COLOR, label: "Thực tế" }]} />
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs">
              {(["mhr", "kg"] as const).map((u) => <button key={u} onClick={() => setUnit(u)} className={`px-2.5 py-1 ${unit === u ? "bg-brand-600 text-white" : "bg-white text-slate-600"}`}>{u === "mhr" ? "MHR" : "kg dây"}</button>)}
            </div>
          </>}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={chart} margin={{ left: 8, right: 8, top: 24 }} barGap={2}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="key" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} width={56} label={{ value: unit === "mhr" ? "MHR" : "kg", position: "top", offset: 10, fill: "#666", fontSize: 11 }} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(x: any) => x.active && x.payload?.length ? (
                  <TooltipBox title={`${x.payload[0].payload.key} · ${x.payload[0].payload.n} mối · ${fmt(x.payload[0].payload.m, 0)} m`} rows={[
                    { label: "Định mức", value: fmt(x.payload[0].payload.norm, 1), color: PLAN_COLOR },
                    { label: "Thực tế", value: fmt(x.payload[0].payload.act, 1), color: ACTUAL_COLOR },
                    { label: "Thực tế / định mức", value: pct(x.payload[0].payload.ratio, 0) },
                  ]} />) : null} />
                <Bar dataKey="norm" fill={PLAN_COLOR} radius={[4, 4, 0, 0]} maxBarSize={44} label={{ position: "top", fill: "#64748b", fontSize: 11, formatter: (v: any) => fmt(v, 0) }} />
                <Bar dataKey="act" fill={ACTUAL_COLOR} radius={[4, 4, 0, 0]} maxBarSize={44} label={{ position: "top", fill: "#334155", fontSize: 11, formatter: (v: any) => fmt(v, 0) }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Năng suất theo tổ – định mức vs thực tế" sub={crewUnit === "mhr" ? "MHR định mức (earned, theo kg phiên) vs giờ hàn + chờ thực tế · nhãn trên cột = PF" : "Dây định mức vs dây thực tế (mối hoàn thành, không tính reweld) · nhãn = % thực tế/ĐM"}
          right={<>
            <Legend items={[{ color: PLAN_COLOR, label: "Định mức" }, { color: ACTUAL_COLOR, label: "Thực tế" }]} />
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs">
              {(["mhr", "kg"] as const).map((u) => <button key={u} onClick={() => setCrewUnit(u)} className={`px-2.5 py-1 ${crewUnit === u ? "bg-brand-600 text-white" : "bg-white text-slate-600"}`}>{u === "mhr" ? "MHR" : "kg dây"}</button>)}
            </div>
          </>}>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={crewChart} margin={{ left: 8, right: 8, top: 24 }} barGap={2}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="key" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmt(v, 0)} width={56} label={{ value: crewUnit === "mhr" ? "MHR" : "kg", position: "top", offset: 10, fill: "#666", fontSize: 11 }} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={(x: any) => x.active && x.payload?.length ? (
                  <TooltipBox title={x.payload[0].payload.full} rows={[
                    { label: crewUnit === "mhr" ? "MHR định mức" : "Dây định mức (kg)", value: fmt(x.payload[0].payload.norm, 1), color: PLAN_COLOR },
                    { label: crewUnit === "mhr" ? "MHR thực tế" : "Dây thực tế (kg)", value: fmt(x.payload[0].payload.act, 1), color: ACTUAL_COLOR },
                    crewUnit === "mhr" ? { label: "PF", value: fmt(x.payload[0].payload.ratio, 2) } : { label: "Thực tế / định mức", value: pct(x.payload[0].payload.ratio, 0) },
                  ]} />) : null} />
                <Bar dataKey="norm" fill={PLAN_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Bar dataKey="act" fill={ACTUAL_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} label={{ position: "top", fill: "#334155", fontSize: 11, valueAccessor: (e: any) => e.payload?.ratio, formatter: (v: any) => (isFinite(v) ? (crewUnit === "mhr" ? fmt(v, 2) : Math.round(v) + "%") : "") } as any} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Danh sách mối hàn – weld map × định mức × IoT × NDT"
        sub={`${fmt(rows.length, 0)} / ${fmt(joints.length, 0)} mối · ${monthLabel(filters.month)}${filters.project !== ALL ? " · " + filters.project : ""}`}
        right={<>
          <select className="sel" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value={ALL}>Mọi trạng thái</option>
            <option value="DONE">Hoàn thành</option>
            <option value="NOT">Chưa hoàn thành</option>
          </select>
          <select className="sel" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value={ALL}>Mọi phân loại</option>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={overOnly} onChange={(e) => setOverOnly(e.target.checked)} />Chỉ mối vượt ĐM</label>
          <input className="sel w-48" placeholder="Tìm Joint ID, bản vẽ, thợ…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn-primary" onClick={onXlsx} disabled={busy || !rows.length}>{busy ? "Đang xuất…" : "⬇ Excel"}</button>
        </>}>
        <DataTable rows={rows} cols={cols} rowKey={(f) => f.j.joint_id} initialSort={{ k: "done", desc: true }}
          note={<>MHR thực tế = Σ(thời gian hàn + chờ) các phiên NEW quét vào mối · Reweld tính riêng (0 công) · Tô đỏ khi thực tế &gt; {Math.round(OVER_LIMIT * 100)}% định mức · Rê chuột cột Kết quả NDT để xem lịch sử · Trạng thái: Hoàn thành = Đạt NDT hoặc không yêu cầu NDT (không REJ).</>} />
      </Card>
    </div>
  );
}

export const statusLabel = (s: JStatus) => s;
