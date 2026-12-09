"use client";
import { ReactNode, useMemo, useState } from "react";
import { fmt } from "@/lib/format";
import { Empty } from "./ui";

export type Col<T> = { id: string; label: string; num?: boolean; get: (r: T) => number | string; render?: (r: T) => ReactNode; title?: string; sticky?: boolean };

/** Bảng dùng chung: sắp xếp theo cột, phân trang, dòng tổng (tùy chọn) */
export default function DataTable<T>({ rows, cols, rowKey, initialSort, pageSize = 50, footer, maxH = "62vh", note }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T, i: number) => string; initialSort: { k: string; desc: boolean };
  pageSize?: number; footer?: ReactNode; maxH?: string; note?: ReactNode;
}) {
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    const c = cols.find((x) => x.id === sort.k) ?? cols[0];
    return [...rows].sort((a, b) => {
      const va = c.get(a), vb = c.get(b);
      const x = typeof va === "number" && typeof vb === "number"
        ? (isFinite(va) ? va : -Infinity) - (isFinite(vb) ? vb : -Infinity)
        : String(va).localeCompare(String(vb));
      return sort.desc ? -x : x;
    });
  }, [rows, sort, cols]);
  const n = sorted.length;
  const pages = Math.max(1, Math.ceil(n / pageSize));
  const pg = Math.min(page, pages - 1);
  if (!n) return <Empty />;
  return (
    <>
      <div className="overflow-auto rounded-lg border border-slate-200" style={{ maxHeight: maxH }}>
        <table className="w-full">
          <thead className="sticky top-0 z-10">
            <tr>{cols.map((c) => (
              <th key={c.id} title={c.title} onClick={() => { setSort((s) => ({ k: c.id, desc: s.k === c.id ? !s.desc : true })); setPage(0); }}
                className={`th cursor-pointer select-none whitespace-nowrap hover:text-brand-700 ${c.num ? "text-right" : ""} ${sort.k === c.id ? "text-brand-700" : ""} ${c.sticky ? "sticky right-0 border-l bg-slate-50" : ""}`}>
                {c.label}{sort.k === c.id ? (sort.desc ? " ↓" : " ↑") : ""}
              </th>))}</tr>
          </thead>
          <tbody>
            {sorted.slice(pg * pageSize, pg * pageSize + pageSize).map((r, i) => (
              <tr key={rowKey(r, i)} className="hover:bg-slate-50">
                {cols.map((c) => <td key={c.id} className={`td ${c.num ? "num" : ""} ${c.sticky ? "sticky right-0 border-l bg-white" : ""}`}>{c.render ? c.render(r) : String(c.get(r))}</td>)}
              </tr>))}
          </tbody>
          {footer && <tfoot className="sticky bottom-0 font-semibold">{footer}</tfoot>}
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{note}</span>
        {pages > 1 && (
          <span className="inline-flex items-center gap-1">
            <button className="btn !px-2 !py-0.5" disabled={pg === 0} onClick={() => setPage(pg - 1)}>‹</button>
            Trang {pg + 1}/{pages} ({pg * pageSize + 1}–{Math.min(n, pg * pageSize + pageSize)} / {fmt(n, 0)})
            <button className="btn !px-2 !py-0.5" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>›</button>
          </span>
        )}
      </div>
    </>
  );
}
