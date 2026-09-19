"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { RING, type Swatch } from "@/lib/atlas/palette";

/**
 * The atlas map: every point on one canvas, with no chart library. The server decides what each
 * point looks like (which swatch, dimmed or ringed) and sorts the points into drawing order; this
 * island only paints them and handles the pointer. Hover shows a tooltip, a click opens the item,
 * the wheel zooms about the cursor, a drag pans, and a double-click on empty space resets.
 *
 * The view is one transform, `screen = base(p)·k + t`, applied with ctx.setTransform. It is never a
 * CSS transform: the tooltip is a positioned sibling of the canvas, and a transform nearby would
 * make a stacking context and move or clip it (see `.tip` in globals.css for the same trap).
 * Colours are CSS tokens, read once from the document when the island mounts.
 */

export interface AtlasMapPoint {
  key: string; // `${kind}:${id}`
  x: number; // [0, 1]
  y: number;
  cluster: number;
  title: string;
  sub: string; // the tooltip's second line: kind · project · date
  href: string | null; // where a click goes; null for docs with no page
  fill: number; // index into `swatches`
  dim?: boolean; // drawn at 25 % strength: not a search hit, or outside the focused cluster
  ring?: boolean; // a search hit: ringed in --ink (RING)
}

export interface AtlasMapCluster {
  id: number;
  label: string;
  cx: number;
  cy: number;
  slot: number; // its hue: --series-(slot + 1)
}

interface View {
  k: number;
  tx: number;
  ty: number;
}

interface Resolved {
  page: string;
  ink: string;
  ink2: string;
  ink3: string;
  ring: string;
  swatches: string[];
  font: string;
}

const HOME: View = { k: 1, tx: 0, ty: 0 };
const MIN_K = 0.5;
const MAX_K = 12;
const HIT_PX = 6; // hover picks the nearest point within this many CSS pixels
const PAD = 20; // CSS pixels between the map and the canvas edge at k = 1
const DIM_ALPHA = 0.25;

type Rgb = [number, number, number];

function parseColor(s: string): Rgb | null {
  const hex = s.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
  }
  const rgb = s.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** A position along a ramp of colours, mixed in sRGB between the two nearest stops. */
function rampColor(stops: Rgb[], t: number): string {
  if (!stops.length) return "#888";
  const pos = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  if (i < 0) return `rgb(${stops[0].join(",")})`;
  const f = pos - i;
  const c = stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * f));
  return `rgb(${c.join(",")})`;
}

function resolveColors(swatches: Swatch[]): Resolved {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim() || "#888";
  return {
    page: token("--page"),
    ink: token("--ink"),
    ink2: token("--ink-2"),
    ink3: token("--ink-3"),
    ring: token(RING),
    swatches: swatches.map((s) => {
      if ("token" in s) return token(s.token);
      if ("color" in s) return s.color;
      return rampColor(
        s.ramp.map((name) => parseColor(token(name))).filter((c): c is Rgb => c !== null),
        s.t
      );
    }),
    font: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
  };
}

export function AtlasMap({
  points,
  clusters,
  swatches,
  focusCluster = null,
  label,
}: {
  points: AtlasMapPoint[];
  clusters: AtlasMapCluster[];
  swatches: Swatch[];
  focusCluster?: number | null;
  label: string; // the canvas's accessible name
}) {
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useRef<{ w: number; h: number } | null>(null);
  const view = useRef<View>(HOME);
  const colors = useRef<Resolved | null>(null);
  const frame = useRef(0);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  // The hovered point, where it sits on screen, the canvas size then (to keep the tooltip inside),
  // and the points array it indexes: a hover left over from other data is ignored.
  const [hover, setHover] = useState<{ i: number; sx: number; sy: number; w: number; h: number; of: AtlasMapPoint[] } | null>(
    null
  );
  const hoverRef = useRef<number | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const showLabelsRef = useRef(true);
  const [grabbing, setGrabbing] = useState(false);

  const bounds = useMemo(() => {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    return points.length ? { x0, x1, y0, y1 } : { x0: 0, x1: 1, y0: 0, y1: 1 };
  }, [points]);

  /** base(p) = o + p·s fits the points into the canvas at k = 1, keeping their aspect ratio. */
  const fit = useCallback(() => {
    const sz = size.current ?? { w: 1, h: 1 };
    const bw = Math.max(bounds.x1 - bounds.x0, 1e-6);
    const bh = Math.max(bounds.y1 - bounds.y0, 1e-6);
    const s = Math.max(1e-6, Math.min((sz.w - 2 * PAD) / bw, (sz.h - 2 * PAD) / bh));
    return { s, ox: (sz.w - bw * s) / 2 - bounds.x0 * s, oy: (sz.h - bh * s) / 2 - bounds.y0 * s };
  }, [bounds]);

  const toScreen = useCallback(
    (x: number, y: number): [number, number] => {
      const f = fit();
      const v = view.current;
      return [(f.ox + x * f.s) * v.k + v.tx, (f.oy + y * f.s) * v.k + v.ty];
    },
    [fit]
  );

  const draw = useCallback(() => {
    frame.current = 0;
    const canvas = canvasRef.current;
    const pal = colors.current;
    const sz = size.current;
    if (!canvas || !pal || !sz) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const f = fit();
    const v = view.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Points, in map coordinates: the view is one transform. Sizes are divided by the scale so a
    // point stays a few pixels wide (growing a little as you zoom in) instead of ballooning.
    const scale = dpr * v.k * f.s;
    ctx.setTransform(scale, 0, 0, scale, dpr * (f.ox * v.k + v.tx), dpr * (f.oy * v.k + v.ty));
    const px = 1 / (v.k * f.s); // one CSS pixel, in map units
    const r = (2.6 + 0.9 * Math.log2(Math.max(1, v.k))) * px;
    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = pal.page; // a thin page-coloured edge keeps overlapping points apart
    for (const p of points) {
      ctx.globalAlpha = p.dim ? DIM_ALPHA : 1;
      ctx.fillStyle = pal.swatches[p.fill] ?? pal.ink3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.ring ? r * 1.35 : r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.ring;
    ctx.lineWidth = 2 * px;
    for (const p of points) {
      if (!p.ring) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 1.35 + 2.5 * px, 0, Math.PI * 2);
      ctx.stroke();
    }
    const h = hoverRef.current;
    if (h !== null && points[h]) {
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      ctx.arc(points[h].x, points[h].y, (points[h].ring ? r * 1.35 : r) + 3 * px, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cluster labels last, in screen space so they keep their size, each on a halo of the page
    // colour. Largest cluster first; a label that would overlap one already placed tries a line
    // below, then above, and is otherwise left out until you zoom in.
    if (!showLabelsRef.current) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `600 12px ${pal.font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const placed: [number, number, number, number][] = [];
    const ordered = [...clusters].sort((a, b) => Number(b.id === focusCluster) - Number(a.id === focusCluster) || a.id - b.id);
    for (const c of ordered) {
      const [sx, sy] = [(f.ox + c.cx * f.s) * v.k + v.tx, (f.oy + c.cy * f.s) * v.k + v.ty];
      const w = ctx.measureText(c.label).width + 8;
      if (sx < -w || sx > sz.w + w || sy < -20 || sy > sz.h + 20) continue;
      const x = Math.min(Math.max(sx, w / 2 + 4), sz.w - w / 2 - 4);
      for (const dy of [0, 16, -16]) {
        const box: [number, number, number, number] = [x - w / 2, sy + dy - 9, x + w / 2, sy + dy + 9];
        if (placed.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) continue;
        placed.push(box);
        ctx.strokeStyle = pal.page;
        ctx.lineWidth = 4;
        ctx.strokeText(c.label, x, sy + dy);
        ctx.fillStyle = focusCluster === null || c.id === focusCluster ? pal.ink2 : pal.ink3;
        ctx.fillText(c.label, x, sy + dy);
        break;
      }
    }
  }, [clusters, fit, focusCluster, points]);

  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  // Colours: read the tokens once the island is in the document (and again if the swatches change).
  useEffect(() => {
    colors.current = resolveColors(swatches);
    schedule();
  }, [swatches, schedule]);

  // New data: forget the hover ring and redraw. (The tooltip notices by itself: see `hovered`.)
  useEffect(() => {
    hoverRef.current = null;
    schedule();
  }, [points, clusters, focusCluster, schedule]);

  // Size the canvas to its box × devicePixelRatio, so it stays sharp on a retina screen.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: width, h: height };
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [draw]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const setHovered = useCallback(
    (i: number | null) => {
      if (hoverRef.current === i) return;
      hoverRef.current = i;
      if (i === null) setHover(null);
      else {
        const [sx, sy] = toScreen(points[i].x, points[i].y);
        const sz = size.current ?? { w: 0, h: 0 };
        setHover({ i, sx, sy, w: sz.w, h: sz.h, of: points });
      }
      schedule();
    },
    [points, schedule, toScreen]
  );

  /** The point nearest (mx, my) within HIT_PX, preferring the one drawn last (on top). */
  const pick = useCallback(
    (mx: number, my: number): number | null => {
      const f = fit();
      const v = view.current;
      let best: number | null = null;
      let bestD = HIT_PX * HIT_PX;
      for (let i = points.length - 1; i >= 0; i--) {
        const sx = (f.ox + points[i].x * f.s) * v.k + v.tx;
        const sy = (f.oy + points[i].y * f.s) * v.k + v.ty;
        const d = (sx - mx) ** 2 + (sy - my) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    },
    [fit, points]
  );

  const zoomAbout = useCallback(
    (mx: number, my: number, factor: number) => {
      const v = view.current;
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
      const f = k / v.k; // keep the map point under (mx, my) where it is
      view.current = { k, tx: mx - (mx - v.tx) * f, ty: my - (my - v.ty) * f };
      setHovered(null);
      schedule();
    },
    [schedule, setHovered]
  );

  const reset = useCallback(() => {
    view.current = HOME;
    setHovered(null);
    schedule();
  }, [schedule, setHovered]);

  // The wheel listener has to be non-passive to stop the page scrolling while you zoom, and
  // React attaches wheel handlers as passive, so it is added by hand.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1; // lines, pages → pixels
      zoomAbout(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * unit * 0.0015));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [zoomAbout]);

  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top] as const;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, tx: view.current.tx, ty: view.current.ty, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (d) {
      const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
      if (!d.moved && dx * dx + dy * dy > 9) {
        d.moved = true;
        setGrabbing(true);
        setHovered(null);
      }
      if (d.moved) {
        view.current = { ...view.current, tx: d.tx + dx, ty: d.ty + dy };
        schedule();
      }
      return;
    }
    const [mx, my] = local(e);
    setHovered(pick(mx, my));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    setGrabbing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d || d.moved) return;
    const [mx, my] = local(e);
    const i = pick(mx, my);
    const href = i === null ? null : points[i].href;
    if (href) router.push(href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const sz = size.current;
    if (!sz) return;
    const step = 48;
    const pan = (dx: number, dy: number) => {
      view.current = { ...view.current, tx: view.current.tx + dx, ty: view.current.ty + dy };
      schedule();
    };
    if (e.key === "+" || e.key === "=") zoomAbout(sz.w / 2, sz.h / 2, 1.4);
    else if (e.key === "-" || e.key === "_") zoomAbout(sz.w / 2, sz.h / 2, 1 / 1.4);
    else if (e.key === "0") reset();
    else if (e.key === "ArrowLeft") pan(step, 0);
    else if (e.key === "ArrowRight") pan(-step, 0);
    else if (e.key === "ArrowUp") pan(0, step);
    else if (e.key === "ArrowDown") pan(0, -step);
    else return;
    e.preventDefault();
  };

  const hovered = hover && hover.of === points ? points[hover.i] : null;
  const hoveredCluster = hovered ? clusters.find((c) => c.id === hovered.cluster) : undefined;
  // Beside the point, flipped to its left or above it near the right or bottom edge.
  const tipStyle: CSSProperties = hover
    ? {
        ...(hover.sx > hover.w - 300 ? { right: hover.w - hover.sx + 12 } : { left: hover.sx + 12 }),
        ...(hover.sy > hover.h - 96 ? { bottom: hover.h - hover.sy + 12 } : { top: hover.sy + 12 }),
      }
    : {};

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
        <span>Scroll to zoom · drag to pan · double-click empty space to reset · click a point to open it</span>
        <div className="flex items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 hover:text-ink-2">
            <input
              type="checkbox"
              checked={showLabels}
              onChange={(e) => {
                showLabelsRef.current = e.target.checked;
                setShowLabels(e.target.checked);
                schedule();
              }}
              className="accent-[var(--accent)]"
            />
            Cluster labels
          </label>
          <button
            type="button"
            onClick={reset}
            className="rounded-md border border-hairline px-2 py-0.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            Reset view
          </button>
        </div>
      </div>
      <div ref={wrapRef} className="relative h-[min(70vh,640px)] min-h-[360px] overflow-hidden rounded-xl border border-hairline bg-page">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            drag.current = null;
            setGrabbing(false);
          }}
          onPointerLeave={() => {
            if (!drag.current) setHovered(null);
          }}
          onDoubleClick={reset}
          onKeyDown={onKeyDown}
          className="absolute inset-0 h-full w-full touch-none outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          style={{ cursor: grabbing ? "grabbing" : hovered?.href ? "pointer" : "grab" }}
        />
        {hovered ? (
          <div
            className="pointer-events-none absolute z-10 w-max max-w-[280px] rounded-md border border-hairline bg-surface-3 px-2.5 py-1.5 text-xs leading-snug shadow-lg"
            style={tipStyle}
          >
            <div className="font-medium text-ink">{hovered.title}</div>
            <div className="mt-0.5 text-ink-3">{hovered.sub}</div>
            {hoveredCluster ? (
              <div className="mt-1 flex items-center gap-1.5 text-ink-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: `var(--series-${hoveredCluster.slot + 1})` }} />
                {hoveredCluster.label}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
