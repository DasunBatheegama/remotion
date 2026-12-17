/**
 * The graph card from `mathemly-derivative-x2-v2.MP4`: a curve on a dark grid, a marked point,
 * a secant or tangent line through it, and a live badge in the corner.
 *
 * Expressions are evaluated by the small shunting-yard parser below, never by `eval`, so a
 * scene coming from a model (or from a student's prompt) cannot run code in the renderer.
 */
import React from "react";
import { Theme, FONT_FAMILY, MATH_FONT } from "./theme";

export type PlotPoint = { x: number; label?: string; accent?: boolean };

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
  /** Draw the secant through these two x values. */
  secant?: [number, number];
  /** Corner chip, e.g. "secant slope = 4.16". */
  badge?: string;
  /** Rows under the chart, e.g. [["h", "1", "0.5"], ["slope", "5", "4.5"]]. */
  table?: string[][];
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
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * mag;
}

const fmt = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

/**
 * `reveal` (0..1) draws the curve and the lines in, so the card animates rather than
 * appearing all at once.
 */
export const PlotCard: React.FC<{ t: Theme; plot: Plot; width: number; height: number; reveal: number }> = ({
  t,
  plot,
  width,
  height,
  reveal,
}) => {
  const f = React.useMemo(() => compile(plot.fn), [plot.fn]);
  const [x0, x1] = plot.domain ?? [-1, 3.4];

  const samples = React.useMemo(() => {
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= 400; k++) {
      const x = x0 + ((x1 - x0) * k) / 400;
      pts.push({ x, y: f(x) });
    }
    return pts;
  }, [f, x0, x1]);

  const [y0, y1] = React.useMemo((): [number, number] => {
    if (plot.range) return plot.range;
    const ys = samples.map((p) => p.y).filter(Number.isFinite);
    if (!ys.length) return [-1, 1];
    const lo = Math.min(...ys, 0);
    const hi = Math.max(...ys, 0);
    const pad = (hi - lo || 1) * 0.12;
    return [lo - pad, hi + pad];
  }, [plot.range, samples]);

  // Leave room at the top for the badge, which sits over the card like in the reference reel.
  const pad = { l: 64, r: 34, t: plot.badge ? 86 : 34, b: 48 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const sx = (x: number) => pad.l + ((x - x0) / (x1 - x0)) * iw;
  const sy = (y: number) => pad.t + ih - ((y - y0) / (y1 - y0)) * ih;

  const curve = React.useMemo(() => {
    const cut = Math.max(2, Math.round(samples.length * reveal));
    let d = "";
    let pen = false;
    for (let k = 0; k < cut; k++) {
      const p = samples[k];
      if (!Number.isFinite(p.y) || p.y < y0 - (y1 - y0) || p.y > y1 + (y1 - y0)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`;
      pen = true;
    }
    return d;
  // sx/sy are pure functions of the values already listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples, reveal, y0, y1, x0, x1, width, height]);

  const stepX = tickStep(x1 - x0);
  const stepY = tickStep(y1 - y0);
  const xTicks: number[] = [];
  for (let v = Math.ceil(x0 / stepX) * stepX; v <= x1 + 1e-9; v += stepX) xTicks.push(v);
  const yTicks: number[] = [];
  for (let v = Math.ceil(y0 / stepY) * stepY; v <= y1 + 1e-9; v += stepY) yTicks.push(v);

  /** A straight line through (a, f(a)) with the given slope, clipped to the card. */
  const line = (a: number, slope: number) => {
    const ya = f(a);
    if (!Number.isFinite(ya) || !Number.isFinite(slope)) return null;
    const at = (x: number) => ya + slope * (x - a);
    return { x1: sx(x0), y1: sy(at(x0)), x2: sx(x1), y2: sy(at(x1)) };
  };

  const tangent =
    plot.tangentAt === undefined
      ? null
      : line(plot.tangentAt, (f(plot.tangentAt + 1e-4) - f(plot.tangentAt - 1e-4)) / 2e-4);
  const secant =
    plot.secant === undefined
      ? null
      : line(plot.secant[0], (f(plot.secant[1]) - f(plot.secant[0])) / (plot.secant[1] - plot.secant[0]));

  const lineReveal = Math.max(0, Math.min(1, (reveal - 0.45) / 0.45));
  const axisY = y0 <= 0 && y1 >= 0 ? sy(0) : null;
  const axisX = x0 <= 0 && x1 >= 0 ? sx(0) : null;

  return (
    <div style={{ position: "relative", width, height }}>
      <svg width={width} height={height} style={{ display: "block", borderRadius: 28, background: t.board, border: `2px solid ${t.boardLine}`, boxShadow: t.boardShadow }}>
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

        {secant && lineReveal > 0 && (
          <line
            x1={secant.x1} y1={secant.y1}
            x2={secant.x1 + (secant.x2 - secant.x1) * lineReveal}
            y2={secant.y1 + (secant.y2 - secant.y1) * lineReveal}
            stroke={t.brand} strokeWidth={7} strokeLinecap="round" opacity={0.95}
          />
        )}
        {tangent && lineReveal > 0 && (
          <line
            x1={tangent.x1} y1={tangent.y1}
            x2={tangent.x1 + (tangent.x2 - tangent.x1) * lineReveal}
            y2={tangent.y1 + (tangent.y2 - tangent.y1) * lineReveal}
            stroke={t.brand} strokeWidth={7} strokeLinecap="round" opacity={0.95}
          />
        )}

        <path d={curve} fill="none" stroke={t.ink} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />

        {(plot.points ?? []).map((p, i) => {
          const y = f(p.x);
          if (!Number.isFinite(y) || reveal < 0.5) return null;
          return (
            <g key={i} opacity={Math.min(1, (reveal - 0.5) / 0.2)}>
              <circle cx={sx(p.x)} cy={sy(y)} r={11} fill={p.accent ? t.brand : t.ink} stroke={t.board} strokeWidth={4} />
              {p.label && (
                <text x={sx(p.x) + 20} y={sy(y) + 32} fill={p.accent ? t.brandBright : t.ink} fontSize={26} fontWeight={700} fontFamily={FONT_FAMILY}>
                  {p.label}
                </text>
              )}
            </g>
          );
        })}

        {plot.label && (
          // Sits in the upper-right dead space rather than on top of the y axis.
          <text x={pad.l + iw * 0.62} y={pad.t + ih * 0.2} fill={t.ink} fontSize={34} fontWeight={700} fontFamily={MATH_FONT} fontStyle="italic">
            {plot.label}
          </text>
        )}
      </svg>

      {plot.badge && (
        <div
          style={{
            position: "absolute", top: 22, left: 26,
            background: t.brandSoft, border: `2px solid ${t.brandBorder}`, color: t.brandBright,
            borderRadius: 999, padding: "8px 22px", fontSize: 26, fontWeight: 700,
            fontFamily: FONT_FAMILY, opacity: Math.min(1, reveal * 2),
          }}
        >
          {plot.badge}
        </div>
      )}
    </div>
  );
};

/** The running table under the chart in the reference reel ("h / slope"). */
export const PlotTable: React.FC<{ t: Theme; rows: string[][]; reveal: number }> = ({ t, rows, reveal }) => {
  const cols = Math.max(...rows.map((r) => r.length));
  // Never show the bare label column on its own - an empty box reads as a bug, not as suspense.
  const shown = Math.min(cols, Math.max(2, Math.round(cols * reveal)));
  return (
    <div
      style={{
        background: t.board,
        border: `2px solid ${t.boardLine}`,
        borderRadius: 24,
        padding: "20px 28px",
        marginTop: 22,
        opacity: Math.min(1, reveal * 6),
      }}
    >
      {rows.map((row, r) => (
        <div key={r} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0" }}>
          {row.slice(0, shown).map((cell, c) => (
            <div
              key={c}
              style={{
                minWidth: c === 0 ? 120 : 96,
                fontSize: c === 0 ? 30 : 34,
                fontWeight: c === 0 ? 600 : 700,
                color: c === 0 ? t.inkSoft : r === rows.length - 1 ? t.brandBright : t.ink,
                fontFamily: c === 0 ? FONT_FAMILY : MATH_FONT,
                textAlign: c === 0 ? "left" : "center",
              }}
            >
              {cell}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
