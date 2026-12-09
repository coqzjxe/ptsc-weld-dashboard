"use client";
import { useMemo, useState } from "react";
import { buildMockDataset } from "@/lib/mockData";
import { ALL, monthsOf } from "@/lib/aggregate";
import { Dataset, Filters } from "@/lib/types";
import FilterBar from "@/components/FilterBar";
import OverviewTab from "@/components/OverviewTab";
import PivotTab from "@/components/PivotTab";
import MachinesTab from "@/components/MachinesTab";
import DataTab from "@/components/DataTab";
import JointsTab from "@/components/JointsTab";
import QualityTab from "@/components/QualityTab";
import WelderCardTab from "@/components/WelderCardTab";
import UploadDrawer from "@/components/UploadDrawer";

const TABS = [
  { id: "overview", label: "Tổng quan" },
  { id: "pivot", label: "Bảng Thợ hàn" },
  { id: "joints", label: "Mối hàn & Định mức" },
  { id: "quality", label: "Chất lượng & Reweld" },
  { id: "card", label: "Phiếu thợ hàn" },
  { id: "machines", label: "Máy hàn & Cảnh báo WPS" },
  { id: "data", label: "Dữ liệu & Power BI" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function Page() {
  const mock = useMemo(() => buildMockDataset(), []);
  const [ds, setDs] = useState<Dataset>(mock);
  const months = useMemo(() => monthsOf(ds.logs, ds.plans), [ds]);
  const lastLogMonth = useMemo(() => ds.logs.reduce((m, l) => (l.date > m ? l.date : m), "").slice(0, 7), [ds]);
  const [filters, setFilters] = useState<Filters>({ month: lastLogMonth || ALL, project: ALL, crew: ALL, joint: ALL, welder: "" });
  const [tab, setTab] = useState<TabId>("overview");
  const [uploadOpen, setUploadOpen] = useState(false);

  const loadDataset = (d: Dataset) => {
    setDs(d);
    const lm = d.logs.reduce((m, l) => (l.date > m ? l.date : m), "").slice(0, 7);
    setFilters({ month: lm || ALL, project: ALL, crew: ALL, joint: ALL, welder: "" });
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-700 text-xs font-bold text-white">M&C</div>
            <div>
              <h1 className="text-base font-semibold leading-tight text-slate-900">Điều phối hàn & Năng suất thợ hàn</h1>
              <p className="text-xs text-slate-500">PTSC M&C · Tổ Quản lý điều phối thi công & R&D · Read-only IoT analytics</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${ds.source === "mock" ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"}`}>
              {ds.source === "mock" ? "⚠ " : "✓ "}{ds.sourceLabel}
            </span>
            <button className="btn-primary" onClick={() => setUploadOpen(true)}>⬆ Tải lên file dữ liệu IoT (CSV/Excel)</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1600px] gap-1 overflow-x-auto px-4">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-4">
        {tab !== "data" && <FilterBar ds={ds} months={months} filters={filters} onChange={setFilters} />}
        {tab === "overview" && <OverviewTab ds={ds} filters={filters} />}
        {tab === "pivot" && <PivotTab ds={ds} filters={filters} />}
        {tab === "joints" && <JointsTab ds={ds} filters={filters} />}
        {tab === "quality" && <QualityTab ds={ds} filters={filters} />}
        {tab === "card" && <WelderCardTab ds={ds} filters={filters} />}
        {tab === "machines" && <MachinesTab ds={ds} filters={filters} />}
        {tab === "data" && <DataTab ds={ds} onOpenUpload={() => setUploadOpen(true)} onReset={() => loadDataset(mock)} />}
      </main>

      <footer className="mx-auto max-w-[1600px] px-4 pb-6 text-xs text-slate-400">
        Frontend-only · Không ghi ngược về IoT backend/firmware · Schema phẳng tương thích Power BI
      </footer>

      <UploadDrawer open={uploadOpen} onClose={() => setUploadOpen(false)} base={mock} current={ds} onLoad={(d) => { loadDataset(d); setUploadOpen(false); }} />
    </div>
  );
}
