/** Halftone graphics drawn on canvas. Decoration only: nearby text always carries the meaning. */
import { useEffect, useRef } from "react";
import { onTheme } from "./theme.tsx";

const BRASS = "#e0a63a";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sizes the canvas for the screen and returns a context that works in CSS pixels. */
function prepare(c: HTMLCanvasElement) {
  const { width, height } = c.getBoundingClientRect();
  const r = Math.min(devicePixelRatio || 1, 2);
  c.width = Math.round(width * r);
  c.height = Math.round(height * r);
  const g = c.getContext("2d")!;
  g.scale(r, r);
  return { g, width, height };
}
const dot = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.moveTo(x + r, y);
  g.arc(x, y, r, 0, Math.PI * 2);
};

/** A field of dots with one payment running through it. It drifts for a few seconds, then rests. */
export function DotField({ className, onNavy }: { className?: string; onNavy?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    let frame = 0;
    let phase = 0;
    const draw = () => {
      const { g, width, height } = prepare(c);
      const cell = height < 100 ? 4 : width < 640 ? 6 : 7;
      const field = new Path2D();
      const stream = new Path2D();
      const put = (p: Path2D, x: number, y: number, r: number) => { p.moveTo(x + r, y); p.arc(x, y, r, 0, Math.PI * 2); };
      for (let x = cell / 2; x < width; x += cell) {
        const top = 0.3 + 0.16 * Math.sin(x * 0.0042 + phase) + 0.08 * Math.sin(x * 0.0105 - phase * 0.7);
        const path = 0.6 + 0.17 * Math.sin(x * 0.0055 + 1.4 - phase);
        for (let y = cell / 2; y < height; y += cell) {
          const n = y / height;
          // Dots shrink away from the centre of the stream, so its edge stays smooth.
          const near = Math.exp(-((((n - path) * height) / (height < 100 ? cell : cell * 1.7)) ** 2));
          if (near > 0.12) { put(stream, x, y, cell * 0.47 * Math.sqrt(near)); continue; }
          const depth = (n - top) / (1 - top);
          if (depth <= 0) continue;
          const band = 0.62 + 0.38 * Math.sin(n * 9 + x * 0.007 + phase * 1.3);
          const r = Math.min(1, depth * 1.35) * band * cell * 0.46;
          if (r > 0.35) put(field, x, y, r);
        }
      }
      g.fillStyle = onNavy ? "rgb(255 255 255 / 0.3)" : getComputedStyle(c).getPropertyValue("--dots");
      g.fill(field);
      g.fillStyle = BRASS;
      g.fill(stream);
    };
    draw();
    if (!still()) {
      const from = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - from) / 4500);
        phase = 1.6 * (1 - (1 - t) ** 3);
        draw();
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    const o = new ResizeObserver(draw);
    o.observe(c);
    const off = onTheme(draw);
    return () => { cancelAnimationFrame(frame); o.disconnect(); off(); };
  }, [onNavy]);
  return <canvas ref={ref} aria-hidden className={className} />;
}

const COLS = 46;
const ROWS = 30;
/** Each picture is drawn in red (white dots) and blue (brass dots), then sampled onto the grid. */
type Paint = (main: (d: string, width?: number) => void, accent: (d: string, width?: number) => void) => void;
const PICTURES: Paint[] = [
  // Signed terms
  (m, a) => { m("M14 3h13l6 6v18H14Z", 1.6); m("M18 10h7M18 14h11", 1.5); a("M18 21.500c2-4 3-4 3.500 0s2 1 3.500-1 2 1 4 .5", 1.6); },
  // Locked funds
  (m, a) => { m("M12 13h22v14H12Z", 0); m("M16.500 13V9.500a6.500 6.500 0 0 1 13 0V13", 2.4); a("M23 18v4", 3.6); },
  // Checked evidence
  (m, a) => { m("M30 13a9.500 9.500 0 1 1-19 0 9.500 9.500 0 0 1 19 0Z", 2.2); m("M28 20.500l7 7", 3.4); a("M16 13l3.500 3.500 6-7", 2.2); },
  // Payment released: a coin with our mark
  (m, a) => { m("M36 15a13 13 0 1 1-26 0 13 13 0 0 1 26 0Z", 1.8); m("M16.500 10h13M16.500 20h13", 2.2); a("M23 13v4", 2.4); },
];
function sample(paint: Paint) {
  const k = 8;
  const c = document.createElement("canvas");
  c.width = COLS * k;
  c.height = ROWS * k;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.scale(k, k);
  g.lineCap = g.lineJoin = "round";
  g.globalCompositeOperation = "source-over";
  const layer = (color: string) => (d: string, width = 1.6) => {
    g.fillStyle = g.strokeStyle = color;
    g.lineWidth = width;
    if (width) g.stroke(new Path2D(d));
    else g.fill(new Path2D(d));
  };
  paint(layer("#f00"), layer("#00f"));
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const out = new Float32Array(COLS * ROWS * 2);
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      const o = (Math.floor(y / k) * COLS + Math.floor(x / k)) * 2;
      out[o] = out[o]! + px[i]! / 255 / (k * k);
      out[o + 1] = out[o + 1]! + px[i + 2]! / 255 / (k * k);
    }
  return out;
}

/** One dot-matrix picture per step. Dots grow and shrink from one picture to the next. */
export function DotPicture({ index, className }: { index: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = useRef<Float32Array | null>(null);
  useEffect(() => {
    const c = ref.current!;
    const to = sample(PICTURES[index]!);
    const from = shown.current ?? new Float32Array(to.length);
    let frame = 0;
    const draw = (t: number) => {
      const { g, width, height } = prepare(c);
      const cell = Math.min(width / COLS, height / ROWS);
      const [left, top] = [(width - cell * COLS) / 2, (height - cell * ROWS) / 2];
      const now = to.map((v, i) => from[i]! + (v - from[i]!) * t);
      shown.current = now;
      for (const [offset, color, floor] of [[-1, "rgb(255 255 255 / 0.16)", 0], [0, "#fff", 0.12], [1, BRASS, 0.12]] as const) {
        g.beginPath();
        for (let i = 0; i < COLS * ROWS; i++) {
          const x = left + (i % COLS + 0.5) * cell;
          const y = top + (Math.floor(i / COLS) + 0.5) * cell;
          const v = offset < 0 ? 0 : now[i * 2 + offset]!;
          if (offset < 0) dot(g, x, y, cell * 0.09);
          else if (v > floor) dot(g, x, y, cell * 0.45 * Math.sqrt(Math.min(1, v)));
        }
        g.fillStyle = color;
        g.fill();
      }
    };
    let progress = 1;
    if (still()) draw(1);
    else {
      progress = 0;
      draw(0);
      const start = performance.now();
      const step = (n: number) => {
        const t = Math.min(1, Math.max(0, n - start) / 450);
        progress = 1 - (1 - t) ** 3;
        draw(progress);
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    const o = new ResizeObserver(() => draw(progress));
    o.observe(c);
    return () => { cancelAnimationFrame(frame); o.disconnect(); };
  }, [index]);
  return <canvas ref={ref} aria-hidden className={className} />;
}
