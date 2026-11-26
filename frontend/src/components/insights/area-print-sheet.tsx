"use client";

import { AREA_LEVEL_LABELS } from "@bizfinder/shared/constants";
import { formatDecimal, formatNumber, formatPercent } from "@bizfinder/shared/format";
import type { AreaDetail } from "@bizfinder/shared/types";
import { PrintDocument } from "@/components/print/print-document";
import { COVERAGE_STYLE } from "./insights-explorer";

const display = (name: string) => name.replace(/^NCR /, "Metro Manila – ");

/** The printed profile of an area (the area page's Print button): totals, categories and the areas inside it. */
export function AreaPrintSheet({ area }: { area: AreaDetail }) {
  const kind = area.kind ? area.kind.replace(/^\w/, (c) => c.toUpperCase()) : AREA_LEVEL_LABELS[area.level];
  const parents = [...area.parents].reverse().map((p) => display(p.name)).join(", ");
  const cats = area.categories.filter((c) => c.count > 0);
  const total = cats.reduce((sum, c) => sum + c.count, 0);
  const max = Math.max(1, ...cats.map((c) => c.count));
  const childLabel = area.childLevel === "city" ? "Cities and municipalities" : area.childLevel === "province" ? "Provinces and districts" : "Barangays";
  return (
    <PrintDocument
      kind="Area profile"
      title={display(area.name)}
      subtitle={parents ? `${kind} in ${parents}` : kind}
      details={[
        { label: "Places", value: formatNumber(area.count) },
        { label: "Per 100 km²", value: area.density !== null ? formatDecimal(area.density, 1) : "—" },
        { label: area.rankInParent ? `Rank of ${formatNumber(area.siblings ?? 0)}` : "Rank", value: area.rankInParent ? `#${area.rankInParent}` : "—" },
        { label: "Data coverage", value: COVERAGE_STYLE[area.coverage].label },
      ]}
      footnote={<p>Land area {area.areaKm2 ? `${formatNumber(Math.round(area.areaKm2))} km²` : "not recorded"}. Coverage compares this area with similar areas: it reflects how well places are mapped, not how many establishments exist.</p>}
    >
      <h2 className="print-h2">Places by category</h2>
      <table className="print-table">
        <thead>
          <tr>
            <th>Category</th>
            <th className="n">Places</th>
            <th className="n">Share</th>
            <th style={{ width: "36%" }} />
          </tr>
        </thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c.slug}>
              <td><span className="print-dot" style={{ background: c.color }} />{c.name}</td>
              <td className="n">{formatNumber(c.count)}</td>
              <td className="n">{total ? formatPercent(c.count / total) : "—"}</td>
              <td><div className="print-bar"><i style={{ width: `${(c.count / max) * 100}%`, background: c.color }} /></div></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td className="n">{formatNumber(total)}</td>
            <td className="n">100%</td>
            <td />
          </tr>
        </tfoot>
      </table>

      {area.topSubcategories.length > 0 && (
        <>
          <h2 className="print-h2">Most common kinds of places</h2>
          <div className="print-chips">
            {area.topSubcategories.map((s) => <span key={s.id}>{s.name} · {formatNumber(s.count)}</span>)}
          </div>
        </>
      )}

      {area.children.length > 0 && area.childLevel && (
        <>
          <h2 className="print-h2">{childLabel} ({formatNumber(area.children.length)})</h2>
          <table className="print-table">
            <thead>
              <tr>
                <th>Name</th>
                <th className="n">Places</th>
                {area.childLevel !== "barangay" && <th className="n">Per 100 km²</th>}
                <th>Coverage</th>
              </tr>
            </thead>
            <tbody>
              {area.children.map((c) => (
                <tr key={c.code}>
                  <td>{display(c.name)}</td>
                  <td className="n">{formatNumber(c.count)}</td>
                  {area.childLevel !== "barangay" && <td className="n">{c.density !== null ? formatDecimal(c.density, 1) : "—"}</td>}
                  <td>{COVERAGE_STYLE[c.coverage].label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </PrintDocument>
  );
}
