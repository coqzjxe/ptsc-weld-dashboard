"use client";
import { Fragment, useMemo, useState } from "react";
import {
  add, arcPctWork, Bucket, congIndex, congOf, filterLogs, gradeOf, inSpec, kgPerArc, kgPerCong, newBucket, workH,
} from "@/lib/aggregate";
import { dateVN, fmt, monthLabel, pct, shortCrew } from "@/lib/format";
import { exportCsv, exportXlsx } from "@/lib/io";
import { Dataset, Filters, RATE_FLAG, WeldLog } from "@/lib/types";
import { Card, Empty } from "./ui";
import PfProductivity from "./PfProductivity";
import { byWelder, hasJointLayer, jointFacts, JointFact, jointStats, JStat, pf, score, scoreBand, wireRatio } from "@/lib/joints";
import { WELD_TYPE_LABEL } from "@/lib/types";

type Mode = "detail" | "summary";
const PAGE = 100;

/** 1 dòng tổng hợp = 1 thợ × 1 tháng */
interface SumRow { key: string; month: string; welder_id: string; welder_name: string; crew_id: string; projects: string; scans: number; b: Bucket; jt: Map<string, Map<string, number>> }
const WT_ORDER = ["FW", "PJP", "CJP", "BW", "BR", "SW"];
/** Ghi nhận mối (Joint ID không trùng) theo loại – chỉ phiên NEW */
function addJt(jt: Map<string, Map<string, number>>, l: WeldLog, f?: JointFact) {
  if (!f || !l.joint_id || l.session_type === "REWELD") return;
  const t = f.j.weld_type || "N/A";
  (jt.get(t) ?? jt.set(t, new Map()).get(t)!).set(l.joint_id, f.j.length_mm || 0);
}
const jtN = (jt: Map<string, Map<string, number>>, t?: string) => (t ? jt.get(t)?.size ?? 0 : Array.from(jt.values()).reduce((s, m) => s + m.size, 0));
const jtM = (jt: Map<string, Map<string, number>>, t?: string) => (t ? Array.from(jt.get(t)?.values() ?? []) : Array.from(jt.values()).flatMap((m) => Array.from(m.values()))).reduce((s, v) => s + v, 0) / 1000;

type Col<T> = { id: string; label: string; num?: boolean; get: (r: T) => number | string; render?: (r: T) => React.ReactNode; title?: string; cls?: string };

const rateCls = (v: number) => (v < RATE_FLAG.min || v > RATE_FLAG.max ? "font-semibold text-amber-600" : "");
const wk = (l: WeldLog) => l.arc_on_hours + l.idle_hours;
const apct = (l: WeldLog) => (wk(l) > 0 ? (l.arc_on_hours / wk(l)) * 100 : NaN);
const kArc = (l: WeldLog) => (l.arc_on_hours > 0 ? l.deposited_weight_kg / l.arc_on_hours : NaN);

export default function PivotTab({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const [mode, setMode] = useState<Mode>("detail");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ k: string; desc: boolean }>({ k: "date", desc: true });
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);

  const idx = useMemo(() => congIndex(ds.logs, ds.attendance), [ds]);
  const crewName = (id: string) => shortCrew(ds.crews.find((c) => c.crew_id === id)?.crew_name ?? id);
  const logs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return filterLogs(ds.logs, filters).filter((l) => !q || [l.welder_id, l.welder_name, l.crew_id, l.project_id, l.machine_id, l.joint_id ?? ""].some((x) => x.toLowerCase().includes(q)));
  }, [ds, filters, search]);

  const hasJ = hasJointLayer(ds);
  const facts = useMemo(() => (hasJ ? jointFacts(ds) : new Map<string, JointFact>()), [ds, hasJ]);
  const sums = useMemo<SumRow[]>(() => {
    const m = new Map<string, SumRow & { ps: Set<string> }>();
    for (const l of logs) {
      const k = l.welder_id + "|" + l.month;
      let r = m.get(k);
      if (!r) { r = { key: k, month: l.month, welder_id: l.welder_id, welder_name: l.welder_name, crew_id: l.crew_id, projects: "", scans: 0, b: newBucket(), ps: new Set(), jt: new Map() }; m.set(k, r); }
      add(r.b, l); r.scans++; r.ps.add(l.project_id);
      addJt(r.jt, l, l.joint_id ? facts.get(l.joint_id) : undefined);
    }
    return Array.from(m.values()).map((r) => ({ ...r, projects: Array.from(r.ps).sort().join(", ") }));
  }, [logs, facts]);
  /** Tổng toàn bảng: Joint ID không trùng (mối nhiều thợ chỉ tính 1 lần) */
  const jtTotal = useMemo(() => { const jt = new Map<string, Map<string, number>>(); logs.forEach((l) => addJt(jt, l, l.joint_id ? facts.get(l.joint_id) : undefined)); return jt; }, [logs, facts]);
  const wtypes = useMemo(() => { const ks = Array.from(jtTotal.keys()); return [...WT_ORDER.filter((t) => ks.includes(t)), ...ks.filter((t) => !WT_ORDER.includes(t)).sort()]; }, [jtTotal]);

  const total = useMemo(() => { const t = newBucket(); logs.forEach((l) => add(t, l)); return t; }, [logs]);
  const [showNorm, setShowNorm] = useState(true);
  const F = (l: WeldLog) => (l.joint_id ? facts.get(l.joint_id) : undefined);
  const NB = "bg-sky-50/70";
  /** PF của 1 lần quét: mối xong → MHR ĐM × kg phiên ÷ kg NEW mối; đang hàn → × kg phiên ÷ kg ĐM (tạm); REWELD → không tính */
  const sessNorm = (l: WeldLog): { v: number; tam: boolean } => {
    const f = F(l);
    if (!f || !isFinite(f.normMhr) || l.session_type === "REWELD") return { v: NaN, tam: false };
    if (f.doneDate && f.newKg > 0) return { v: (f.normMhr * l.deposited_weight_kg) / f.newKg, tam: false };
    return { v: f.normKg > 0 ? (f.normMhr * l.deposited_weight_kg) / f.normKg : NaN, tam: true };
  };
  const sessPf = (l: WeldLog) => { const n = sessNorm(l); return { v: isFinite(n.v) && wk(l) > 0 ? n.v / wk(l) : NaN, tam: n.tam }; };
  const pfTot = useMemo(() => {
    let n = 0, h = 0;
    if (hasJ) for (const l of logs) { const x = sessNorm(l); if (isFinite(x.v) && !x.tam) { n += x.v; h += wk(l); } }
    return h > 0 ? n / h : NaN;
  }, [logs, hasJ, facts]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Lớp mối hàn theo thợ × tháng */
  const jm = useMemo(() => {
    if (!hasJ || mode !== "summary") return null;
    const m = new Map<string, JStat>();
    for (const mo of Array.from(new Set(sums.map((r) => r.month)))) for (const [w, st] of jointStats(ds, { ...filters, month: mo }, byWelder)) m.set(w + "|" + mo, st);
    return m;
  }, [ds, filters, sums, hasJ, mode]);
  const J = (r: SumRow) => jm?.get(r.key);

  const detailCols: Col<WeldLog>[] = [
    { id: "month", label: "Tháng", get: (l) => l.month, render: (l) => monthLabel(l.month) },
    { id: "date", label: "Ngày", get: (l) => l.date, render: (l) => dateVN(l.date) },
    { id: "welder_id", label: "ID Thợ hàn", get: (l) => l.welder_id, render: (l) => <span className="font-mono font-medium">{l.welder_id}</span> },
    { id: "welder_name", label: "Họ tên", get: (l) => l.welder_name },
    { id: "crew_id", label: "Tổ", get: (l) => l.crew_id, render: (l) => <span title={crewName(l.crew_id)}>{l.crew_id}</span> },
    { id: "project_id", label: "Dự án", get: (l) => l.project_id },
    { id: "machine_id", label: "Máy", get: (l) => l.machine_id },
    ...(hasJ ? [
      { id: "joint_id", label: "Joint ID", get: (l: WeldLog) => l.joint_id ?? "", render: (l: WeldLog) => l.joint_id ? <span className="font-mono">{l.joint_id}{l.session_type === "REWELD" ? <span className="ml-1 rounded bg-red-50 px-1 text-[10px] font-semibold text-red-700" title="Phiên sửa chữa (REWELD) – 0 công">RW</span> : l.joint_status === "DONE" ? <span className="ml-1 text-[10px] text-emerald-700" title="Phiên kết thúc mối">✓</span> : null}</span> : <span className="text-slate-400">–</span> },
      { id: "start", label: "Bắt đầu", get: (l: WeldLog) => l.start_time ?? "", render: (l: WeldLog) => l.start_time || "–" },
      { id: "end", label: "Kết thúc", get: (l: WeldLog) => l.end_time ?? "", render: (l: WeldLog) => l.end_time || "–" },
    ] as Col<WeldLog>[] : []),
    ...(hasJ && showNorm ? [
      { id: "j_cat", label: "Phân loại", cls: NB, get: (l: WeldLog) => F(l)?.j.category ?? "", render: (l: WeldLog) => F(l)?.j.category ?? "–" },
      { id: "j_wt", label: "Loại mối", cls: NB, get: (l: WeldLog) => F(l)?.j.weld_type ?? "", render: (l: WeldLog) => { const f = F(l); return f ? <span title={WELD_TYPE_LABEL[f.j.weld_type]}>{f.j.weld_type || "–"}</span> : "–"; } },
      { id: "j_t", label: "t (mm)", num: true, cls: NB, get: (l: WeldLog) => F(l)?.j.thickness_mm ?? NaN, render: (l: WeldLog) => fmt(F(l)?.j.thickness_mm, 0) },
      { id: "j_len", label: "Chiều dài (mm)", num: true, cls: NB, get: (l: WeldLog) => F(l)?.j.length_mm ?? NaN, render: (l: WeldLog) => fmt(F(l)?.j.length_mm, 0) },
      { id: "j_wps", label: "WPS", cls: NB, get: (l: WeldLog) => F(l)?.j.wps_id ?? "", render: (l: WeldLog) => <span className="text-xs">{F(l)?.j.wps_id ?? "–"}</span> },
      { id: "j_code", label: "Mã ĐM", cls: NB, get: (l: WeldLog) => F(l)?.j.norm_code ?? "", render: (l: WeldLog) => { const f = F(l); return f ? <span title={f.norm ? `${f.norm.description} · ${f.norm.mhr_per_unit} MHR/${f.norm.unit} · ${f.norm.wire_kg_per_unit} kg/${f.norm.unit}` : "Chưa có trong bảng định mức"}>{f.j.norm_code}{!f.norm && <span className="text-red-600"> ?</span>}</span> : "–"; } },
      { id: "j_mhr", label: "MHR ĐM mối", num: true, cls: NB, get: (l: WeldLog) => F(l)?.normMhr ?? NaN, render: (l: WeldLog) => fmt(F(l)?.normMhr, 2) },
      { id: "j_kg", label: "Dây ĐM mối (kg)", num: true, cls: NB, get: (l: WeldLog) => F(l)?.normKg ?? NaN, render: (l: WeldLog) => fmt(F(l)?.normKg, 2) },
    ] as Col<WeldLog>[] : []),
    { id: "arc", label: "Thời gian hàn (h)", num: true, get: (l) => l.arc_on_hours, render: (l) => fmt(l.arc_on_hours, 2) },
    { id: "idle", label: "Thời gian chờ (h)", num: true, get: (l) => l.idle_hours, render: (l) => fmt(l.idle_hours, 2) },
    { id: "work", label: "Tổng giờ (h)", num: true, get: wk, render: (l) => fmt(wk(l), 2) },
    { id: "arcPct", label: "Arc-On %", num: true, get: apct, render: (l) => pct(apct(l), 0) },
    { id: "kg", label: "Vật tư (kg)", num: true, get: (l) => l.deposited_weight_kg, render: (l) => <b>{fmt(l.deposited_weight_kg, 2)}</b> },
    { id: "kgArc", label: "kg/h hàn", num: true, get: kArc, render: (l) => <span className={isFinite(kArc(l)) ? rateCls(kArc(l)) : ""}>{fmt(kArc(l), 2)}</span> },
    ...(hasJ ? [{ id: "pf", label: "PF", num: true, title: "PF phiên = MHR định mức phân cho phiên ÷ (thời gian hàn + chờ). Mối đang hàn: tạm tính theo kg ÷ kg ĐM. REWELD: –",
      get: (l: WeldLog) => sessPf(l).v, render: (l: WeldLog) => { const x = sessPf(l); return isFinite(x.v) ? <span className={x.v >= 1 ? "text-emerald-700" : x.v < 0.8 ? "text-red-600" : ""}>{fmt(x.v, 2)}</span> : "–"; } }] as Col<WeldLog>[] : []),
  ];
  const sumCols: Col<SumRow>[] = [
    { id: "month", label: "Tháng", get: (r) => r.month, render: (r) => monthLabel(r.month) },
    { id: "welder_id", label: "ID Thợ hàn", get: (r) => r.welder_id, render: (r) => <span className="font-mono font-medium">{r.welder_id}</span> },
    { id: "welder_name", label: "Họ tên", get: (r) => r.welder_name },
    { id: "crew_id", label: "Tổ", get: (r) => r.crew_id, render: (r) => <span title={crewName(r.crew_id)}>{r.crew_id}</span> },
    { id: "project_id", label: "Dự án", get: (r) => r.projects },
    ...(hasJ ? [
      ...wtypes.flatMap((t) => [
        { id: "jn_" + t, label: `${t} (mối)`, num: true, cls: NB, title: `Số mối ${t} (Joint ID không trùng, phiên NEW) thợ đã hàn trong tháng`, get: (r: SumRow) => jtN(r.jt, t), render: (r: SumRow) => jtN(r.jt, t) || <span className="text-slate-400">–</span> },
        { id: "jm_" + t, label: `${t} (m)`, num: true, cls: NB, title: `Tổng chiều dài mối ${t} (m) theo weld map`, get: (r: SumRow) => jtM(r.jt, t), render: (r: SumRow) => jtN(r.jt, t) ? fmt(jtM(r.jt, t), 1) : <span className="text-slate-400">–</span> },
      ] as Col<SumRow>[]),
      { id: "jn_all", label: "Tổng mối", num: true, cls: NB, title: "Tổng số mối (Joint ID không trùng, phiên NEW)", get: (r: SumRow) => jtN(r.jt), render: (r: SumRow) => <b>{jtN(r.jt) || "–"}</b> },
      { id: "jm_all", label: "Tổng dài (m)", num: true, cls: NB, title: "Tổng chiều dài các mối (m)", get: (r: SumRow) => jtM(r.jt), render: (r: SumRow) => <b>{jtN(r.jt) ? fmt(jtM(r.jt), 1) : "–"}</b> },
    ] as Col<SumRow>[] : []),
    { id: "scans", label: "Số lần quét", num: true, get: (r) => r.scans },
    { id: "cong", label: "Số công", num: true, get: (r) => congOf(r.b, idx), render: (r) => fmt(congOf(r.b, idx), 1), title: idx.hasAttendance ? "Theo bảng chấm công" : "Chưa có chấm công → số ngày có IoT" },
    { id: "arc", label: "Thời gian hàn (h)", num: true, get: (r) => r.b.arc, render: (r) => fmt(r.b.arc, 1) },
    { id: "idle", label: "Thời gian chờ (h)", num: true, get: (r) => r.b.idle, render: (r) => fmt(r.b.idle, 1) },
    { id: "work", label: "Tổng giờ (h)", num: true, get: (r) => workH(r.b), render: (r) => fmt(workH(r.b), 1) },
    { id: "arcPct", label: "Arc-On %", num: true, get: (r) => arcPctWork(r.b), render: (r) => <span className={arcPctWork(r.b) < 30 ? "font-semibold text-red-600" : ""}>{pct(arcPctWork(r.b), 0)}</span> },
    { id: "kg", label: "Vật tư (kg)", num: true, get: (r) => r.b.kg, render: (r) => <b>{fmt(r.b.kg, 1)}</b> },
    { id: "kgArc", label: "kg/h hàn", num: true, get: (r) => kgPerArc(r.b), render: (r) => <span className={rateCls(kgPerArc(r.b))}>{fmt(kgPerArc(r.b), 2)}</span> },
    ...(hasJ ? [
      { id: "nMhr", label: "MHR định mức", num: true, get: (r: SumRow) => J(r)?.earned ?? NaN, render: (r: SumRow) => fmt(J(r)?.earned, 1), title: "MHR định mức phần mối hoàn thành (chia theo kg)" },
      { id: "pf", label: "PF", num: true, get: (r: SumRow) => { const j = J(r); return j ? pf(j) : NaN; }, render: (r: SumRow) => { const j = J(r), v = j ? pf(j) : NaN; return <span className={v >= 1 ? "text-emerald-700" : v < 0.8 ? "text-red-600" : ""}>{fmt(v, 2)}</span>; } },
      { id: "wire", label: "Dây %", num: true, get: (r: SumRow) => { const j = J(r); return j ? wireRatio(j) * 100 : NaN; }, render: (r: SumRow) => { const j = J(r); return pct(j ? wireRatio(j) * 100 : NaN, 0); } },
      { id: "rw", label: "Reweld (h)", num: true, get: (r: SumRow) => J(r)?.rwH ?? 0, render: (r: SumRow) => { const v = J(r)?.rwH ?? 0; return v > 0 ? <span className="font-semibold text-red-600">{fmt(v, 2)}</span> : "–"; } },
      { id: "score", label: "Điểm 0–100", num: true, get: (r: SumRow) => score(J(r)), render: (r: SumRow) => { const v = score(J(r)); return isFinite(v) ? <span title={scoreBand(v)?.label}><b>{fmt(v, 0)}</b></span> : <span className="text-slate-400">–</span>; } },
    ] as Col<SumRow>[] : []),
    { id: "kgCong", label: "kg/công", num: true, get: (r) => kgPerCong(r.b, idx), render: (r) => <b>{fmt(kgPerCong(r.b, idx), 2)}</b> },
    { id: "grade", label: "Xếp loại", get: (r) => gradeOf(kgPerCong(r.b, idx))?.g ?? "~", render: (r) => { const g = gradeOf(kgPerCong(r.b, idx)); return g ? <span className="inline-flex h-5 w-6 items-center justify-center rounded text-[11px] font-bold" style={{ color: g.color, background: g.bg }}>{g.g}</span> : "–"; } },
  ];

  function cmp<T>(cols: Col<T>[]) {
    return (a: T, b: T) => {
      const c = cols.find((x) => x.id === sort.k) ?? cols[0];
      const va = c.get(a), vb = c.get(b);
      const x = typeof va === "number" && typeof vb === "number"
        ? (isFinite(va) ? va : -Infinity) - (isFinite(vb) ? vb : -Infinity)
        : String(va).localeCompare(String(vb));
      return sort.desc ? -x : x;
    };
  }
  const detailRows = useMemo(() => (mode === "detail" ? [...logs].sort(cmp(detailCols)) : []), [logs, sort, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const sumRows = useMemo(() => (mode === "summary" ? [...sums].sort(cmp(sumCols)) : []), [sums, sort, mode, idx]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = mode === "detail" ? detailRows.length : sumRows.length;
  const pages = Math.max(1, Math.ceil(n / PAGE));
  const pg = Math.min(page, pages - 1);

  const switchMode = (m: Mode) => { setMode(m); setPage(0); setSort(m === "detail" ? { k: "date", desc: true } : { k: "kgCong", desc: true }); };
  const onSort = (k: string) => { setSort((s) => ({ k, desc: s.k === k ? !s.desc : true })); setPage(0); };

  const exportRows = (): Record<string, string | number>[] => mode === "detail"
    ? detailRows.map((l) => ({
      month: l.month, date: l.date, welder_id: l.welder_id, welder_name: l.welder_name, crew_id: l.crew_id, project_id: l.project_id, machine_id: l.machine_id, wps_id: l.wps_id,
      arc_on_hours: l.arc_on_hours, idle_hours: l.idle_hours, work_hours: +wk(l).toFixed(2), arc_on_pct: isFinite(apct(l)) ? +apct(l).toFixed(1) : "",
      deposited_weight_kg: l.deposited_weight_kg, kg_per_arc_hour: isFinite(kArc(l)) ? +kArc(l).toFixed(2) : "", ...(hasJ ? { pf: isFinite(sessPf(l).v) ? +sessPf(l).v.toFixed(3) : "", pf_provisional: sessPf(l).tam ? "Y" : "" } : {}),
      ...(hasJ ? (() => { const f = F(l); return {
        joint_id: l.joint_id ?? "", session_type: l.session_type ?? "", joint_status: l.joint_status ?? "", start_time: l.start_time ?? "", end_time: l.end_time ?? "", avg_current_a: l.avg_current_a ?? "", avg_voltage_v: l.avg_voltage_v ?? "",
        category: f?.j.category ?? "", weld_type: f?.j.weld_type ?? "", thickness_mm: f?.j.thickness_mm ?? "", length_mm: f?.j.length_mm ?? "", joint_wps: f?.j.wps_id ?? "", norm_code: f?.j.norm_code ?? "",
        joint_norm_mhr: f && isFinite(f.normMhr) ? +f.normMhr.toFixed(3) : "", joint_norm_wire_kg: f && isFinite(f.normKg) ? +f.normKg.toFixed(3) : "",
      }; })() : {}),
    }))
    : sumRows.map((r) => ({
      month: r.month, welder_id: r.welder_id, welder_name: r.welder_name, crew_id: r.crew_id, project_id: r.projects,
      ...(hasJ ? { ...Object.fromEntries(wtypes.flatMap((t) => [[`so_moi_${t}`, jtN(r.jt, t)], [`dai_m_${t}`, +jtM(r.jt, t).toFixed(3)]])), tong_so_moi: jtN(r.jt), tong_dai_m: +jtM(r.jt).toFixed(3) } : {}),
      scans: r.scans,
      so_cong: +congOf(r.b, idx).toFixed(2), arc_on_hours: +r.b.arc.toFixed(2), idle_hours: +r.b.idle.toFixed(2), work_hours: +workH(r.b).toFixed(2),
      arc_on_pct: +arcPctWork(r.b).toFixed(1), deposited_weight_kg: +r.b.kg.toFixed(2), kg_per_arc_hour: +kgPerArc(r.b).toFixed(2),
      kg_per_cong: +kgPerCong(r.b, idx).toFixed(2), grade: gradeOf(kgPerCong(r.b, idx))?.g ?? "",
      ...(hasJ ? (() => { const j = J(r); return { norm_mhr: j ? +j.earned.toFixed(2) : "", pf: j && isFinite(pf(j)) ? +pf(j).toFixed(3) : "", wire_pct: j && isFinite(wireRatio(j)) ? +(wireRatio(j) * 100).toFixed(1) : "", reweld_h: j ? +j.rwH.toFixed(2) : "", score_0_100: isFinite(score(j)) ? +score(j).toFixed(1) : "" }; })() : {}),
    }));
  const tag = `${filters.month}${filters.project !== "ALL" ? "_" + filters.project : ""}${filters.crew !== "ALL" ? "_" + filters.crew : ""}`;
  const fname = `PTSC_MC_Bang_Tho_han_${mode === "detail" ? "Chi_tiet" : "Tong_hop"}_${tag}`;
  const onXlsx = async () => { setBusy(true); try { await exportXlsx([{ name: mode === "detail" ? "Chi_tiet_lan_quet" : "Tong_hop_tho_thang", rows: exportRows() }], fname + ".xlsx"); } finally { setBusy(false); } };

  const ft = "td num border-t-2 border-slate-300 bg-slate-100";
  const cols = (mode === "detail" ? detailCols : sumCols) as Col<unknown>[];

  return (
    <div className="space-y-4">
      <PfProductivity ds={ds} filters={filters} />
      <Card title="Bảng thợ hàn – dữ liệu IoT theo từng lần quét QR"
        sub={`${monthLabel(filters.month)}${filters.project !== "ALL" ? " · " + filters.project : ""} · ${fmt(logs.length, 0)} lần quét · ${new Set(logs.map((l) => l.welder_id)).size} thợ · Số công: ${idx.hasAttendance ? "bảng chấm công" : "chưa có chấm công → số ngày có IoT"}`}
        right={<>
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs">
            {(["detail", "summary"] as const).map((m) => (
              <button key={m} onClick={() => switchMode(m)} className={`px-2.5 py-1.5 ${mode === m ? "bg-brand-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>
                {m === "detail" ? "Chi tiết từng lần quét" : "Tổng hợp theo thợ"}
              </button>
            ))}
          </div>
          {hasJ && mode === "detail" && (
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-xs text-slate-700">
              <input type="checkbox" checked={showNorm} onChange={(e) => setShowNorm(e.target.checked)} />Hiện cột định mức
            </label>
          )}
          <input className="sel w-52" placeholder="Tìm ID, tên, tổ, dự án, máy, Joint ID…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
          <button className="btn-primary" onClick={onXlsx} disabled={busy || !n}>{busy ? "Đang xuất…" : "⬇ Excel (.xlsx)"}</button>
          <button className="btn" onClick={() => exportCsv(exportRows(), fname + ".csv")} disabled={!n}>⬇ CSV</button>
        </>}>
        {!n ? <Empty /> : (
          <>
            <div className="max-h-[68vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full">
                <thead className="sticky top-0 z-10">
                  <tr>{cols.map((c) => (
                    <th key={c.id} title={c.title} onClick={() => onSort(c.id)}
                      className={`th cursor-pointer select-none whitespace-nowrap hover:text-brand-700 ${c.num ? "text-right" : ""} ${sort.k === c.id ? "text-brand-700" : ""} ${c.cls ? "!bg-sky-100" : ""}`}>
                      {c.label}{sort.k === c.id ? (sort.desc ? " ↓" : " ↑") : ""}
                    </th>))}</tr>
                </thead>
                <tbody>
                  {mode === "detail"
                    ? detailRows.slice(pg * PAGE, pg * PAGE + PAGE).map((l, i) => (
                      <tr key={i} className="hover:bg-slate-50">{detailCols.map((c) => <td key={c.id} className={`td ${c.num ? "num" : ""} ${c.cls ?? ""}`}>{c.render ? c.render(l) : String(c.get(l))}</td>)}</tr>))
                    : sumRows.slice(pg * PAGE, pg * PAGE + PAGE).map((r) => (
                      <tr key={r.key} className="hover:bg-slate-50">{sumCols.map((c) => <td key={c.id} className={`td ${c.num ? "num" : ""} ${c.cls ?? ""}`}>{c.render ? c.render(r) : String(c.get(r))}</td>)}</tr>))}
                </tbody>
                <tfoot className="sticky bottom-0 font-semibold">
                  <tr>
                    <td className="td border-t-2 border-slate-300 bg-slate-100" colSpan={mode === "detail" ? (hasJ ? (showNorm ? 18 : 10) : 7) : 5}>TỔNG ({fmt(n, 0)} dòng)</td>
                    {mode === "summary" && hasJ && <>{wtypes.map((t) => <Fragment key={t}><td className={ft} title="Joint ID không trùng – mối nhiều thợ chỉ tính 1 lần">{fmt(jtN(jtTotal, t), 0)}</td><td className={ft}>{fmt(jtM(jtTotal, t), 1)}</td></Fragment>)}<td className={ft} title="Joint ID không trùng – mối nhiều thợ chỉ tính 1 lần">{fmt(jtN(jtTotal), 0)}</td><td className={ft}>{fmt(jtM(jtTotal), 1)}</td></>}
                    {mode === "summary" && <td className={ft}>{fmt(logs.length, 0)}</td>}
                    {mode === "summary" && <td className={ft}>{fmt(congOf(total, idx), 0)}</td>}
                    <td className={ft}>{fmt(total.arc, 1)}</td>
                    <td className={ft}>{fmt(total.idle, 1)}</td>
                    <td className={ft}>{fmt(workH(total), 1)}</td>
                    <td className={ft}>{pct(arcPctWork(total), 0)}</td>
                    <td className={ft}>{fmt(total.kg, 1)}</td>
                    <td className={ft}>{fmt(kgPerArc(total), 2)}</td>
                    {mode === "detail" && hasJ && <td className={ft} title="Σ MHR định mức ÷ Σ giờ – chỉ mối đã hoàn thành">{fmt(pfTot, 2)}</td>}
                    {mode === "summary" && hasJ && <><td className={ft}></td><td className={ft}></td><td className={ft}></td><td className={ft}></td><td className={ft}></td></>}
                    {mode === "summary" && <><td className={ft}>{fmt(kgPerCong(total, idx), 2)}</td><td className={ft}>{gradeOf(kgPerCong(total, idx))?.g ?? ""}</td></>}
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {mode === "detail"
                  ? "Mỗi dòng = 1 lần thợ quét QR (IoT gửi về) · Quy tắc: 1 thợ – 1 ngày – 1 dự án."
                  : "Mỗi dòng = 1 thợ × 1 tháng · kg/công = vật tư ÷ số công · Xếp loại A ≥ 4 · B 3.5–4 · C 2.5–3.5 · D < 2.5."}
                {" "}kg/h hàn tô cam khi ngoài {RATE_FLAG.min}–{RATE_FLAG.max} (nghi dữ liệu IoT).
              </span>
              {pages > 1 && (
                <span className="inline-flex items-center gap-1">
                  <button className="btn !px-2 !py-0.5" disabled={pg === 0} onClick={() => setPage(pg - 1)}>‹</button>
                  Trang {pg + 1}/{pages} ({pg * PAGE + 1}–{Math.min(n, pg * PAGE + PAGE)} / {fmt(n, 0)})
                  <button className="btn !px-2 !py-0.5" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>›</button>
                </span>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
