/**
 * The graph card from `mathemly-derivative-x2-v2.MP4`: a curve on a dark grid, a marked point,
 * a secant or tangent line through it, and a live badge in the corner.
 *
 * Expressions are evaluated by the small shunting-yard parser below, never by `eval`, so a
 * scene coming from a model (or from a student's prompt) cannot run code in the renderer.
 */
import React from "react";
import { Theme, FONT_FAMILY, MATH_FONT } from "./theme";

export type PlotPoint = {
  x: number;
  label?: string;
  accent?: boolean;
  /** Slide the point from `x` to here across the scene - the moving Q of the reference reel. */
  toX?: number;
};

export type Plot = {
  /** The curve, e.g. "x^2" or "sin(x)". */
  fn: string;
  domain?: [number, number];
  range?: [number, number];
  /** Drawn next to the curve, e.g. "y = x²". */
  label?: string;
  points?: PlotPoint[];
  /** Draw the tangent at this x. */
  tangentAt?: number;
  /** Printed along the straight line once it has settled, e.g. "y = 4x - 4". */
  lineLabel?: string;
  /** Draw the secant through these two x values. */
  secant?: [number, number];
  /** Slide the secant's far point to here across the scene: the h -> 0 move. */
  secantTo?: number;
  /** Once the far point has arrived, settle the secant into the tangent at `secant[0]`. */
  becomesTangent?: boolean;
  /** Dashed rise/run triangle on the secant, labelled with the live numbers. */
  riseRun?: boolean;
  /** Zoom the viewport to this x window while the point slides. */
  zoomTo?: [number, number];
  /** Corner chip. `{slope}`, `{h}`, `{rise}` and `{run}` are replaced with the live values. */
  badge?: string;
  /** Rows under the chart, e.g. [["h", "1", "0.5"], ["slope", "5", "4.5"]]. */
  table?: string[][];
  /** Draw the table's last column as the limit it is heading for, ringed in orange. */
  limitColumn?: boolean;
};

const FUNCS: Record<string, (v: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10,
  floor: Math.floor, ceil: Math.ceil, sign: Math.sign,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const PREC: Record<string, number> = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 3, u: 4 };

type Token = { t: "num"; v: number } | { t: "x" } | { t: "op"; v: string } | { t: "fn"; v: string } | { t: "("; } | { t: ")" };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const s = src.replace(/\s+/g, "").replace(/\\cdot|\\times/g, "*").replace(/[{}]/g, "");
  while (i < s.length) {
    const c = s[i];
    const num = /^[0-9]*\.?[0-9]+/.exec(s.slice(i));
    if (num) {
      out.push({ t: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z]+/.exec(s.slice(i));
    if (word) {
      const w = word[0].toLowerCase();
      i += word[0].length;
      if (FUNCS[w]) out.push({ t: "fn", v: w });
      else if (CONSTS[w] !== undefined) out.push({ t: "num", v: CONSTS[w] });
      else out.push({ t: "x" }); // any other name is the free variable
      continue;
    }
    i++;
    if (c === "(") out.push({ t: "(" });
    else if (c === ")") out.push({ t: ")" });
    else if ("+-*/^".includes(c)) out.push({ t: "op", v: c });
    // anything else is ignored
  }
  // Implicit multiplication: 2x, 3(x+1), x(x-1), )(
  const withMul: Token[] = [];
  for (let k = 0; k < out.length; k++) {
    const prev = withMul[withMul.length - 1];
    const cur = out[k];
    const prevEnds = prev && (prev.t === "num" || prev.t === "x" || prev.t === ")");
    const curStarts = cur.t === "num" || cur.t === "x" || cur.t === "(" || cur.t === "fn";
    if (prevEnds && curStarts) withMul.push({ t: "op", v: "*" });
    withMul.push(cur);
  }
  return withMul;
}

/** Compile `fn` once into a function of x. Returns NaN where the expression is undefined. */
export function compile(src: string): (x: number) => number {
  let rpn: Token[];
  try {
    const tokens = tokenize(src);
    const out: Token[] = [];
    const ops: Token[] = [];
    let prev: Token | null = null;
    for (const tok of tokens) {
      if (tok.t === "num" || tok.t === "x") out.push(tok);
      else if (tok.t === "fn") ops.push(tok);
      else if (tok.t === "(") ops.push(tok);
      else if (tok.t === ")") {
        while (ops.length && ops[ops.length - 1].t !== "(") out.push(ops.pop()!);
        ops.pop();
        if (ops.length && ops[ops.length - 1].t === "fn") out.push(ops.pop()!);
      } else {
        const unary = tok.v === "-" && (prev === null || prev.t === "op" || prev.t === "(");
        const name = unary ? "u" : tok.v;
        while (ops.length) {
          const top = ops[ops.length - 1];
          if (top.t !== "op") break;
          const higher = PREC[top.v] > PREC[name] || (PREC[top.v] === PREC[name] && name !== "^" && name !== "u");
          if (!higher) break;
          out.push(ops.pop()!);
        }
        ops.push({ t: "op", v: name });
      }
      prev = tok;
    }
    while (ops.length) out.push(ops.pop()!);
    rpn = out;
  } catch {
    return () => NaN;
  }

  return (x: number) => {
    const st: number[] = [];
    for (const tok of rpn) {
      if (tok.t === "num") st.push(tok.v);
      else if (tok.t === "x") st.push(x);
      else if (tok.t === "fn") st.push(FUNCS[tok.v](st.pop() ?? NaN));
      else if (tok.t === "op") {
        if (tok.v === "u") st.push(-(st.pop() ?? NaN));
        else {
          const b = st.pop() ?? NaN;
          const a = st.pop() ?? NaN;
          st.push(tok.v === "+" ? a + b : tok.v === "-" ? a - b : tok.v === "*" ? a * b : tok.v === "/" ? a / b : Math.pow(a, b));
        }
      }
    }
    const v = st.pop();
    return typeof v === "number" && Number.isFinite(v) ? v : NaN;
  };
}

/** Nice round step for about `target` gridlines across `span`. */
function tickStep(span: number, target = 6) {
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  let step = (n >= 5 ? 5 : n >= 2 ? 2 : 1) * mag;
  // A zoomed-in window can still land on eleven gridlines; thin them rather than crowd the axis.
  while (span / step > 9) step *= 2;
  return step;
}

const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/**
 * "x^2" -> "x²", "x^{10}" -> "x¹⁰". Labels inside the chart are plain SVG text rather than
 * typeset maths, so a caret would otherwise be drawn as a caret.
 */
const sup = (label: string) =>
  label.replace(/\^\{?(-?[0-9]+)\}?/g, (_m, d: string) =>
    d.replace(/-/g, "⁻").replace(/[0-9]/g, (c) => SUPER[Number(c)]),
  );

const fmt = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

/* --------------------------------------------------------------- animation */

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Smooth both ends: the slide should start and stop gently, as it does in the reference reel. */
const ease = (v: number) => {
  const p = clamp01(v);
  return p * p * (3 - 2 * p);
};
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** The beats of a plot scene, as fractions of its running time. */
const DRAW_TO = 0.3; // the curve draws in
const MOVE_FROM = 0.3; // the point starts sliding and the viewport starts zooming
const MOVE_TO = 0.85; // it arrives
/** After MOVE_TO the secant settles into the tangent and the line label appears. */

/**
 * 2 dp, but a trailing zero only where it carries meaning: 5 stays "5", 4.5 reads "4.50" and
 * 0.01 reads "0.01" - the same convention as the badge in the reference reel.
 */
const num = (v: number, dp = 2) => (Number.isFinite(v) ? v.toFixed(dp).replace(/\.0+$/, "") : "—");

/** Fill `{slope}`, `{h}`, `{rise}`, `{run}` in a badge or a point label with the live values. */
const fill = (tpl: string, vals: Record<string, number>) =>
  tpl.replace(/\{(slope|h|rise|run|x|y)\}/g, (_m, k: string) => num(vals[k]));

/**
 * The graph card.
 *
 * `progress` is 0..1 across the scene, and everything on the card is a function of it: the curve
 * draws itself, the secant's far point slides toward the near one, the viewport zooms in on the
 * point as it does, the badge counts down with the real numbers, and the secant settles into the
 * tangent at the end. That motion IS the explanation - a still graph of the same thing says much
 * less.
 */
export const PlotCard: React.FC<{
  t: Theme;
  plot: Plot;
  width: number;
  height: number;
  /** 0..1 across the scene. */
  progress: number;
}> = ({ t, plot, width, height, progress }) => {
  const f = React.useMemo(() => compile(plot.fn), [plot.fn]);
  const p = clamp01(progress);
  const reveal = clamp01(p / DRAW_TO);
  const move = ease((p - MOVE_FROM) / (MOVE_TO - MOVE_FROM));
  const settle = clamp01((p - MOVE_TO) / (1 - MOVE_TO));

  /* ---- the straight line, and the numbers that follow it ---- */

  const anchor = plot.secant ? plot.secant[0] : plot.tangentAt;
  const farStart = plot.secant?.[1];
  const far = farStart === undefined ? undefined : plot.secantTo === undefined ? farStart : mix(farStart, plot.secantTo, move);
  const deriv = (a: number) => (f(a + 1e-5) - f(a - 1e-5)) / 2e-5;
  const h = anchor !== undefined && far !== undefined ? far - anchor : NaN;
  // Below this gap the secant IS the tangent to the pixel; take the derivative before the
  // difference quotient divides by something near zero.
  const collapsed = !(Math.abs(h) > 1e-3);
  const slope =
    anchor === undefined
      ? NaN
      : far === undefined || collapsed
        ? deriv(anchor)
        : (f(far) - f(anchor)) / (far - anchor);
  const rise = anchor !== undefined && far !== undefined ? f(far) - f(anchor) : NaN;
  const vals: Record<string, number> = {
    slope,
    h,
    run: h,
    rise,
    x: anchor ?? NaN,
    y: anchor === undefined ? NaN : f(anchor),
  };

  /* ---- the viewport, which zooms while the point slides ---- */

  const base = plot.domain ?? [-1, 3.4];
  const x0 = plot.zoomTo ? mix(base[0], plot.zoomTo[0], move) : base[0];
  const x1 = plot.zoomTo ? mix(base[1], plot.zoomTo[1], move) : base[1];

  const samples: { x: number; y: number }[] = [];
  for (let k = 0; k <= 360; k++) {
    const x = x0 + ((x1 - x0) * k) / 360;
    samples.push({ x, y: f(x) });
  }

  const [y0, y1] = ((): [number, number] => {
    if (plot.range) return plot.range;
    const ys = samples.map((s) => s.y).filter(Number.isFinite);
    if (!ys.length) return [-1, 1];
    let lo = Math.min(...ys);
    let hi = Math.max(...ys);
    // While the whole curve is in view, keep the x axis in frame. Once we have zoomed in on a
    // point the axis is far away, and framing the point instead is what makes the zoom read.
    if (x0 <= 0 && x1 >= 0) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    // A marked point must not slide out of frame.
    for (const pt of plot.points ?? []) {
      const px = pt.toX === undefined ? pt.x : mix(pt.x, pt.toX, move);
      if (px < x0 || px > x1) continue;
      const py = f(px);
      if (!Number.isFinite(py)) continue;
      lo = Math.min(lo, py);
      hi = Math.max(hi, py);
    }
    const pad = (hi - lo || 1) * 0.14;
    return [lo - pad, hi + pad];
  })();

  // Leave room at the top for the badge, which sits over the card like in the reference reel.
  const pad = { l: 64, r: 34, t: plot.badge ? 86 : 34, b: 48 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const sx = (x: number) => pad.l + ((x - x0) / (x1 - x0)) * iw;
  const sy = (y: number) => pad.t + ih - ((y - y0) / (y1 - y0)) * ih;

  const cut = Math.max(2, Math.round(samples.length * reveal));
  let curve = "";
  let pen = false;
  for (let k = 0; k < cut; k++) {
    const s = samples[k];
    if (!Number.isFinite(s.y) || s.y < y0 - (y1 - y0) || s.y > y1 + (y1 - y0)) {
      pen = false;
      continue;
    }
    curve += `${pen ? "L" : "M"}${sx(s.x).toFixed(1)},${sy(s.y).toFixed(1)}`;
    pen = true;
  }

  const stepX = tickStep(x1 - x0);
  const stepY = tickStep(y1 - y0);
  const xTicks: number[] = [];
  for (let v = Math.ceil(x0 / stepX) * stepX; v <= x1 + 1e-9; v += stepX) xTicks.push(v);
  const yTicks: number[] = [];
  for (let v = Math.ceil(y0 / stepY) * stepY; v <= y1 + 1e-9; v += stepY) yTicks.push(v);

  /** The secant or tangent, clipped to the viewport. */
  const straight = (() => {
    if (anchor === undefined || !Number.isFinite(slope)) return null;
    const ya = f(anchor);
    if (!Number.isFinite(ya)) return null;
    const at = (x: number) => ya + slope * (x - anchor);
    return { x1: sx(x0), y1: sy(at(x0)), x2: sx(x1), y2: sy(at(x1)) };
  })();
  const lineReveal = clamp01((p - 0.16) / 0.22);
  // The triangle has nothing left to show once the two points have all but met.
  // How far apart the two points are ON SCREEN. Once they are all but touching there is no room
  // for a triangle or for two labels, and the numbers they carry are already in the table.
  const gapPx = anchor !== undefined && far !== undefined ? Math.abs(sx(far) - sx(anchor)) : Infinity;
  const closeFade = clamp01((gapPx - 30) / 70);
  const triangle = plot.riseRun && anchor !== undefined && far !== undefined && closeFade > 0;
  const axisY = y0 <= 0 && y1 >= 0 ? sy(0) : null;
  const axisX = x0 <= 0 && x1 >= 0 ? sx(0) : null;
  const tangentNow = plot.becomesTangent ? settle : 0;
  // Once the view zooms in, the point labels, the triangle labels and the curve all end up in
  // the same square inch. A stroke in the card colour behind the glyphs keeps each readable
  // whatever it lands on.
  const halo = {
    fill: t.inkSoft,
    fontSize: 24,
    fontWeight: 700,
    fontFamily: FONT_FAMILY,
    stroke: t.board,
    strokeWidth: 7,
    paintOrder: "stroke" as const,
    strokeLinejoin: "round" as const,
  };

  /**
   * Park a label on the side asked for, unless it would run off the card - then put it on the
   * other side. Inter at weight 700 averages about 0.56em a glyph, which is close enough to
   * decide a side without measuring text in the DOM.
   */
  const side = (xpx: number, text: string, size: number, prefer: "start" | "end", gap = 18) => {
    const w = text.length * size * 0.56;
    const fitsStart = xpx + gap + w <= pad.l + iw - 6;
    const fitsEnd = xpx - gap - w >= pad.l + 6;
    const start = prefer === "start" ? fitsStart || !fitsEnd : !fitsEnd && fitsStart;
    const textAnchor: "start" | "end" = start ? "start" : "end";
    return { x: start ? xpx + gap : xpx - gap, textAnchor };
  };

  return (
    <div style={{ position: "relative", width, height }}>
      <svg
        width={width}
        height={height}
        style={{ display: "block", borderRadius: 28, background: t.board, border: `2px solid ${t.boardLine}`, boxShadow: t.boardShadow }}
      >
        <defs>
          <clipPath id="plot-frame">
            <rect x={pad.l} y={pad.t} width={iw} height={ih} />
          </clipPath>
        </defs>

        {xTicks.map((v) => (
          <line key={`gx${v}`} x1={sx(v)} y1={pad.t} x2={sx(v)} y2={pad.t + ih} stroke={t.boardLine} strokeWidth={1} />
        ))}
        {yTicks.map((v) => (
          <line key={`gy${v}`} x1={pad.l} y1={sy(v)} x2={pad.l + iw} y2={sy(v)} stroke={t.boardLine} strokeWidth={1} />
        ))}
        {axisY !== null && <line x1={pad.l} y1={axisY} x2={pad.l + iw} y2={axisY} stroke={t.inkMuted} strokeWidth={2} />}
        {axisX !== null && <line x1={axisX} y1={pad.t} x2={axisX} y2={pad.t + ih} stroke={t.inkMuted} strokeWidth={2} />}

        {xTicks.map((v) => (
          <text key={`tx${v}`} x={sx(v)} y={pad.t + ih + 30} fill={t.inkMuted} fontSize={20} fontFamily={FONT_FAMILY} textAnchor="middle">
            {fmt(v)}
          </text>
        ))}
        {yTicks.map((v) => (
          <text key={`ty${v}`} x={pad.l - 14} y={sy(v) + 7} fill={t.inkMuted} fontSize={20} fontFamily={FONT_FAMILY} textAnchor="end">
            {fmt(v)}
          </text>
        ))}

        <g clipPath="url(#plot-frame)">
          {straight && lineReveal > 0 && (
            <line
              x1={straight.x1}
              y1={straight.y1}
              x2={straight.x1 + (straight.x2 - straight.x1) * lineReveal}
              y2={straight.y1 + (straight.y2 - straight.y1) * lineReveal}
              stroke={t.brand}
              strokeWidth={7}
              strokeLinecap="round"
              opacity={0.95}
            />
          )}

          {triangle && lineReveal > 0.6 && anchor !== undefined && far !== undefined && (
            <g opacity={clamp01((lineReveal - 0.6) / 0.4) * closeFade}>
              <path
                d={`M${sx(anchor)},${sy(f(anchor))} L${sx(far)},${sy(f(anchor))} L${sx(far)},${sy(f(far))}`}
                fill="none"
                stroke={t.inkSoft}
                strokeWidth={3}
                strokeDasharray="10 9"
              />
              <text
                x={(sx(anchor) + sx(far)) / 2}
                y={sy(f(anchor)) + 34}
                textAnchor="middle"
                {...halo}
              >
                run = {num(h)}
              </text>
              <text
                {...halo}
                {...side(sx(far), `rise = ${num(rise)}`, 24, "start", 16)}
                y={(sy(f(anchor)) + sy(f(far))) / 2 + 8}
              >
                rise = {num(rise)}
              </text>
            </g>
          )}

          <path d={curve} fill="none" stroke={t.ink} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />

          {(plot.points ?? []).map((pt, i) => {
            const moving = pt.toX !== undefined;
            const px = moving ? mix(pt.x, pt.toX!, move) : pt.x;
            const py = f(px);
            if (!Number.isFinite(py) || reveal < 0.5) return null;
            // The rise/run triangle grows to the RIGHT of the fixed point and below the moving
            // one, so each label is parked on the side the triangle will not reach.
            const text = pt.label ? fill(sup(pt.label), vals) : "";
            return (
              <g key={i} opacity={Math.min(1, (reveal - 0.5) / 0.2)}>
                <circle cx={sx(px)} cy={sy(py)} r={11} fill={pt.accent ? t.brand : t.ink} stroke={t.board} strokeWidth={4} />
                {pt.label && (
                  <text
                    {...halo}
                    {...side(sx(px), text, 26, moving ? "start" : "end")}
                    y={sy(py) + (moving ? -18 : 10)}
                    fill={pt.accent ? t.brandBright : t.ink}
                    fontSize={26}
                    opacity={moving ? closeFade : 1}
                  >
                    {text}
                  </text>
                )}
              </g>
            );
          })}

          {plot.lineLabel && straight && tangentNow > 0 && (
            <text
              x={pad.l + iw - 18}
              y={Math.max(pad.t + 36, Math.min(pad.t + ih - 18, straight.y2 + 44))}
              {...halo}
              fill={t.brandBright}
              fontSize={30}
              textAnchor="end"
              opacity={tangentNow}
            >
              {fill(sup(plot.lineLabel), vals)}
            </text>
          )}
        </g>

        {plot.label && (
          // Sits in the upper-left dead space rather than on top of the curve or the y axis.
          <text
            x={pad.l + iw * 0.14}
            y={pad.t + ih * 0.22}
            {...halo}
            fill={t.ink}
            fontSize={34}
            fontFamily={MATH_FONT}
            fontStyle="italic"
            opacity={clamp01(reveal * 2) * (1 - 0.75 * move * (plot.zoomTo ? 1 : 0))}
          >
            {sup(plot.label)}
          </text>
        )}
      </svg>

      {plot.badge && (
        <div
          style={{
            position: "absolute",
            top: 22,
            left: 26,
            background: t.brandSoft,
            border: `2px solid ${t.brandBorder}`,
            color: t.brandBright,
            borderRadius: 999,
            padding: "8px 22px",
            fontSize: 26,
            fontWeight: 700,
            fontFamily: FONT_FAMILY,
            opacity: Math.min(1, reveal * 2),
            // The chip swells a little as the number lands, so the eye goes back to it.
            transform: `scale(${1 + 0.06 * Math.sin(Math.PI * settle)})`,
            boxShadow: settle > 0 ? `0 0 ${26 * settle}px rgba(255,132,0,${0.35 * settle})` : "none",
          }}
        >
          {fill(plot.badge, vals)}
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ table */

const T_LABEL_W = 132;
const T_CELL_W = 104;
const T_GAP = 12;

/**
 * The running table under the chart ("h / slope"). Columns arrive one at a time as the point
 * slides, and the last one - the limit the numbers are heading for - is ringed in orange.
 */
export const PlotTable: React.FC<{ t: Theme; rows: string[][]; reveal: number; limitColumn?: boolean }> = ({
  t,
  rows,
  reveal,
  limitColumn,
}) => {
  const cols = Math.max(...rows.map((r) => r.length));
  // Never show the bare label column on its own - an empty box reads as a bug, not as suspense.
  const shown = Math.min(cols, Math.max(2, Math.ceil(cols * clamp01(reveal))));
  const ringed = limitColumn === true && shown === cols && cols > 2;
  const ringIn = ringed ? clamp01((reveal - (cols - 1) / cols) * cols) : 0;
  return (
    <div
      style={{
        position: "relative",
        background: t.board,
        border: `2px solid ${t.boardLine}`,
        borderRadius: 24,
        padding: "20px 28px",
        marginTop: 22,
        opacity: Math.min(1, reveal * 6),
      }}
    >
      {rows.map((row, r) => (
        <div key={r} style={{ display: "flex", alignItems: "center", gap: T_GAP, padding: "8px 0" }}>
          {row.slice(0, shown).map((cell, c) => {
            const last = limitColumn === true && c === cols - 1;
            return (
              <div
                key={c}
                style={{
                  width: c === 0 ? T_LABEL_W : T_CELL_W,
                  flexShrink: 0,
                  fontSize: c === 0 ? 30 : 34,
                  fontWeight: c === 0 ? 600 : 700,
                  color: c === 0 ? t.inkSoft : last || r === rows.length - 1 ? t.brandBright : t.ink,
                  fontFamily: c === 0 ? FONT_FAMILY : MATH_FONT,
                  textAlign: c === 0 ? "left" : "center",
                  opacity: c < shown ? 1 : 0,
                }}
              >
                {cell}
              </div>
            );
          })}
        </div>
      ))}
      {ringIn > 0 && (
        <div
          style={{
            position: "absolute",
            left: 28 + T_LABEL_W + T_GAP + (cols - 2) * (T_CELL_W + T_GAP) - 12,
            top: 12,
            width: T_CELL_W + 24,
            bottom: 12,
            border: `3px solid ${t.brandBorder}`,
            borderRadius: 999,
            opacity: ringIn,
            transform: `scale(${0.86 + 0.14 * ringIn})`,
            boxShadow: `0 0 ${30 * ringIn}px rgba(255,132,0,0.3)`,
          }}
        />
      )}
    </div>
  );
};
