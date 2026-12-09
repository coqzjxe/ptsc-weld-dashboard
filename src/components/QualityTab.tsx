"use client";
import { useMemo, useState } from "react";
import { ALL } from "@/lib/aggregate";
import { dateVN, fmt, monthLabel, pct, shortCrew } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { byAll, byCrew, byWelder, hasJointLayer, jointFacts, JointFact, jointStats, JStat, rejRate, reweldPct, scoreParts, STATUS_TONE } from "@/lib/joints";
import { Dataset, Filters, QcNdt, WELD_TYPE_LABEL } from "@/lib/types";
import DataTable, { Col } from "./DataTable";
import { NoJointData } from "./JointsTab";
import { Card, Kpi, StatusChip } from "./ui";

type Row = { id: string; name: string; crew: string; s: JStat };

export default function QualityTab({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const [kind, setKind] = useState<"welder" | "crew">("welder");
  const [busy, setBusy] = useState(false);
  const has = hasJointLayer(ds);
  const all = useMemo(() => (has ? jointStats(ds, filters, byAll).get(ALL) : undefined), [ds, filters, has]);
  const facts = useMemo(() => (has ? jointFacts(ds) : new Map<string, JointFact>()), [ds, has]);
  const rows = useMemo<Row[]>(() => {
    if (!has) return [];
    const m = jointStats(ds, filters, kind === "welder" ? byWelder : byCrew);
    return Array.from(m.entries()).filter(([, s]) => s.ndtCount > 0 || s.rwH > 0 || s.newH > 0).map(([k, s]) => {
      if (kind === "crew") { const c = ds.crews.find((x) => x.crew_id === k); return { id: k, name: shortCrew(c?.crew_name ?? k), crew: k, s }; }
      const w = ds.welders.find((x) => x.welder_id === k); return { id: k, name: w?.welder_name ?? k, crew: w?.crew_id ?? "", s };
    });
  }, [ds, filters, kind, has]);

  const rejList = useMemo(() => {
    if (!has) return [];
    const q = filters.welder.trim().toLowerCase();
    return ds.ndt.filter((r) => r.result === "REJ" && (filters.month === ALL || r.date.startsWith(filters.month))).map((r) => ({ r, f: facts.get(r.joint_id) }))
      .filter(({ r, f }) => (filters.project === ALL || f?.j.project_id === filters.project)
        && (filters.crew === ALL || ds.welders.find((w) => w.welder_id === r.welder_id)?.crew_id === filters.crew)
        && (!q || r.welder_id.toLowerCase().includes(q) || (ds.welders.find((w) => w.welder_id === r.welder_id)?.welder_name ?? "").toLowerCase().includes(q)));
  }, [ds, filters, facts, has]);

  if (!has || !all) return <NoJointData />;
  const rr = rejRate(all), rp = reweldPct(all);

  const cols: Col<Row>[] = [
    { id: "id", label: kind === "welder" ? "ID Thợ" : "Tổ", get: (r) => r.id, render: (r) => <span className="font-mono font-medium">{r.id}</span> },
    { id: "name", label: kind === "welder" ? "Họ tên" : "Tên tổ", get: (r) => r.name },
    ...(kind === "welder" ? [{ id: "crew", label: "Tổ", get: (r: Row) => r.crew }] : []),
    { id: "n", label: "Lượt NDT", num: true, get: (r) => r.s.ndtCount },
    { id: "rej", label: "Lượt REJ", num: true, get: (r) => r.s.ndtRej, render: (r) => (r.s.ndtRej ? <b className="text-red-600">{r.s.ndtRej}</b> : "0") },
    { id: "tested", label: "Chiều dài KT (m)", num: true, get: (r) => r.s.ndtTested / 1000, render: (r) => fmt(r.s.ndtTested / 1000, 1) },
    { id: "defect", label: "Chiều dài lỗi (mm)", num: true, get: (r) => r.s.ndtDefect, render: (r) => fmt(r.s.ndtDefect, 0) },
    { id: "rate", label: "Tỷ lệ sửa chữa %", num: true, get: (r) => rejRate(r.s), title: "Chiều dài khuyết tật ÷ chiều dài kiểm tra",
      render: (r) => { const v = rejRate(r.s); return <span className={v > 2 ? "font-semibold text-red-600" : v > 1 ? "font-semibold text-amber-700" : ""}>{pct(v, 2)}</span>; } },
    { id: "rwN", label: "Phiên reweld", num: true, get: (r) => r.s.rwSessions },
    { id: "rwH", label: "Giờ reweld (h)", num: true, get: (r) => r.s.rwH, render: (r) => fmt(r.s.rwH, 2) },
    { id: "rwKg", label: "Dây reweld (kg)", num: true, get: (r) => r.s.rwKg, render: (r) => fmt(r.s.rwKg, 2) },
    { id: "rwPct", label: "% giờ reweld", num: true, get: (r) => reweldPct(r.s), render: (r) => pct(reweldPct(r.s), 1) },
    { id: "sQ", label: "Điểm chất lượng", num: true, sticky: true, get: (r) => scoreParts(r.s).sQ, title: "sQ = 100 − tỷ lệ sửa chữa % × 10 (dùng 30% trong điểm 0–100)",
      render: (r) => <b>{fmt(scoreParts(r.s).sQ, 0)}</b> },
  ];

  const onXlsx = async () => {
    setBusy(true);
    try {
      await exportXlsx([
        { name: kind === "welder" ? "Chat_luong_tho" : "Chat_luong_to", rows: rows.map((r) => ({ id: r.id, name: r.name, crew_id: r.crew, ndt_count: r.s.ndtCount, rej_count: r.s.ndtRej, tested_mm: r.s.ndtTested, defect_mm: r.s.ndtDefect, repair_rate_pct: +(rejRate(r.s) || 0).toFixed(2), reweld_sessions: r.s.rwSessions, reweld_h: +r.s.rwH.toFixed(2), reweld_kg: +r.s.rwKg.toFixed(2), reweld_pct: +(reweldPct(r.s) || 0).toFixed(2), quality_score: +(scoreParts(r.s).sQ || 0).toFixed(1) })) },
        { name: "NDT_REJ", rows: rejList.map(({ r, f }) => ({ joint_id: r.joint_id, date: r.date, method: r.method, tested_mm: r.tested_mm, defect_mm: r.defect_mm, welder_id: r.welder_id, project_id: f?.j.project_id ?? "", category: f?.j.category ?? "", weld_type: f?.j.weld_type ?? "", status: f?.status ?? "", reweld_h: +(f?.rwH ?? 0).toFixed(2) })) },
      ], `PTSC_MC_Chat_luong_Reweld_${filters.month}.xlsx`);
    } finally { setBusy(false); }
  };

  const rejCols: Col<{ r: QcNdt; f: JointFact | undefined }>[] = [
    { id: "date", label: "Ngày NDT", get: (x) => x.r.date, render: (x) => dateVN(x.r.date) },
    { id: "joint", label: "Joint ID", get: (x) => x.r.joint_id, render: (x) => <span className="font-mono font-medium">{x.r.joint_id}</span> },
    { id: "proj", label: "Dự án", get: (x) => x.f?.j.project_id ?? "" },
    { id: "cat", label: "Phân loại", get: (x) => x.f?.j.category ?? "" },
    { id: "wt", label: "Loại mối", get: (x) => x.f ? x.f.j.weld_type || "–" : "–", render: (x) => x.f ? <span title={WELD_TYPE_LABEL[x.f.j.weld_type]}>{x.f.j.weld_type || "–"}</span> : "–" },
    { id: "t", label: "t (mm)", num: true, get: (x) => x.f?.j.thickness_mm ?? NaN, render: (x) => fmt(x.f?.j.thickness_mm, 0) },
    { id: "m", label: "Phương pháp", get: (x) => x.r.method },
    { id: "def", label: "Chiều dài lỗi (mm)", num: true, get: (x) => x.r.defect_mm, render: (x) => fmt(x.r.defect_mm, 0) },
    { id: "tst", label: "Chiều dài KT (mm)", num: true, get: (x) => x.r.tested_mm, render: (x) => fmt(x.r.tested_mm, 0) },
    { id: "w", label: "ID thợ", get: (x) => x.r.welder_id },
    { id: "wn", label: "Tên thợ", get: (x) => ds.welders.find((w) => w.welder_id === x.r.welder_id)?.welder_name ?? "" },
    { id: "rw", label: "Giờ reweld", num: true, get: (x) => x.f?.rwH ?? 0, render: (x) => fmt(x.f?.rwH ?? 0, 2) },
    { id: "st", label: "Trạng thái hiện tại", get: (x) => x.f?.status ?? "", render: (x) => (x.f ? <StatusChip tone={STATUS_TONE[x.f.status]} label={x.f.status} /> : "–") },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Lượt NDT" value={fmt(all.ndtCount, 0)} sub={`${fmt(all.ndtTested / 1000, 0)} m kiểm tra · ${monthLabel(filters.month)}`} />
        <Kpi label="Lượt REJ" value={fmt(all.ndtRej, 0)} tone={all.ndtRej ? "warning" : "good"} sub={`${pct(all.ndtCount ? (all.ndtRej / all.ndtCount) * 100 : NaN, 1)} theo lượt`} />
        <Kpi label="Tỷ lệ sửa chữa (chiều dài)" value={pct(rr, 2)} tone={rr <= 1 ? "good" : rr <= 2 ? "warning" : "critical"} sub={`${fmt(all.ndtDefect, 0)} mm lỗi`} hint="Chiều dài khuyết tật ÷ chiều dài kiểm tra (repair rate theo chiều dài)" />
        <Kpi label="Giờ reweld" value={fmt(all.rwH, 1)} unit="h" sub={`${fmt(all.rwSessions, 0)} phiên · 0 công`} tone={all.rwH > 0 ? "warning" : "good"} />
        <Kpi label="Dây reweld" value={fmt(all.rwKg, 1)} unit="kg" sub="Tính vào chi phí, không tính khối lượng" />
        <Kpi label="% giờ reweld" value={pct(rp, 2)} tone={rp <= 1 ? "good" : rp <= 3 ? "warning" : "critical"} sub="Giờ reweld ÷ tổng giờ có Joint ID" />
      </div>

      <Card title={`Chất lượng hàn & reweld theo ${kind === "welder" ? "thợ" : "tổ"}`} sub={`${monthLabel(filters.month)} · NDT theo ngày kiểm tra · reweld theo ngày phiên`}
        right={<>
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs">
            {(["welder", "crew"] as const).map((k) => <button key={k} onClick={() => setKind(k)} className={`px-2.5 py-1.5 ${kind === k ? "bg-brand-600 text-white" : "bg-white text-slate-600"}`}>{k === "welder" ? "Theo thợ" : "Theo tổ"}</button>)}
          </div>
          <button className="btn-primary" onClick={onXlsx} disabled={busy}>{busy ? "Đang xuất…" : "⬇ Excel"}</button>
        </>}>
        <DataTable key={kind} rows={rows} cols={cols} rowKey={(r) => r.id} initialSort={{ k: "rate", desc: true }}
          note="Tỷ lệ sửa chữa tô cam > 1 %, đỏ > 2 % · Điểm chất lượng = 100 − tỷ lệ sửa chữa × 10 · Reweld: giờ/dây ghi nhận nhưng không tính công." />
      </Card>

      <Card title="Danh sách mối không đạt (NDT REJ)" sub={`${rejList.length} lượt · ${monthLabel(filters.month)}`}>
        <DataTable rows={rejList} cols={rejCols} rowKey={(x, i) => x.r.joint_id + i} initialSort={{ k: "date", desc: true }} maxH="50vh" />
      </Card>
    </div>
  );
}
