"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { edgeCard, nodeCard } from "@/app/graph/actions";
import { NODE_TYPE_LABEL, NODE_TYPE_TOKEN } from "./tokens";
import { NODE_TYPES, type GraphEdge, type GraphNode, type NodeType, type Rel } from "@/lib/kg/types";

/**
 * The graph, on one canvas, laid out by d3-force. The server decides which nodes and edges are in
 * view (`getGraphSlice`); this island only positions them, paints them and handles the pointer.
 *
 * Three things are worth knowing before changing it:
 *
 * - **The layout is computed once, around the origin, and then never re-fitted.** 300 ticks run
 *   synchronously before the first paint, so there is no opening scramble; resizing the box only
 *   changes the view transform, not the positions. Under `prefers-reduced-motion` the simulation
 *   is ticked to its `alphaMin` instead and never animates, dragging included.
 * - **The view is one transform**, `screen = (fit(p))·k + t`, applied with `ctx.setTransform` —
 *   never a CSS transform. The hover card is a positioned sibling of the canvas, and a transform
 *   anywhere near it would make a stacking context and clip or move it (the same trap `.tip`
 *   documents in globals.css).
 * - **The hover card is server-rendered JSX**, fetched by a server action 200 ms into a hover and
 *   cached by id (`src/app/graph/actions.ts`). Node descriptions and mention quotes are markdown,
 *   so they are rendered where the renderer already lives instead of crossing to the client.
 *
 * Colours are the `--kg-*` tokens, read from the document once at mount. See
 * docs/lab/06-knowledge-graphs.md ("Reading the graph").
 */

const MIN_K = 0.2;
const MAX_K = 6;
const PRETICKS = 300;
const NODE_HIT = 12; // CSS px: the radius simulation.find() searches
const EDGE_HIT = 4; // CSS px: how near a segment a click counts, when no node is under the cursor
const PAD = 24; // CSS px between the layout's bounding box and the canvas edge at k = 1
const MAX_FIT = 1.5; // don't blow a three-node ego graph up to fill the box
const LABEL_ZOOM = 1.6; // at this zoom every node gets a label, whatever its degree
const DIM = 0.18; // non-neighbours, once something is selected
const HOVER_MS = 200; // hover this long and the card is fetched
const MAX_R = 22;
const LABEL_CHARS = 28; // a few project names are a whole sentence; the card has the full one
const MAX_EDGE_W = 6;
/** Edges the build makes from config rather than from a session's prose: drawn dashed. */
const DASHED: readonly Rel[] = ["SIBLING_OF", "FORK_OF"];

interface SimNode extends SimulationNodeDatum {
  id: number;
  type: NodeType;
  name: string;
  /** `name`, shortened for the canvas — the hover card carries the whole thing. */
  label: string;
  projectId: number | null;
  mentionCount: number;
  /** Degree *within this slice* — what the reader can actually see, and what sizes the charge. */
  deg: number;
  r: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  id: number;
  rel: Rel;
  weight: number;
  dashed: boolean;
  w: number;
}

interface View {
  k: number;
  tx: number;
  ty: number;
}

interface Fit {
  s: number;
  ox: number;
  oy: number;
}

type Pick = { kind: "node" | "edge"; id: number };

interface Palette {
  page: string;
  ink: string;
  ink2: string;
  ink3: string;
  hairline: string;
  font: string;
  /** One resolved colour per node type, from the `--kg-*` tokens. */
  type: Record<NodeType, string>;
}

const HOME: View = { k: 1, tx: 0, ty: 0 };
const IDENTITY: Fit = { s: 1, ox: 0, oy: 0 };

const cardKey = (p: Pick) => `${p.kind === "node" ? "n" : "e"}:${p.id}`;

/** "Is this hydrated?", without a setState in an effect: false on the server, true once mounted. */
const NEVER_CHANGES = () => () => {};

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim() || "#888";
  const type = {} as Record<NodeType, string>;
  for (const t of NODE_TYPES) type[t] = token(NODE_TYPE_TOKEN[t]);
  return {
    page: token("--page"),
    ink: token("--ink"),
    ink2: token("--ink-2"),
    ink3: token("--ink-3"),
    hairline: token("--hairline"),
    font: getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
    type,
  };
}

/** Distance from (px, py) to the segment (ax, ay)–(bx, by). */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function GraphView({
  nodes,
  edges,
  focusId,
  height,
  labelMin = 6,
  projectNames,
  label = "Knowledge graph",
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focusId?: number;
  height: number;
  /** Label a node whose in-view degree reaches this, whatever the zoom. */
  labelMin?: number;
  /** `projects.id` → name, so a hover shows the home project before the card arrives. */
  projectNames?: Record<number, string>;
  label?: string;
}) {
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const size = useRef<{ w: number; h: number } | null>(null);
  const view = useRef<View>(HOME);
  const fit = useRef<Fit>(IDENTITY);
  const pal = useRef<Palette | null>(null);
  const frame = useRef(0);
  const animate = useRef(true);
  /** The pointer press in flight: a node drag when `node` is set, a pan otherwise, and a click
   * (select) if it is released before it moves far enough to be either. */
  const press = useRef<{
    node: SimNode | null;
    pick: Pick | null;
    x: number;
    y: number;
    tx: number;
    ty: number;
    /** node position − pointer position at press, so grabbing a node off-centre doesn't snap it. */
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);
  const hoverRef = useRef<Pick | null>(null);
  const selectedRef = useRef<Pick | null>(null);

  // The canvas is only rendered once the island has mounted: without JavaScript (and before
  // hydration) the box would be an empty rectangle, so the page's table/chips are the fallback.
  const ready = useSyncExternalStore(
    NEVER_CHANGES,
    () => true,
    () => false
  );
  const [hover, setHover] = useState<{ pick: Pick; sx: number; sy: number; w: number; h: number } | null>(null);
  const [selected, setSelected] = useState<Pick | null>(null);
  const [grabbing, setGrabbing] = useState(false);

  // Server-rendered cards, kept by id so a second hover costs nothing. They are state, not a ref:
  // a fetched card has to reach the next render, and refs must not be read there.
  const [cards, setCards] = useState<ReadonlyMap<string, ReactNode>>(() => new Map());
  const inflight = useRef(new Set<string>());

  const graph = useMemo(() => {
    const byId = new Map<number, SimNode>();
    const simNodes: SimNode[] = nodes.map((n) => ({
      id: n.id,
      type: n.type,
      name: n.name,
      label: n.name.length > LABEL_CHARS ? `${n.name.slice(0, LABEL_CHARS - 1).trimEnd()}…` : n.name,
      projectId: n.projectId,
      mentionCount: n.mentionCount,
      deg: 0,
      r: 0,
    }));
    for (const n of simNodes) byId.set(n.id, n);

    const simLinks: SimLink[] = [];
    const neighbours = new Map<number, Set<number>>();
    const touching = new Map<number, Set<number>>(); // node id → edge ids
    for (const e of edges) {
      const s = byId.get(e.src);
      const t = byId.get(e.dst);
      if (!s || !t || s === t) continue;
      s.deg++;
      t.deg++;
      simLinks.push({
        id: e.id,
        source: s,
        target: t,
        rel: e.rel,
        weight: e.weight,
        dashed: DASHED.includes(e.rel),
        w: Math.min(MAX_EDGE_W, 0.6 + 1.2 * Math.log2(1 + e.weight)),
      });
      for (const [a, b] of [
        [e.src, e.dst],
        [e.dst, e.src],
      ]) {
        (neighbours.get(a) ?? neighbours.set(a, new Set()).get(a)!).add(b);
        (touching.get(a) ?? touching.set(a, new Set()).get(a)!).add(e.id);
      }
    }
    for (const n of simNodes) {
      n.r = Math.min(MAX_R, 4 + 2 * Math.log2(1 + n.mentionCount)) + (n.type === "Project" ? 2 : 0);
    }
    return { simNodes, simLinks, byId, neighbours, touching };
  }, [nodes, edges]);

  const computeFit = useCallback(() => {
    const sz = size.current;
    if (!sz || !graph.simNodes.length) return;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const n of graph.simNodes) {
      x0 = Math.min(x0, (n.x ?? 0) - n.r);
      x1 = Math.max(x1, (n.x ?? 0) + n.r);
      y0 = Math.min(y0, (n.y ?? 0) - n.r);
      y1 = Math.max(y1, (n.y ?? 0) + n.r);
    }
    const bw = Math.max(1e-6, x1 - x0);
    const bh = Math.max(1e-6, y1 - y0);
    const s = Math.min((sz.w - 2 * PAD) / bw, (sz.h - 2 * PAD) / bh, MAX_FIT);
    fit.current = { s, ox: (sz.w - bw * s) / 2 - x0 * s, oy: (sz.h - bh * s) / 2 - y0 * s };
  }, [graph]);

  const toScreen = useCallback((x: number, y: number): [number, number] => {
    const f = fit.current;
    const v = view.current;
    return [(f.ox + x * f.s) * v.k + v.tx, (f.oy + y * f.s) * v.k + v.ty];
  }, []);

  const toSim = useCallback((sx: number, sy: number): [number, number] => {
    const f = fit.current;
    const v = view.current;
    return [((sx - v.tx) / v.k - f.ox) / f.s, ((sy - v.ty) / v.k - f.oy) / f.s];
  }, []);

  // --- painting ---------------------------------------------------------------------------------

  const draw = useCallback(() => {
    frame.current = 0;
    const canvas = canvasRef.current;
    const p = pal.current;
    const sz = size.current;
    if (!canvas || !p || !sz) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const f = fit.current;
    const v = view.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const active = selectedRef.current ?? hoverRef.current;
    const lit =
      active?.kind === "node"
        ? { node: active.id, near: graph.neighbours.get(active.id) ?? new Set<number>(), edges: graph.touching.get(active.id) ?? new Set<number>() }
        : null;
    const litEdge = active?.kind === "edge" ? active.id : null;

    // Everything is drawn in simulation coordinates; `px` is one CSS pixel in those units, so a
    // hairline stays a hairline at every zoom.
    const scale = dpr * v.k * f.s;
    ctx.setTransform(scale, 0, 0, scale, dpr * (f.ox * v.k + v.tx), dpr * (f.oy * v.k + v.ty));
    const px = 1 / (v.k * f.s);
    // Radii and stroke widths are simulation units — the same units `forceCollide` spaces nodes
    // in, so at k = 1 what you see is what the layout arranged. Past 2× they stop growing with the
    // zoom (`grow` shrinks them back), or a zoomed-in hub fills the box and its edges turn into
    // bands. Positions keep scaling: zooming in separates the crowd, it doesn't inflate it.
    const grow = Math.min(v.k, 2) / v.k;

    ctx.lineCap = "round";
    for (const l of graph.simLinks) {
      const s = l.source as SimNode;
      const t = l.target as SimNode;
      const on = litEdge === l.id || (lit ? lit.edges.has(l.id) : false);
      const dim = (lit !== null || litEdge !== null) && !on;
      ctx.globalAlpha = dim ? DIM : 1;
      ctx.strokeStyle = on ? p.ink3 : p.hairline;
      ctx.lineWidth = Math.max(l.w * grow, 0.5 * px) * (on ? 1.4 : 1);
      ctx.setLineDash(l.dashed ? [4 * px, 3 * px] : []);
      ctx.beginPath();
      ctx.moveTo(s.x ?? 0, s.y ?? 0);
      ctx.lineTo(t.x ?? 0, t.y ?? 0);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = p.page; // a page-coloured rim keeps overlapping nodes apart
    for (const n of graph.simNodes) {
      const on = !lit || n.id === lit.node || lit.near.has(n.id);
      ctx.globalAlpha = on ? 1 : DIM;
      ctx.fillStyle = p.type[n.type];
      ctx.beginPath();
      ctx.arc(n.x ?? 0, n.y ?? 0, n.r * grow, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const ring = (id: number | undefined, color: string, width: number, gap: number) => {
      if (id === undefined) return;
      const n = graph.byId.get(id);
      if (!n) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width * px;
      ctx.beginPath();
      ctx.arc(n.x ?? 0, n.y ?? 0, n.r * grow + gap * px, 0, Math.PI * 2);
      ctx.stroke();
    };
    ring(focusId, p.ink3, 1.2, 4);
    if (hoverRef.current?.kind === "node") ring(hoverRef.current.id, p.ink, 1.5, 3);
    if (selectedRef.current?.kind === "node") ring(selectedRef.current.id, p.ink, 2, 3);

    // Labels last, in screen space so they keep their size, each on a halo of the page colour.
    // Busiest nodes first; a label that would collide with one already placed is left out.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `500 11px ${p.font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const everyone = v.k >= LABEL_ZOOM;
    const placed: [number, number, number, number][] = [];
    const ordered = [...graph.simNodes].sort((a, b) => b.deg - a.deg);
    for (const n of ordered) {
      const always =
        n.id === focusId || n.id === hoverRef.current?.id || n.id === selectedRef.current?.id || (lit ? n.id === lit.node : false);
      if (!always && !everyone && n.deg < labelMin) continue;
      if (lit && !always && !lit.near.has(n.id)) continue;
      const [sx, sy] = toScreen(n.x ?? 0, n.y ?? 0);
      const w = ctx.measureText(n.label).width + 6;
      if (sx < -w || sx > sz.w + w || sy < -20 || sy > sz.h + 20) continue;
      const top = sy + n.r * grow * v.k * f.s + 9;
      const box: [number, number, number, number] = [sx - w / 2, top - 8, sx + w / 2, top + 8];
      if (!always && placed.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) continue;
      placed.push(box);
      ctx.strokeStyle = p.page;
      ctx.lineWidth = 3;
      ctx.strokeText(n.label, sx, top);
      ctx.fillStyle = always ? p.ink : p.ink2;
      ctx.fillText(n.label, sx, top);
    }
  }, [focusId, graph, labelMin, toScreen]);

  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  // --- the simulation ---------------------------------------------------------------------------

  useEffect(() => {
    if (!ready || !graph.simNodes.length) return;
    animate.current = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sim = forceSimulation<SimNode>(graph.simNodes)
      .force(
        "link",
        forceLink<SimNode, SimLink>(graph.simLinks)
          .id((d) => d.id)
          .distance((l) => 40 + 20 / Math.log2(2 + l.weight))
      )
      .force("charge", forceManyBody<SimNode>().strength((d) => -40 * (1 + Math.log2(1 + d.deg))))
      .force("collide", forceCollide<SimNode>((d) => d.r + 2))
      .force("center", forceCenter(0, 0))
      .force("x", forceX(0).strength(0.02))
      .force("y", forceY(0).strength(0.02))
      .stop();
    for (let i = 0; i < PRETICKS; i++) sim.tick();
    if (!animate.current) {
      for (let i = 0; i < PRETICKS && sim.alpha() > sim.alphaMin(); i++) sim.tick();
    } else {
      sim.on("tick", schedule);
    }
    simRef.current = sim;
    computeFit();
    schedule();
    return () => {
      sim.on("tick", null);
      sim.stop();
      simRef.current = null;
    };
  }, [computeFit, graph, ready, schedule]);

  // Colours: read the tokens once the island is in the document.
  useEffect(() => {
    if (!ready) return;
    pal.current = readPalette();
    schedule();
  }, [ready, schedule]);

  // Size the canvas to its box × devicePixelRatio, and re-fit the (unchanged) layout into it.
  useEffect(() => {
    if (!ready) return;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height: h } = entry.contentRect;
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: width, h };
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      computeFit();
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [computeFit, draw, ready]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // --- the cards ---------------------------------------------------------------------------------

  const loadCard = useCallback((p: Pick) => {
    const key = cardKey(p);
    if (inflight.current.has(key)) return;
    inflight.current.add(key);
    const request = p.kind === "node" ? nodeCard(p.id) : edgeCard(p.id);
    request
      .then((content) => setCards((prev) => new Map(prev).set(key, content)))
      .catch(() => {
        // Leave the immediate summary in place; the next hover retries.
      })
      .finally(() => inflight.current.delete(key));
  }, []);

  useEffect(() => {
    if (!hover || cards.has(cardKey(hover.pick))) return;
    const t = window.setTimeout(() => loadCard(hover.pick), HOVER_MS);
    return () => window.clearTimeout(t);
  }, [cards, hover, loadCard]);

  useEffect(() => {
    if (selected && !cards.has(cardKey(selected))) loadCard(selected);
  }, [cards, selected, loadCard]);

  // --- the pointer --------------------------------------------------------------------------------

  const pickAt = useCallback(
    (mx: number, my: number): Pick | null => {
      const sim = simRef.current;
      if (!sim) return null;
      const [x, y] = toSim(mx, my);
      const k = view.current.k * fit.current.s;
      const node = sim.find(x, y, NODE_HIT / k);
      if (node) return { kind: "node", id: node.id };
      let best: SimLink | null = null;
      let bestD = EDGE_HIT / k;
      for (const l of graph.simLinks) {
        const s = l.source as SimNode;
        const t = l.target as SimNode;
        const d = segmentDistance(x, y, s.x ?? 0, s.y ?? 0, t.x ?? 0, t.y ?? 0);
        if (d < bestD) {
          bestD = d;
          best = l;
        }
      }
      return best ? { kind: "edge", id: best.id } : null;
    },
    [graph, toSim]
  );

  const setHovered = useCallback(
    (p: Pick | null, mx?: number, my?: number) => {
      const was = hoverRef.current;
      if (was?.kind === p?.kind && was?.id === p?.id) return;
      hoverRef.current = p;
      if (!p) setHover(null);
      else {
        const sz = size.current ?? { w: 0, h: 0 };
        let sx = mx ?? 0;
        let sy = my ?? 0;
        if (p.kind === "node") {
          const n = graph.byId.get(p.id);
          if (n) [sx, sy] = toScreen(n.x ?? 0, n.y ?? 0);
        }
        setHover({ pick: p, sx, sy, w: sz.w, h: sz.h });
      }
      schedule();
    },
    [graph, schedule, toScreen]
  );

  const select = useCallback(
    (p: Pick | null) => {
      selectedRef.current = p;
      setSelected(p);
      schedule();
    },
    [schedule]
  );

  const zoomAbout = useCallback(
    (mx: number, my: number, factor: number) => {
      const v = view.current;
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
      const f = k / v.k;
      view.current = { k, tx: mx - (mx - v.tx) * f, ty: my - (my - v.ty) * f };
      setHovered(null);
      schedule();
    },
    [schedule, setHovered]
  );

  const reset = useCallback(() => {
    view.current = HOME;
    setHovered(null);
    select(null);
    schedule();
  }, [schedule, select, setHovered]);

  // React attaches wheel handlers as passive, so this one is added by hand to stop the page
  // scrolling while you zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!ready || !canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1; // lines, pages → pixels
      zoomAbout(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * unit * 0.0015));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [ready, zoomAbout]);

  const local = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [mx, my] = local(e);
    const pick = pickAt(mx, my);
    const node = pick?.kind === "node" ? (graph.byId.get(pick.id) ?? null) : null;
    const [sx, sy] = toSim(mx, my);
    press.current = {
      node,
      pick,
      x: e.clientX,
      y: e.clientY,
      tx: view.current.tx,
      ty: view.current.ty,
      ox: (node?.x ?? 0) - sx,
      oy: (node?.y ?? 0) - sy,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = press.current;
    if (!d) {
      const [mx, my] = local(e);
      setHovered(pickAt(mx, my), mx, my);
      return;
    }
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
    if (!d.moved) {
      if (dx * dx + dy * dy <= 9) return; // still a click, not a drag
      d.moved = true;
      setGrabbing(true);
      setHovered(null);
      if (d.node && animate.current) simRef.current?.alphaTarget(0.3).restart();
    }
    if (d.node) {
      const [mx, my] = local(e);
      const [sx, sy] = toSim(mx, my);
      d.node.fx = sx + d.ox;
      d.node.fy = sy + d.oy;
      if (!animate.current) {
        simRef.current?.tick();
        schedule();
      }
      return;
    }
    view.current = { ...view.current, tx: d.tx + dx, ty: d.ty + dy };
    schedule();
  };

  const endPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = press.current;
    press.current = null;
    setGrabbing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d) return;
    if (d.node && d.moved) {
      d.node.fx = null;
      d.node.fy = null;
      simRef.current?.alphaTarget(0);
      return;
    }
    if (!d.moved) select(d.pick); // a press that never moved is a click, whatever it landed on
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const [mx, my] = local(e);
    const p = pickAt(mx, my);
    if (p?.kind === "node") router.push(`/graph?focus=${p.id}&depth=2`);
    else reset();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const sz = size.current;
    if (!sz) return;
    const step = 48;
    const move = (dx: number, dy: number) => {
      view.current = { ...view.current, tx: view.current.tx + dx, ty: view.current.ty + dy };
      schedule();
    };
    if (e.key === "+" || e.key === "=") zoomAbout(sz.w / 2, sz.h / 2, 1.4);
    else if (e.key === "-" || e.key === "_") zoomAbout(sz.w / 2, sz.h / 2, 1 / 1.4);
    else if (e.key === "0") reset();
    else if (e.key === "Escape") select(null);
    else if (e.key === "ArrowLeft") move(step, 0);
    else if (e.key === "ArrowRight") move(-step, 0);
    else if (e.key === "ArrowUp") move(0, step);
    else if (e.key === "ArrowDown") move(0, -step);
    else return;
    e.preventDefault();
  };

  // --- render ---------------------------------------------------------------------------------

  const hoveredNode = hover?.pick.kind === "node" ? graph.byId.get(hover.pick.id) : undefined;
  const selectedNode = selected?.kind === "node" ? graph.byId.get(selected.id) : undefined;
  // Hovering what is already selected would put the same card on screen twice.
  const showHover = hover && !(selected && selected.kind === hover.pick.kind && selected.id === hover.pick.id) ? hover : null;
  const hoverCard = showHover ? cards.get(cardKey(showHover.pick)) : undefined;
  const selectedCard = selected ? cards.get(cardKey(selected)) : undefined;

  // Beside the pointer, flipped left or up near the right or bottom edge. Never a transform: a
  // transformed ancestor would seal this card's z-index inside a new stacking context.
  const cardStyle: CSSProperties = showHover
    ? {
        ...(showHover.sx > showHover.w - 300
          ? { right: Math.max(8, showHover.w - showHover.sx + 14) }
          : { left: showHover.sx + 14 }),
        ...(showHover.sy > showHover.h - 220
          ? { bottom: Math.max(8, showHover.h - showHover.sy + 14) }
          : { top: showHover.sy + 14 }),
      }
    : {};

  if (!nodes.length) return null;

  if (!ready) {
    return (
      <p className="rounded-xl border border-dashed border-hairline px-4 py-3 text-xs text-ink-3">
        The interactive map needs JavaScript. Everything in it is listed below as text.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
        <span>
          Scroll to zoom · drag the background to pan · drag a node to move it · click a node or an edge for its
          evidence · double-click a node to centre on it
        </span>
        <button
          type="button"
          onClick={reset}
          className="rounded-md border border-hairline px-2 py-0.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          Reset view
        </button>
      </div>

      <div
        ref={wrapRef}
        className="relative overflow-hidden rounded-xl border border-hairline bg-page"
        style={{ height }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onPointerLeave={() => {
            if (!press.current) setHovered(null);
          }}
          onDoubleClick={onDoubleClick}
          onKeyDown={onKeyDown}
          className="absolute inset-0 h-full w-full touch-none outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
          style={{ cursor: grabbing ? "grabbing" : hover ? "pointer" : "grab" }}
        />

        {showHover ? (
          <div
            className="pointer-events-none absolute z-10 w-max max-w-[300px] rounded-md border border-hairline bg-surface-3 px-2.5 py-2 text-xs leading-snug shadow-lg"
            style={cardStyle}
          >
            {hoverCard ?? (
              <div className="flex flex-col gap-1">
                <span className="font-medium text-ink">{hoveredNode ? hoveredNode.name : "Edge"}</span>
                <span className="text-ink-3">
                  {hoveredNode ? (
                    <>
                      {NODE_TYPE_LABEL[hoveredNode.type]}
                      {hoveredNode.projectId && projectNames?.[hoveredNode.projectId]
                        ? ` · ${projectNames[hoveredNode.projectId]}`
                        : ""}
                      {` · ${hoveredNode.mentionCount} mention${hoveredNode.mentionCount === 1 ? "" : "s"}`}
                    </>
                  ) : (
                    "Loading evidence…"
                  )}
                </span>
              </div>
            )}
          </div>
        ) : null}

        {selected ? (
          <div className="absolute right-3 top-3 z-20 flex max-h-[calc(100%-1.5rem)] w-[min(280px,calc(100%-1.5rem))] flex-col gap-2 overflow-y-auto rounded-lg border border-hairline bg-surface-2 p-3 text-xs shadow-lg">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                {selected.kind === "node" ? "Node" : "Edge"}
              </span>
              <button type="button" onClick={() => select(null)} className="shrink-0 text-ink-3 hover:text-ink" aria-label="Clear selection">
                ×
              </button>
            </div>
            {selectedCard ?? (
              <p className="text-ink-2">{selectedNode ? selectedNode.name : "Loading…"}</p>
            )}
            {selected.kind === "node" ? (
              <div className="flex flex-wrap gap-2 border-t border-hairline pt-2">
                <Link href={`/graph/${selected.id}`} className="rounded-md border border-hairline px-2 py-1 text-ink-2 hover:border-accent/40 hover:text-ink">
                  Open node page
                </Link>
                <Link
                  href={`/graph?focus=${selected.id}&depth=2`}
                  className="rounded-md border border-hairline px-2 py-1 text-ink-2 hover:border-accent/40 hover:text-ink"
                >
                  Centre here
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
