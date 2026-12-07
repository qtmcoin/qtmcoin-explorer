"use client";

// Minimal SVG charts. Single-series only: the card title names the series,
// so no legend box. Colors come from CSS tokens (--series / --grid / --axis)
// that are defined per theme in globals.css.

import { useEffect, useMemo, useRef, useState } from "react";

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** "Nice" axis ticks from 0 to >= max. */
function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

const M = { top: 12, right: 16, bottom: 28, left: 64 };

export interface LinePoint {
  x: number;
  y: number | null;
}

export function LineChart({
  points,
  height = 220,
  formatX,
  formatY,
  tooltipX = formatX,
  marker,
  ariaLabel,
}: {
  points: LinePoint[];
  height?: number;
  formatX: (x: number) => string;
  formatY: (y: number) => string;
  tooltipX?: (x: number) => string;
  marker?: { x: number; label: string };
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const geo = useMemo(() => {
    const valid = points.filter((p) => p.y !== null) as { x: number; y: number }[];
    if (valid.length === 0 || width === 0) return null;
    const x0 = points[0].x;
    const x1 = points[points.length - 1].x;
    const yTicks = niceTicks(Math.max(...valid.map((p) => p.y)));
    const yMax = yTicks[yTicks.length - 1] || 1;
    const iw = width - M.left - M.right;
    const ih = height - M.top - M.bottom;
    const sx = (x: number) => M.left + (x1 === x0 ? iw / 2 : ((x - x0) / (x1 - x0)) * iw);
    const sy = (y: number) => M.top + ih - (y / yMax) * ih;
    // Break the line at nulls rather than interpolating across gaps.
    let d = "";
    let pen = false;
    for (const p of points) {
      if (p.y === null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`;
      pen = true;
    }
    const xTickCount = Math.max(2, Math.min(6, Math.floor(iw / 110)));
    const xTicks = Array.from({ length: xTickCount }, (_, i) => x0 + ((x1 - x0) * i) / (xTickCount - 1));
    return { sx, sy, d, yTicks, xTicks, iw, ih };
  }, [points, width, height]);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!geo) return;
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    let bestD = Infinity;
    points.forEach((p, i) => {
      const dd = Math.abs(geo.sx(p.x) - px);
      if (dd < bestD && p.y !== null) {
        bestD = dd;
        best = i;
      }
    });
    setHover(best);
  };

  const hp = hover !== null ? points[hover] : null;

  return (
    <figure className="chart" ref={ref} style={{ height }}>
      {geo ? (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {geo.yTicks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={geo.sy(t)} y2={geo.sy(t)} className="grid-line" />
              <text x={M.left - 8} y={geo.sy(t)} dy="0.32em" textAnchor="end" className="axis-text">
                {formatY(t)}
              </text>
            </g>
          ))}
          {geo.xTicks.map((t, i) => (
            <text
              key={i}
              x={geo.sx(t)}
              y={height - 8}
              textAnchor={i === 0 ? "start" : i === geo.xTicks.length - 1 ? "end" : "middle"}
              className="axis-text"
            >
              {formatX(t)}
            </text>
          ))}
          {marker && marker.x >= points[0].x && marker.x <= points[points.length - 1].x && (
            <g>
              <line
                x1={geo.sx(marker.x)}
                x2={geo.sx(marker.x)}
                y1={M.top}
                y2={M.top + geo.ih}
                className="marker-line"
              />
              <text x={geo.sx(marker.x) + 6} y={M.top + 12} className="axis-text">
                {marker.label}
              </text>
            </g>
          )}
          <path d={geo.d} className="series-line" />
          {hp && hp.y !== null && (
            <g pointerEvents="none">
              <line x1={geo.sx(hp.x)} x2={geo.sx(hp.x)} y1={M.top} y2={M.top + geo.ih} className="crosshair" />
              <circle cx={geo.sx(hp.x)} cy={geo.sy(hp.y)} r={4.5} className="series-dot" />
            </g>
          )}
          <rect
            x={M.left}
            y={M.top}
            width={geo.iw}
            height={geo.ih}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      ) : (
        <div className="h-full flex items-center justify-center text-muted text-sm">No data in this range</div>
      )}
      {geo && hp && hp.y !== null && (
        <div
          className="tooltip"
          style={{
            left: Math.min(Math.max(geo.sx(hp.x), 80), width - 80),
            top: Math.max(geo.sy(hp.y) - 12, 0),
          }}
        >
          <div className="text-muted">{tooltipX(hp.x)}</div>
          <div className="font-semibold">{formatY(hp.y)}</div>
        </div>
      )}
    </figure>
  );
}

export interface Bar {
  label: string;
  value: number;
  /** Optional highlight annotation drawn under the bar's label (e.g. "target"). */
  note?: string;
}

export function BarChart({
  bars,
  height = 220,
  formatValue,
  tooltip,
  ariaLabel,
}: {
  bars: Bar[];
  height?: number;
  formatValue: (v: number) => string;
  tooltip: (b: Bar) => string;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...bars.map((b) => b.value));
  const yTicks = niceTicks(max);
  const yMax = yTicks[yTicks.length - 1] || 1;
  const iw = Math.max(0, width - M.left - M.right);
  const ih = height - M.top - M.bottom;
  const slot = bars.length ? iw / bars.length : 0;
  const gap = 2; // surface gap between adjacent bars
  const bw = Math.max(1, slot - gap);
  const sy = (v: number) => M.top + ih - (v / yMax) * ih;
  const r = Math.min(4, bw / 2);
  const labelEvery = Math.max(1, Math.ceil(36 / Math.max(slot, 1)));

  return (
    <figure className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={sy(t)} y2={sy(t)} className="grid-line" />
              <text x={M.left - 8} y={sy(t)} dy="0.32em" textAnchor="end" className="axis-text">
                {formatValue(t)}
              </text>
            </g>
          ))}
          {bars.map((b, i) => {
            const x = M.left + i * slot + gap / 2;
            const y = sy(b.value);
            const h = M.top + ih - y;
            // Rounded data-end (top), square at the baseline.
            const path =
              h <= 0
                ? ""
                : h < r
                  ? `M${x},${y}h${bw}v${h}h${-bw}Z`
                  : `M${x},${M.top + ih}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${M.top + ih}Z`;
            return (
              <g key={i}>
                {path && <path d={path} className={hover === i ? "series-bar hover" : "series-bar"} />}
                {i % labelEvery === 0 && (
                  <text x={x + bw / 2} y={height - 8} textAnchor="middle" className="axis-text">
                    {b.label}
                  </text>
                )}
                {b.note && (
                  <text x={x + bw / 2} y={M.top + 10} textAnchor="middle" className="axis-text strong">
                    {b.note}
                  </text>
                )}
                {/* Hit target: the full slot height, larger than the mark. */}
                <rect
                  x={M.left + i * slot}
                  y={M.top}
                  width={slot}
                  height={ih}
                  fill="transparent"
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(null)}
                />
              </g>
            );
          })}
          <line x1={M.left} x2={width - M.right} y1={M.top + ih} y2={M.top + ih} className="baseline" />
        </svg>
      )}
      {hover !== null && bars[hover] && (
        <div
          className="tooltip"
          style={{
            left: Math.min(Math.max(M.left + hover * slot + slot / 2, 80), width - 80),
            top: Math.max(sy(bars[hover].value) - 12, 0),
          }}
        >
          {tooltip(bars[hover])}
        </div>
      )}
    </figure>
  );
}

/** Accessible table view of a chart's data. */
export function DataTable({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted">Show data table</summary>
      <div className="overflow-x-auto max-h-72 mt-2">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
