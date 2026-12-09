"use client";
import { useMemo } from "react";
import { filterLogs } from "@/lib/aggregate";
import { dateVN, fmt, monthLabel, pct } from "@/lib/format";
import { exportXlsx } from "@/lib/io";
import { Dataset, Filters, WeldLog, WPS_AV_RANGE } from "@/lib/types";
import DataTable, { Col } from "./DataTable";
import { Card } from "./ui";

/** Phiên có A/V trung bình ngoài dải tham chiếu theo process */
export function avOut(l: WeldLog): string {
  const r = WPS_AV_RANGE[String(l.process).toUpperCase()];
  if (!r || !l.avg_current_a || l.arc_on_hours <= 0.05) return "";
  const a = l.avg_current_a, v = l.avg_voltage_v ?? 0;
  const out: string[] = [];
  if (a < r.a[0] || a > r.a[1]) out.push(`${a} A (${r.a[0]}–${r.a[1]})`);
  if (v && (v < r.v[0] || v > r.v[1])) out.push(`${v} V (${r.v[0]}–${r.v[1]})`);
  return out.join(" · ");
}

type MRow = { id: string; n: number; tagged: number; out: number; a: number; v: number; nAV: number; welders: Set<string>; names: Set<string>; wps: Set<string>; procs: Set<string> };

/** Bổ sung cho tab Máy hàn: % phiên có Joint ID + phiên A/V ngoài dải WPS */
export default function MachineSessions({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const logs = useMemo(() => filterLogs(ds.logs, filters), [ds, filters]);
  const hasAV = logs.some((l) => (l.avg_current_a ?? 0) > 0);
  const hasJ = logs.some((l) => l.joint_id);
  const rows = useMemo(() => {
    const m = new Map<string, MRow>();
    for (const l of logs) {
      const k = l.machine_id || "N/A";
      const r = m.get(k) ?? { id: k, n: 0, tagged: 0, out: 0, a: 0, v: 0, nAV: 0, welders: new Set<string>(), names: new Set<string>(), wps: new Set<string>(), procs: new Set<string>() };
      r.n++; if (l.joint_id) r.tagged++; if (avOut(l)) r.out++;
      if ((l.avg_current_a ?? 0) > 0) { r.a += l.avg_current_a!; r.v += l.avg_voltage_v ?? 0; r.nAV++; }
      r.welders.add(l.welder_id); r.names.add(l.welder_name); if (l.wps_id) r.wps.add(l.wps_id); if (l.process) r.procs.add(String(l.process).toUpperCase()); m.set(k, r);
    }
    return Array.from(m.values());
  }, [logs]);
  const outList = useMemo(() => logs.filter((l) => avOut(l)), [logs]);
  if (!hasAV && !hasJ) return null;
  const tot = rows.reduce((s, r) => ({ n: s.n + r.n, t: s.t + r.tagged, o: s.o + r.out }), { n: 0, t: 0, o: 0 });

  /** Dải A/V yêu cầu theo WPS (process của máy; nhiều process → hợp các dải) */
  const rangeOf = (r: MRow) => {
    const rs = Array.from(r.procs).map((p) => WPS_AV_RANGE[p]).filter(Boolean);
    if (!rs.length) return null;
    return { a: [Math.min(...rs.map((x) => x.a[0])), Math.max(...rs.map((x) => x.a[1]))], v: [Math.min(...rs.map((x) => x.v[0])), Math.max(...rs.map((x) => x.v[1]))] };
  };
  const cols: Col<MRow>[] = [
    { id: "id", label: "Máy", get: (r) => r.id, render: (r) => <span className="font-mono font-medium">{r.id}</span> },
    { id: "w", label: "ID thợ", get: (r) => Array.from(r.welders).join(", ") },
    { id: "name", label: "Tên thợ hàn", get: (r) => Array.from(r.names).join(", ") },
    { id: "wps", label: "WPS", get: (r) => Array.from(r.wps).sort().join(", "), render: (r) => <span className="text-xs">{Array.from(r.wps).sort().join(", ") || "–"}</span> },
    { id: "reqA", label: "Yêu cầu A (WPS)", num: true, get: (r) => rangeOf(r)?.a[0] ?? NaN, render: (r) => { const g = rangeOf(r); return g ? `${g.a[0]}–${g.a[1]}` : "–"; } },
    { id: "reqV", label: "Yêu cầu V (WPS)", num: true, get: (r) => rangeOf(r)?.v[0] ?? NaN, render: (r) => { const g = rangeOf(r); return g ? `${g.v[0]}–${g.v[1]}` : "–"; } },
    { id: "a", label: "A TB", num: true, get: (r) => (r.nAV ? r.a / r.nAV : NaN), render: (r) => { const v = r.nAV ? r.a / r.nAV : NaN, g = rangeOf(r); return <span className={g && (v < g.a[0] || v > g.a[1]) ? "font-semibold text-red-600" : ""}>{fmt(v, 0)}</span>; } },
    { id: "v", label: "V TB", num: true, get: (r) => (r.nAV ? r.v / r.nAV : NaN), render: (r) => { const v = r.nAV ? r.v / r.nAV : NaN, g = rangeOf(r); return <span className={g && (v < g.v[0] || v > g.v[1]) ? "font-semibold text-red-600" : ""}>{fmt(v, 1)}</span>; } },
    { id: "out", label: "Phiên A/V ngoài dải", num: true, sticky: true, get: (r) => r.out, render: (r) => (r.out ? <b className="text-red-600">{r.out}</b> : "0") },
  ];
  const lr = (l: WeldLog) => WPS_AV_RANGE[String(l.process).toUpperCase()];
  const viol = (l: WeldLog) => {
    const r = lr(l); if (!r) return "";
    const a = l.avg_current_a ?? 0, v = l.avg_voltage_v ?? 0;
    const ba = a < r.a[0] || a > r.a[1], bv = !!v && (v < r.v[0] || v > r.v[1]);
    return ba && bv ? "A+V" : ba ? "A" : bv ? "V" : "";
  };
  const outCols: Col<WeldLog>[] = [
    { id: "d", label: "Ngày", get: (l) => l.date + (l.start_time ?? ""), render: (l) => dateVN(l.date) },
    { id: "s", label: "Bắt đầu", get: (l) => l.start_time ?? "", render: (l) => l.start_time || "–" },
    { id: "e", label: "Kết thúc", get: (l) => l.end_time ?? "", render: (l) => l.end_time || "–" },
    { id: "m", label: "Máy", get: (l) => l.machine_id },
    { id: "w", label: "ID thợ", get: (l) => l.welder_id },
    { id: "wn", label: "Tên thợ", get: (l) => l.welder_name },
    { id: "j", label: "Joint ID", get: (l) => l.joint_id ?? "", render: (l) => l.joint_id || "–" },
    { id: "p", label: "Process", get: (l) => String(l.process) },
    { id: "wps", label: "WPS", get: (l) => l.wps_id },
    { id: "a", label: "A TB", num: true, get: (l) => l.avg_current_a ?? NaN, render: (l) => <span className={viol(l).includes("A") ? "font-semibold text-red-600" : ""}>{fmt(l.avg_current_a, 0)}</span> },
    { id: "v", label: "V TB", num: true, get: (l) => l.avg_voltage_v ?? NaN, render: (l) => <span className={viol(l).includes("V") ? "font-semibold text-red-600" : ""}>{fmt(l.avg_voltage_v, 1)}</span> },
    { id: "ra", label: "Yêu cầu A", num: true, get: (l) => lr(l)?.a[0] ?? NaN, render: (l) => { const r = lr(l); return r ? `${r.a[0]}–${r.a[1]}` : "–"; } },
    { id: "rv", label: "Yêu cầu V", num: true, get: (l) => lr(l)?.v[0] ?? NaN, render: (l) => { const r = lr(l); return r ? `${r.v[0]}–${r.v[1]}` : "–"; } },
    { id: "o", label: "Vi phạm", get: viol, render: (l) => <span className="font-semibold text-red-600">{viol(l)}</span> },
  ];
  const onXlsx = () => exportXlsx([
    { name: "May_phien", rows: rows.map((r) => ({ machine_id: r.id, welders: Array.from(r.welders).join(", "), welder_names: Array.from(r.names).join(", "), wps: Array.from(r.wps).sort().join(", "), req_current_a: rangeOf(r) ? `${rangeOf(r)!.a[0]}-${rangeOf(r)!.a[1]}` : "", req_voltage_v: rangeOf(r) ? `${rangeOf(r)!.v[0]}-${rangeOf(r)!.v[1]}` : "", sessions: r.n, with_joint_id_pct: r.n ? +((r.tagged / r.n) * 100).toFixed(1) : "", avg_current_a: r.nAV ? +(r.a / r.nAV).toFixed(0) : "", avg_voltage_v: r.nAV ? +(r.v / r.nAV).toFixed(1) : "", av_out_sessions: r.out })) },
    { name: "Phien_ngoai_dai", rows: outList.map((l) => ({ date: l.date, start_time: l.start_time, end_time: l.end_time, machine_id: l.machine_id, welder_id: l.welder_id, welder_name: l.welder_name, joint_id: l.joint_id, process: l.process, wps_id: l.wps_id, avg_current_a: l.avg_current_a, avg_voltage_v: l.avg_voltage_v, req_a_min: lr(l)?.a[0] ?? "", req_a_max: lr(l)?.a[1] ?? "", req_v_min: lr(l)?.v[0] ?? "", req_v_max: lr(l)?.v[1] ?? "", violation: viol(l) })) },
  ], `PTSC_MC_May_han_phien_${filters.month}.xlsx`);

  return (
    <div className="grid gap-4">
      <Card title="Phiên IoT theo máy – quét Joint ID & thông số A/V"
        sub={`${monthLabel(filters.month)} · ${fmt(tot.n, 0)} phiên · ${pct(tot.n ? (tot.t / tot.n) * 100 : NaN, 0)} có Joint ID (mục tiêu ≥ 95 %) · ${fmt(tot.o, 0)} phiên A/V ngoài dải`}
        right={<button className="btn-primary" onClick={onXlsx}>⬇ Excel</button>}>
        <DataTable rows={rows} cols={cols} rowKey={(r) => r.id} initialSort={{ k: "out", desc: true }} maxH="50vh"
          note="Dải A/V tham chiếu theo process: FCAW 180–275 A / 24–33 V · SMAW 90–170 A / 20–27 V · GTAW 70–150 A / 9–16 V · SAW 420–680 A / 28–38 V (cập nhật theo WPS thực tế)." />
      </Card>
      <Card title="Phiên có A/V trung bình ngoài dải WPS" sub={`${outList.length} phiên`}>
        <DataTable rows={outList} cols={outCols} rowKey={(l, i) => l.machine_id + l.date + i} initialSort={{ k: "d", desc: true }} maxH="50vh" pageSize={30} />
      </Card>
    </div>
  );
}
