"use client";

import type { LayoutSegment } from "@/lib/layout";
import { CopyButton } from "./ui";

/** Raw SCALE bytes of an extrinsic, plus an exact field-by-field breakdown when available. */
export function RawLayout({ rawHex, layout }: { rawHex: string; layout: LayoutSegment[] | null }) {
  const total = (rawHex.length - 2) / 2;
  return (
    <div className="space-y-4">
      <div>
        <p className="label mb-1">
          Encoded extrinsic · {total.toLocaleString("en-US")} bytes
          <CopyButton text={rawHex} />
        </p>
        <div className="hash text-xs bg-[var(--bg-primary)] rounded-md p-3 max-h-40 overflow-y-auto">{rawHex}</div>
      </div>
      {layout ? (
        <div className="overflow-x-auto -mx-2">
          <table>
            <thead>
              <tr>
                <th className="num">Offset</th>
                <th className="num">Size</th>
                <th>Field</th>
                <th>Bytes</th>
                <th>Meaning</th>
              </tr>
            </thead>
            <tbody>
              {layout.map((seg) => (
                <tr key={seg.offset}>
                  <td className="num mono text-xs">{seg.offset}</td>
                  <td className="num">{seg.length} B</td>
                  <td>{seg.label}</td>
                  <td className="hash text-xs" title={seg.hex}>
                    {seg.hex.length > 30 ? `${seg.hex.slice(0, 16)}…${seg.hex.slice(-8)}` : seg.hex}
                  </td>
                  <td className="text-muted text-xs whitespace-normal break-all">{seg.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-muted text-xs mt-2 px-2">
            The fields above re-assemble to exactly the {total} encoded bytes (SCALE encoding, no field names on chain).
          </p>
        </div>
      ) : (
        <p className="text-muted text-sm">A field-by-field breakdown is not available for this extrinsic format.</p>
      )}
    </div>
  );
}
