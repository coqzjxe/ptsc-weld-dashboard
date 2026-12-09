"use client";
import { useMemo, useState } from "react";
import { ALL } from "@/lib/aggregate";
import { dateVN, fmt, STATUS } from "@/lib/format";
import { exportCsv, exportXlsx } from "@/lib/io";
import { Dataset, Filters, MachineStatus } from "@/lib/types";
import { Card, Empty, Kpi, StatusChip } from "./ui";
import MachineSessions from "./MachineSessions";

const ST: Record<MachineStatus, { label: string; tone: "good" | "warning" | "critical" | "neutral"; icon: string }> = {
  welding: { label: "Đang hàn", tone: "good", icon: "●" },
  idle: { label: "Chờ việc", tone: "warning", icon: "▲" },
  fault: { label: "Lỗi", tone: "critical", icon: "✖" },
  offline: { label: "Offline", tone: "neutral", icon: "○" },
};
const ORDER: MachineStatus[] = ["welding", "idle", "fault", "offline"];

export default function MachinesTab({ ds, filters }: { ds: Dataset; filters: Filters }) {
  const [sev, setSev] = useState<string>(ALL);
  const welderCrew = useMemo(() => Object.fromEntries(ds.welders.map((w) => [w.welder_id, w.crew_id])), [ds.welders]);
  const machines = ds.machines.filter((m) => (filters.project === ALL || m.project_id === filters.project) && (filters.crew === ALL || (m.welder_id && welderCrew[m.welder_id] === filters.crew)));
  const counts = ORDER.map((s) => ({ s, n: machines.filter((m) => m.status === s).length }));
  const bays = useMemo(() => {
    const g = new Map<string, typeof machines>();
    machines.forEach((m) => g.set(m.bay, [...(g.get(m.bay) ?? []), m]));
    return Array.from(g.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [machines]);
  const projects = Array.from(new Set(machines.map((m) => m.project_id))).sort();

  const q = filters.welder.toLowerCase();
  const alerts = ds.alerts.filter((a) =>
    (filters.month === ALL || a.ts.startsWith(filters.month)) && (filters.project === ALL || a.project_id === filters.project) &&
    (filters.crew === ALL || welderCrew[a.welder_id] === filters.crew) && (sev === ALL || a.severity === sev) &&
    (!q || (a.welder_id + a.welder_name).toLowerCase().includes(q)));
  const topWelders = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number; crit: number }>();
    alerts.forEach((a) => { const v = m.get(a.welder_id) ?? { id: a.welder_id, name: a.welder_name, n: 0, crit: 0 }; v.n++; if (a.severity === "critical") v.crit++; m.set(a.welder_id, v); });
    return Array.from(m.values()).sort((a, b) => b.n - a.n).slice(0, 8);
  }, [alerts]);
  const lastSeen = ds.machines.reduce((m, x) => (x.last_seen > m ? x.last_seen : m), "");

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {counts.map(({ s, n }) => (
          <Kpi key={s} label={`${ST[s].icon} ${ST[s].label}`} value={String(n)} unit="máy" tone={ST[s].tone === "neutral" ? undefined : ST[s].tone}
            sub={`${fmt(machines.length ? (n / machines.length) * 100 : 0, 0)}% tổng số máy`} />
        ))}
        <Kpi label="Cảnh báo WPS (kỳ lọc)" value={String(alerts.length)} unit="sự kiện" tone={alerts.some((a) => a.severity === "critical") ? "critical" : "warning"}
          sub={`${alerts.filter((a) => a.severity === "critical").length} nghiêm trọng`} />
      </div>

      <Card title="Machine & Bay Location Snapshot (read-only)" sub={`Cập nhật lần cuối: ${lastSeen.replace("T", " ").slice(0, 16)} · ${ds.source === "mock" ? "Snapshot giả lập – sẽ thay bằng feed IoT realtime" : "Suy ra từ ngày dữ liệu cuối cùng trong file"}`}
        right={<div className="flex flex-wrap gap-2">{ORDER.map((s) => <StatusChip key={s} tone={ST[s].tone} label={ST[s].label} />)}</div>}>
        {!machines.length ? <Empty /> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {bays.map(([bay, ms]) => (
              <div key={bay} className="rounded-lg border border-slate-200 p-3">
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-800">{bay}</span>
                  <span className="text-xs text-slate-500">{ms.filter((m) => m.status === "welding").length}/{ms.length} đang hàn</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
                  {ms.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)).map((m) => {
                    const st = ST[m.status];
                    return (
                      <div key={m.machine_id} className="group relative rounded border px-1.5 py-1 text-[11px]" style={{ borderColor: STATUS[st.tone], background: STATUS[st.tone] + "14" }}>
                        <div className="flex items-center gap-1 font-medium text-slate-800"><span style={{ color: STATUS[st.tone] }} aria-hidden>{st.icon}</span>{m.machine_id}</div>
                        <div className="truncate text-slate-500">{m.welder_id ?? "—"}</div>
                        <div className="pointer-events-none absolute left-0 top-full z-20 mt-1 hidden w-56 rounded-lg border border-slate-200 bg-white p-2 text-xs shadow-lg group-hover:block">
                          <div className="font-semibold">{m.machine_id} · {st.label}</div>
                          <div className="text-slate-600">{m.model || "—"}</div>
                          <div>Dự án: {m.project_id}</div>
                          <div>Thợ: {m.welder_id ?? "—"} {m.welder_id && ds.welders.find((w) => w.welder_id === m.welder_id)?.welder_name}</div>
                          {m.current_a !== null && <div>{m.current_a} A · {m.voltage_v} V</div>}
                          <div className="text-slate-500">Last seen: {m.last_seen.replace("T", " ").slice(0, 16)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {projects.length > 0 && (
          <table className="mt-4 w-full max-w-2xl">
            <thead><tr><th className="th">Dự án</th>{ORDER.map((s) => <th key={s} className="th text-right">{ST[s].label}</th>)}<th className="th text-right">Tổng</th></tr></thead>
            <tbody>{projects.map((p) => (
              <tr key={p}><td className="td font-medium">{p}</td>
                {ORDER.map((s) => <td key={s} className="td num">{machines.filter((m) => m.project_id === p && m.status === s).length}</td>)}
                <td className="td num font-medium">{machines.filter((m) => m.project_id === p).length}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-4">
        <Card className="xl:col-span-3" title="Nhật ký cảnh báo WPS out-of-range theo ID thợ hàn"
          right={<>
            <select className="sel" value={sev} onChange={(e) => setSev(e.target.value)}>
              <option value={ALL}>Mọi mức độ</option><option value="critical">Nghiêm trọng</option><option value="warning">Cảnh báo</option>
            </select>
            <button className="btn" onClick={() => exportXlsx([{ name: "WPS_Alerts", rows: alerts as unknown as Record<string, unknown>[] }], "PTSC_MC_WPS_Alerts.xlsx")} disabled={!alerts.length}>⬇ Xlsx</button>
            <button className="btn" onClick={() => exportCsv(alerts as unknown as Record<string, unknown>[], "PTSC_MC_WPS_Alerts.csv")} disabled={!alerts.length}>⬇ CSV</button>
          </>}>
          {!alerts.length ? <Empty text="Không có cảnh báo WPS trong kỳ lọc." /> : (
            <div className="max-h-[50vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full">
                <thead className="sticky top-0"><tr>{["Ngày", "Giờ", "Mức độ", "ID Thợ hàn", "Họ tên", "Máy", "Dự án", "WPS", "Thông số", "Giá trị", "Đơn vị", "Min (WPS)", "Max (WPS)"].map((h, i) => <th key={h} className={`th ${i >= 9 && i !== 10 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
                <tbody>{alerts.slice(0, 500).map((a, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="td">{dateVN(a.ts.slice(0, 10))}</td><td className="td">{a.ts.slice(11, 16)}</td>
                    <td className="td"><StatusChip tone={a.severity === "critical" ? "critical" : "warning"} label={a.severity === "critical" ? "Nghiêm trọng" : "Cảnh báo"} /></td>
                    <td className="td font-mono">{a.welder_id}</td><td className="td">{a.welder_name}</td><td className="td">{a.machine_id}</td>
                    <td className="td">{a.project_id}</td><td className="td font-mono text-xs">{a.wps_id}</td><td className="td">{a.parameter}</td>
                    <td className="td num font-semibold">{fmt(a.value, 1)}</td><td className="td">{a.unit}</td><td className="td num text-slate-500">{fmt(a.min, 1)}</td><td className="td num text-slate-500">{fmt(a.max, 1)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {alerts.length > 500 && <p className="mt-1 text-xs text-slate-500">Hiển thị 500/{alerts.length} – export để xem đủ.</p>}
        </Card>
        <Card title="Top thợ có nhiều cảnh báo WPS">
          {!topWelders.length ? <Empty text="—" /> : (
            <ul className="space-y-2 text-sm">
              {topWelders.map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-2">
                  <span><span className="font-mono font-medium">{w.id}</span> <span className="text-slate-600">{w.name}</span></span>
                  <span className="tabular-nums"><b>{w.n}</b>{w.crit > 0 && <span className="ml-1 text-xs text-red-600">({w.crit} ✖)</span>}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">Gợi ý: đưa vào danh sách kèm cặp/đào tạo lại WPS và kiểm tra hiệu chuẩn máy.</p>
        </Card>
      </div>
    <MachineSessions ds={ds} filters={filters} />
    </div>
  );
}
