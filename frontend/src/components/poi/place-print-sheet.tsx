"use client";

import { Fragment, useSyncExternalStore } from "react";
import { AREA_LEVEL_LABELS, VERIFICATION_LABELS } from "@bizfinder/shared/constants";
import { formatDate, placePath } from "@bizfinder/shared/format";
import { describeWeek, parseOpeningHours } from "@bizfinder/shared/opening-hours";
import type { PoiDetail } from "@bizfinder/shared/types";
import { SatelliteView } from "@/components/media/satellite-view";
import { PrintDocument } from "@/components/print/print-document";

const noSubscribe = () => () => {};

/**
 * The printed fact sheet of a place (the place page's Print button): its details, opening hours,
 * a satellite view of the spot, and a QR code that opens the live page with directions.
 */
export function PlacePrintSheet({ poi, details }: { poi: PoiDetail; details: [string, string][] }) {
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const week = parseOpeningHours(poi.openingHours);
  const where = [poi.address, poi.area].filter(Boolean).join(", ");
  const areas = [poi.barangay, poi.city, poi.province, poi.region].filter((a): a is NonNullable<typeof a> => !!a);
  return (
    <PrintDocument
      kind="Place fact sheet"
      title={poi.name}
      subtitle={[poi.subcategory?.name ?? poi.category?.name, where].filter(Boolean).join(" · ")}
      details={[
        { label: "Category", value: poi.category?.name ?? "Unclassified" },
        { label: "Record status", value: VERIFICATION_LABELS[poi.verification] },
      ]}
      qr={origin ? { url: `${origin}${placePath(poi)}`, label: "Scan for directions and the latest details" } : undefined}
      footnote={<p>Satellite view © Esri, Maxar, Earthstar Geographics. Details can change: check the QR link before visiting.</p>}
    >
      <div className="print-two">
        <div>
          <h2 className="print-h2">Contact</h2>
          <dl className="print-dl">
            <dt>Phone</dt>
            <dd>{poi.phone ?? "Not listed"}</dd>
            <dt>Website</dt>
            <dd>{poi.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") ?? "Not listed"}</dd>
            <dt>Email</dt>
            <dd>{poi.email ?? "Not listed"}</dd>
          </dl>
          <h2 className="print-h2">Location</h2>
          <dl className="print-dl">
            <dt>Address</dt>
            <dd>{poi.address || "Not recorded yet"}</dd>
            {areas.map((a) => (
              <Fragment key={a.code}>
                <dt>{a.level === "city" ? "City / municipality" : AREA_LEVEL_LABELS[a.level]}</dt>
                <dd>{a.name.replace(/^NCR /, "Metro Manila – ")}</dd>
              </Fragment>
            ))}
            {poi.postcode && (
              <>
                <dt>ZIP code</dt>
                <dd>{poi.postcode}</dd>
              </>
            )}
            <dt>Coordinates</dt>
            <dd>{poi.lat.toFixed(6)}, {poi.lon.toFixed(6)}</dd>
          </dl>
        </div>
        <figure className="print-figure">
          <SatelliteView lat={poi.lat} lon={poi.lon} color={poi.category?.color ?? "#2349d6"} width={242} height={242} />
          <figcaption>The location from above</figcaption>
        </figure>
      </div>

      <h2 className="print-h2">Opening hours</h2>
      {week ? (
        <table className="print-table">
          <tbody>
            {describeWeek(week).map((row) => (
              <tr key={row.days}>
                <td>{row.days}</td>
                <td className="n">{row.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="print-note">{poi.openingHours || "Not listed yet."}</p>
      )}

      {details.length > 0 && (
        <>
          <h2 className="print-h2">Details</h2>
          <dl className="print-dl">
            {details.map(([k, v]) => (
              <Fragment key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </Fragment>
            ))}
          </dl>
        </>
      )}

      <h2 className="print-h2">About this record</h2>
      <dl className="print-dl">
        <dt>Source</dt>
        <dd>{poi.source ? poi.source.name : "BizFinder staff"}{poi.source?.license ? ` · ${poi.source.license}` : ""}</dd>
        {poi.sourceRef && (
          <>
            <dt>Original record</dt>
            <dd>{poi.sourceRef}</dd>
          </>
        )}
        <dt>Added</dt>
        <dd>{formatDate(poi.createdAt)}</dd>
        <dt>Last updated</dt>
        <dd>{formatDate(poi.updatedAt)}</dd>
        <dt>Completeness</dt>
        <dd>{poi.completeness}%</dd>
      </dl>
    </PrintDocument>
  );
}
