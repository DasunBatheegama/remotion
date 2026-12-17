/**
 * A small LaTeX typesetter for the reels.
 *
 * The reference reels render real maths — stacked fractions, raised exponents, `lim` with a
 * subscript under it, radicals — not a single line of plain text. KaTeX would be the obvious
 * choice but pulls in a font package, so this module typesets the subset of LaTeX that a maths
 * tutor actually emits, using flexbox, in the serif stack from `theme.ts`.
 *
 * Supported: \frac \dfrac \tfrac, ^ and _ (grouped or single token), \sqrt and \sqrt[n],
 * \left( \right) with stretched fences, \lim \sum \prod \int with limits above/below,
 * \text \mathrm \operatorname \mathbf, spacing macros, and ~120 symbol and Greek macros.
 * Anything it does not know is printed verbatim rather than dropped, so a video never
 * silently loses part of an equation.
 */
import React from "react";
import { MATH_FONT } from "./theme";

const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", ast: "∗", star: "⋆", pm: "±", mp: "∓",
  neq: "≠", ne: "≠", leq: "≤", le: "≤", geq: "≥", ge: "≥", ll: "≪", gg: "≫",
  approx: "≈", equiv: "≡", cong: "≅", sim: "∼", simeq: "≃", propto: "∝",
  infty: "∞", aleph: "ℵ", emptyset: "∅", varnothing: "∅",
  to: "→", rightarrow: "→", longrightarrow: "⟶", leftarrow: "←", longleftarrow: "⟵",
  Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", leftrightarrow: "↔",
  implies: "⇒", iff: "⇔", mapsto: "↦", uparrow: "↑", downarrow: "↓",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ",
  mu: "μ", nu: "ν", xi: "ξ", omicron: "ο", pi: "π", rho: "ρ", sigma: "σ", varsigma: "ς",
  tau: "τ", upsilon: "υ", phi: "φ", varphi: "ϕ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ",
  Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  partial: "∂", nabla: "∇", forall: "∀", exists: "∃", nexists: "∄",
  in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
  cup: "∪", cap: "∩", setminus: "∖", land: "∧", lor: "∨", neg: "¬",
  therefore: "∴", because: "∵", angle: "∠", perp: "⊥", parallel: "∥", triangle: "△",
  degree: "°", circ: "∘", bullet: "•", prime: "′", dagger: "†",
  ldots: "…", dots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱",
  mathbb: "", // handled as a pass-through group below
};

/** Operators that carry their scripts above and below instead of beside. */
const BIG_OPS: Record<string, string> = {
  lim: "lim", limsup: "lim sup", liminf: "lim inf", max: "max", min: "min",
  sup: "sup", inf: "inf", sum: "∑", prod: "∏", coprod: "∐",
  int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂",
};

/** Printed upright, like a textbook, with a hair space after. */
const FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "coth",
  "arcsin", "arccos", "arctan", "log", "ln", "lg", "exp", "det", "dim", "deg",
  "gcd", "lcm", "mod", "arg", "ker", "Pr",
]);

const SPACERS: Record<string, string> = {
  ",": "0.17em", ":": "0.22em", ";": "0.28em", " ": "0.28em",
  quad: "1em", qquad: "2em", "!": "-0.17em", enspace: "0.5em", thinspace: "0.17em",
};

/** Binary operators and relations get air around them, as in typeset maths. */
const RELATIONS = new Set(["=", "+", "−", "±", "∓", "<", ">", "≤", "≥", "≠", "≈", "≡", "≅", "∼", "≃", "→", "⇒", "⇔", "↔", "↦", "∝", "∈", "∉", "⊂", "⊆", "∪", "∩", "∧", "∨", "⟶"]);
const TIGHT_OPS = new Set(["×", "·", "÷", "∗", "⋆", "∘"]);

type Piece = {
  node: React.ReactNode;
  /** Big operators take their scripts above/below. */
  big?: boolean;
  /** A fraction or a radical makes the surrounding fences stretch. */
  tall?: boolean;
};

let keySeed = 0;
const nextKey = () => `m${keySeed++}`;

const Frac: React.FC<{ num: React.ReactNode; den: React.ReactNode }> = ({ num, den }) => (
  <span
    style={{
      display: "inline-flex",
      flexDirection: "column",
      alignItems: "center",
      verticalAlign: "middle",
      margin: "0 0.16em",
      fontSize: "0.95em",
    }}
  >
    <span style={{ padding: "0 0.2em", lineHeight: 1.15 }}>{num}</span>
    <span style={{ alignSelf: "stretch", height: "0.06em", minHeight: 2, background: "currentColor", borderRadius: 2, margin: "0.1em 0" }} />
    <span style={{ padding: "0 0.2em", lineHeight: 1.15 }}>{den}</span>
  </span>
);

const Sqrt: React.FC<{ index: React.ReactNode; body: React.ReactNode }> = ({ index, body }) => (
  <span style={{ display: "inline-flex", alignItems: "stretch", verticalAlign: "middle", margin: "0 0.08em" }}>
    {index ? (
      <span style={{ fontSize: "0.5em", alignSelf: "flex-start", marginRight: "-0.4em", transform: "translateY(0.15em)" }}>{index}</span>
    ) : null}
    <span style={{ fontSize: "1.3em", lineHeight: 1, alignSelf: "center" }}>√</span>
    <span style={{ borderTop: "0.055em solid currentColor", paddingTop: "0.14em", padding: "0.14em 0.14em 0 0.08em" }}>{body}</span>
  </span>
);

const Scripts: React.FC<{ base: React.ReactNode; sup: React.ReactNode; sub: React.ReactNode }> = ({ base, sup, sub }) => {
  if (sup && sub) {
    return (
      <>
        {base}
        <span
          style={{
            display: "inline-flex",
            flexDirection: "column",
            alignItems: "flex-start",
            fontSize: "0.6em",
            lineHeight: 1.08,
            verticalAlign: "-0.3em",
            marginLeft: "0.04em",
          }}
        >
          <span>{sup}</span>
          <span>{sub}</span>
        </span>
      </>
    );
  }
  return (
    <>
      {base}
      <span
        style={{
          fontSize: "0.62em",
          lineHeight: 0,
          verticalAlign: sup ? "0.62em" : "-0.28em",
          marginLeft: "0.04em",
        }}
      >
        {sup || sub}
      </span>
    </>
  );
};

const Limits: React.FC<{ base: React.ReactNode; over: React.ReactNode; under: React.ReactNode }> = ({ base, over, under }) => (
  <span
    style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", verticalAlign: "middle", margin: "0 0.14em", lineHeight: 1.05 }}
  >
    {over ? <span style={{ fontSize: "0.52em" }}>{over}</span> : null}
    <span>{base}</span>
    {under ? <span style={{ fontSize: "0.52em" }}>{under}</span> : null}
  </span>
);

const Fence: React.FC<{ left: string; right: string; tall: boolean; children: React.ReactNode }> = ({ left, right, tall, children }) => {
  const delim: React.CSSProperties = tall
    ? { display: "inline-block", transform: "scaleY(1.85)", transformOrigin: "center", margin: "0 0.08em" }
    : {};
  return (
    <span style={{ display: "inline-flex", alignItems: "center", verticalAlign: "middle" }}>
      {left ? <span style={delim}>{left}</span> : null}
      <span>{children}</span>
      {right ? <span style={delim}>{right}</span> : null}
    </span>
  );
};

const Italic: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  // The trailing padding is the italic correction: a slanted glyph leans into the space after
  // it, which made relations look glued to the variable ("2x= 6x").
  <span style={{ fontStyle: "italic", paddingRight: "0.09em" }}>{children}</span>
);

const Upright: React.FC<{ children: React.ReactNode; bold?: boolean }> = ({ children, bold }) => (
  <span style={{ fontStyle: "normal", fontWeight: bold ? 700 : undefined }}>{children}</span>
);

class Parser {
  private i = 0;
  /** Set when the current group contains something tall, so fences around it stretch. */
  private tall = false;
  /** False at the start of a group and after a relation or "(", where +/- are signs, not operators. */
  private afterOperand = false;

  constructor(private readonly src: string) {}

  /** Parse until `}` (consuming it), until `\right` (leaving it), or to the end. */
  parse(stop: "brace" | "right" | null): { nodes: React.ReactNode[]; tall: boolean } {
    const outerTall = this.tall;
    this.tall = false;
    this.afterOperand = false;
    const nodes: React.ReactNode[] = [];
    while (this.i < this.src.length) {
      const c = this.src[this.i];
      if (c === "}") {
        if (stop === "brace") this.i++;
        break;
      }
      if (c === "\\" && stop === "right" && /^\\right/.test(this.src.slice(this.i))) break;
      const piece = this.readPiece();
      if (piece) nodes.push(<React.Fragment key={nextKey()}>{this.withScripts(piece)}</React.Fragment>);
    }
    const tall = this.tall;
    this.tall = outerTall || tall;
    return { nodes, tall };
  }

  private skipSpace() {
    while (this.i < this.src.length && /\s/.test(this.src[this.i])) this.i++;
  }

  /** `^{...}` / `_{...}`, or a single character / macro after the marker. */
  private readScriptArg(): React.ReactNode {
    this.skipSpace();
    if (this.src[this.i] === "{") {
      this.i++;
      return this.parse("brace").nodes;
    }
    const piece = this.readPiece();
    return piece ? piece.node : null;
  }

  private withScripts(piece: Piece): React.ReactNode {
    let sup: React.ReactNode = null;
    let sub: React.ReactNode = null;
    for (;;) {
      const save = this.i;
      this.skipSpace();
      const c = this.src[this.i];
      if (c === "^" && !sup) {
        this.i++;
        sup = this.readScriptArg();
      } else if (c === "_" && !sub) {
        this.i++;
        sub = this.readScriptArg();
      } else {
        this.i = save;
        break;
      }
    }
    if (!sup && !sub) return piece.node;
    if (piece.big) {
      this.tall = true;
      return <Limits base={piece.node} over={sup} under={sub} />;
    }
    return <Scripts base={piece.node} sup={sup} sub={sub} />;
  }

  private readPiece(): Piece | null {
    const src = this.src;
    const c = src[this.i];

    if (/\s/.test(c)) {
      this.i++;
      return null;
    }
    if (c === "{") {
      this.i++;
      const g = this.parse("brace");
      this.afterOperand = true;
      return { node: <>{g.nodes}</>, tall: g.tall };
    }
    if (c === "$") {
      this.i++;
      return null; // stray math delimiters from the model
    }
    if (c === "\\") return this.readMacro();

    // Digits (and decimals) stay upright.
    const num = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(this.i));
    if (num) {
      this.i += num[0].length;
      this.afterOperand = true;
      return { node: <Upright>{num[0]}</Upright> };
    }
    // A run of letters: a known function name upright, otherwise italic variables.
    const word = /^[A-Za-z]+/.exec(src.slice(this.i));
    if (word) {
      const w = word[0];
      if (FUNCTIONS.has(w)) {
        this.i += w.length;
        return { node: <Upright>{w}&thinsp;</Upright> };
      }
      if (BIG_OPS[w] && (w === "max" || w === "min" || w === "lim")) {
        this.i += w.length;
        return { node: <Upright>{BIG_OPS[w]}&thinsp;</Upright>, big: true };
      }
      this.i += 1; // italic variables are set one letter at a time, as in LaTeX
      this.afterOperand = true;
      return { node: <Italic>{w[0]}</Italic> };
    }
    if ("()[]|".includes(c)) {
      this.i++;
      this.afterOperand = c === ")" || c === "]";
      return { node: <Upright>{c}</Upright> };
    }
    this.i++;
    if (c === "'" || c === "\u2032") {
      // f'(x): a prime belongs to the symbol before it, not between two terms.
      return { node: <span style={{ marginLeft: "-0.04em" }}>{"\u2032"}</span> };
    }
    const glyph = c === "-" ? "\u2212" : c;
    const binary = this.afterOperand;
    this.afterOperand = false;
    if (RELATIONS.has(glyph)) {
      // A leading or post-operator sign hugs its number: "(-2)", not "( - 2)".
      const sign = !binary && (glyph === "\u2212" || glyph === "+");
      this.afterOperand = sign;
      return { node: <span style={{ margin: sign ? "0 0.02em 0 0" : "0 0.2em" }}>{glyph}</span> };
    }
    if (TIGHT_OPS.has(glyph)) return { node: <span style={{ margin: "0 0.12em" }}>{glyph}</span> };
    if (glyph === ",") return { node: <span style={{ marginRight: "0.16em" }}>,</span> };
    this.afterOperand = true;
    return { node: <Upright>{glyph}</Upright> };
  }

  private readMacro(): Piece | null {
    const src = this.src;
    this.i++; // the backslash
    const name = /^[A-Za-z]+/.exec(src.slice(this.i))?.[0];
    if (!name) {
      const ch = src[this.i];
      this.i++;
      if (ch === undefined) return null;
      // Models routinely double-escape LaTeX on its way through JSON, so "\\\\frac" arrives where
      // "\\frac" was meant. A "\\\\" followed by a letter is that, not a line break.
      if (ch === "\\" && /^[A-Za-z]/.test(src.slice(this.i))) return this.readMacro2();
      if (ch in SPACERS) return { node: <span style={{ display: "inline-block", width: SPACERS[ch] }} /> };
      if (ch === "\\") return { node: <span style={{ display: "inline-block", width: "0.6em" }} /> };
      return { node: <Upright>{ch}</Upright> }; // \{ \% \$ \& ...
    }
    this.i += name.length;

    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const num = this.readGroup();
      const den = this.readGroup();
      this.tall = true;
      this.afterOperand = true;
      return { node: <Frac num={num} den={den} />, tall: true };
    }
    if (name === "sqrt") {
      let index: React.ReactNode = null;
      this.skipSpace();
      if (src[this.i] === "[") {
        this.i++;
        index = this.parseBracket();
      }
      const body = this.readGroup();
      this.tall = true;
      this.afterOperand = true;
      return { node: <Sqrt index={index} body={body} />, tall: true };
    }
    if (name === "left") {
      this.skipSpace();
      let open = src[this.i] ?? "";
      this.i++;
      if (open === "\\") {
        const n = /^[A-Za-z]+/.exec(src.slice(this.i))?.[0] ?? "";
        this.i += n.length;
        open = n === "langle" ? "⟨" : n === "lbrace" ? "{" : "";
      }
      if (open === ".") open = "";
      const inner = this.parse("right");
      let close = "";
      if (/^\\right/.test(src.slice(this.i))) {
        this.i += "\\right".length;
        this.skipSpace();
        close = src[this.i] ?? "";
        this.i++;
        if (close === "\\") {
          const n = /^[A-Za-z]+/.exec(src.slice(this.i))?.[0] ?? "";
          this.i += n.length;
          close = n === "rangle" ? "⟩" : n === "rbrace" ? "}" : "";
        }
        if (close === ".") close = "";
      }
      this.afterOperand = true;
      return {
        node: (
          <Fence left={open} right={close} tall={inner.tall}>
            {inner.nodes}
          </Fence>
        ),
        tall: inner.tall,
      };
    }
    if (name === "right") {
      // Unbalanced \right: swallow its delimiter and carry on.
      this.skipSpace();
      this.i++;
      return null;
    }
    if (name === "text" || name === "mathrm" || name === "operatorname" || name === "mathsf" || name === "mbox") {
      return { node: <Upright>{this.readGroup()}</Upright> };
    }
    if (name === "mathbf" || name === "boldsymbol" || name === "bf") {
      return { node: <Upright bold>{this.readGroup()}</Upright> };
    }
    if (name === "mathit" || name === "mathbb" || name === "mathcal") {
      return { node: <Italic>{this.readGroup()}</Italic> };
    }
    if (name in SPACERS) {
      return { node: <span style={{ display: "inline-block", width: SPACERS[name] }} /> };
    }
    if (name in BIG_OPS) {
      const glyph = BIG_OPS[name];
      const oversized = name !== "lim" && name !== "max" && name !== "min" && name !== "sup" && name !== "inf";
      return {
        node: <span style={{ fontSize: oversized ? "1.45em" : undefined, lineHeight: oversized ? 0.8 : undefined }}>{glyph}</span>,
        big: true,
      };
    }
    if (FUNCTIONS.has(name)) {
      return { node: <Upright>{name}&thinsp;</Upright> };
    }
    if (name === "prime") return { node: <span style={{ marginLeft: "-0.04em" }}>{"\u2032"}</span> };
    if (name in SYMBOLS && SYMBOLS[name]) {
      const glyph = SYMBOLS[name];
      this.afterOperand = !RELATIONS.has(glyph) && !TIGHT_OPS.has(glyph);
      if (RELATIONS.has(glyph)) return { node: <span style={{ margin: "0 0.2em" }}>{glyph}</span> };
      if (TIGHT_OPS.has(glyph)) return { node: <span style={{ margin: "0 0.12em" }}>{glyph}</span> };
      return { node: <Upright>{glyph}</Upright> };
    }
    // Unknown macro: show the name rather than losing it.
    return { node: <Upright>{name}</Upright> };
  }

  /** Re-enter readMacro with the backslash already consumed. */
  private readMacro2(): Piece | null {
    this.i--;
    return this.readMacro();
  }

  private readGroup(): React.ReactNode {
    this.skipSpace();
    if (this.src[this.i] === "{") {
      this.i++;
      return this.parse("brace").nodes;
    }
    const piece = this.readPiece();
    return piece ? piece.node : null;
  }

  private parseBracket(): React.ReactNode {
    const nodes: React.ReactNode[] = [];
    while (this.i < this.src.length && this.src[this.i] !== "]") {
      const piece = this.readPiece();
      if (piece) nodes.push(<React.Fragment key={nextKey()}>{piece.node}</React.Fragment>);
    }
    this.i++; // ]
    return nodes;
  }
}

/** Strip the delimiters models wrap maths in, so `$x=1$` and `\(x=1\)` both work. */
const unwrap = (src: string) =>
  src
    .trim()
    .replace(/^\\\[|\\\]$/g, "")
    .replace(/^\\\(|\\\)$/g, "")
    .replace(/^\$\$?|\$\$?$/g, "")
    .trim();

/**
 * Typeset a LaTeX (or plain-text) equation.
 * `size` is the font size in px; everything inside scales from it.
 */
export const Tex: React.FC<{ children: string; size?: number; color?: string; style?: React.CSSProperties }> = ({
  children,
  size,
  color,
  style,
}) => {
  const parsed = React.useMemo(() => new Parser(unwrap(children)).parse(null).nodes, [children]);
  return (
    <span
      style={{
        fontFamily: MATH_FONT,
        fontSize: size,
        color,
        lineHeight: 1.25,
        whiteSpace: "nowrap",
        display: "inline-block",
        ...style,
      }}
    >
      {parsed}
    </span>
  );
};

/**
 * Prose that may contain inline maths between `$...$`, e.g.
 * "Find the derivative of $f(x) = 3x^2$". Used by the question card and the subtitles.
 */
export const RichText: React.FC<{
  children: string;
  size?: number;
  mathSize?: number;
  highlight?: string;
  style?: React.CSSProperties;
}> = ({ children, size, mathSize, highlight, style }) => {
  const parts = React.useMemo(() => children.split(/(\$[^$]*\$|\*[^*]+\*)/g).filter(Boolean), [children]);
  return (
    <span style={{ fontSize: size, ...style }}>
      {parts.map((part, i) => {
        if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
          return <Tex key={i} size={mathSize ?? size} style={{ verticalAlign: "middle" }}>{part.slice(1, -1)}</Tex>;
        }
        // *stars* mark the words the reels colour orange.
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <span key={i} style={{ color: highlight }}>
              {part.slice(1, -1)}
            </span>
          );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </span>
  );
};
