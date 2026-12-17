/**
 * Mathemly prompt-to-video.
 *
 * Modelled on the two reference reels (`D:\mathemly reels`):
 *
 *   Mathemly_Calculus_Reel_60s.mp4   - the solve segment: a white question card above a dark
 *                                      "Step-by-step solution" board whose rows ACCUMULATE, each
 *                                      with a small-caps label in the left gutter, ending in an
 *                                      orange answer pill, with a subtitle bar under it.
 *   mathemly-derivative-x2-v2.MP4    - the concept segment: a graph card with a live badge and a
 *                                      running table, and a one-line caption at the top.
 *
 * The important change from the previous version is that the solution is ONE board that fills in,
 * not a new card per step: the viewer can see the whole derivation at the moment the answer lands,
 * which is what makes the reference reel readable at reel speed.
 */
import React from "react";
import {
  AbsoluteFill,
  Audio,
  CalculateMetadataFunction,
  Composition,
  Img,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { FONT_FAMILY, MATH_FONT, THEMES, Theme, ThemeName } from "./theme";
import { RichText, Tex } from "./math";
import { Plot, PlotCard, PlotTable } from "./plot";

export type SceneKind = "given" | "rule" | "step" | "answer" | "note" | "plot";

export type Scene = {
  /** How the row is drawn. "rule" is orange, "answer" becomes the final pill. */
  kind?: SceneKind;
  /** Chapter shown in the top pill, e.g. "SET UP". Inherited from the previous scene if absent. */
  chapter?: string;
  /** Headline under the pill. `*stars*` mark the words drawn in orange. Also inherited. */
  heading?: string;
  /** Small-caps tag in the board's left gutter, e.g. "GIVEN", "POWER RULE", "STEP 2". */
  label?: string;
  /** The spoken line, also shown as the subtitle. `$...$` for inline maths, `*stars*` for orange. */
  text?: string;
  /** LaTeX for this row of the board. */
  equation?: string;
  /** A graph instead of a board row (reel 2). */
  plot?: Plot;
  seconds?: number;
  /** Narration clip URL, added by the render server. */
  audio?: string;
};

export type PromptVideoProps = {
  title: string;
  /** The student's problem, shown on the white card. Falls back to the title. */
  question?: string;
  /** Used by the outro: "Master <topic> with Mathemly". */
  topic?: string;
  scenes: Scene[];
  theme?: ThemeName;
  format?: "reel" | "wide";
  introAudio?: string;
  introSeconds?: number;
  outroAudio?: string;
  outroSeconds?: number;
};

const FPS = 30;
const DEFAULT_SCENE_SECONDS = 4;
const DEFAULT_INTRO_SECONDS = 3;
const DEFAULT_OUTRO_SECONDS = 2.6;
const SIZES = { reel: { width: 1080, height: 1920 }, wide: { width: 1920, height: 1080 } };

// Load the site's Inter before any frame renders, so headings do not reflow mid-render.
const fontHandle = delayRender("Loading Inter font");
new FontFace("MathemlyInter", `url(${staticFile("inter-var.woff2")}) format("woff2")`, { weight: "100 900" })
  .load()
  .then((font) => {
    document.fonts.add(font);
    continueRender(fontHandle);
  })
  .catch(() => continueRender(fontHandle)); // fall back to system fonts rather than failing the render

const secs = (n: number) => Math.round(n * FPS);
const sceneFrames = (s: Scene) => secs(s.seconds ?? DEFAULT_SCENE_SECONDS);
const introFrames = (p: PromptVideoProps) => secs(p.introSeconds ?? DEFAULT_INTRO_SECONDS);
const outroFrames = (p: PromptVideoProps) => secs(p.outroSeconds ?? DEFAULT_OUTRO_SECONDS);

type Timed = { scene: Scene; from: number; duration: number; chapter: string; heading: string; chapterNo: number };

/** Resolve inherited chapters/headings and lay the scenes out on the timeline. */
function plan(props: PromptVideoProps) {
  const intro = introFrames(props);
  const outro = outroFrames(props);
  let at = intro;
  let chapter = "";
  let heading = "";
  let chapterNo = 0;
  const timed: Timed[] = props.scenes.map((scene) => {
    if (scene.chapter && scene.chapter !== chapter) {
      chapter = scene.chapter;
      chapterNo += 1;
    }
    if (scene.heading) heading = scene.heading;
    const duration = sceneFrames(scene);
    const item: Timed = { scene, from: at, duration, chapter, heading, chapterNo: Math.max(chapterNo, 1) };
    at += duration;
    return item;
  });
  return { intro, outro, timed, outroFrom: at, total: at + outro };
}

const calculateMetadata: CalculateMetadataFunction<PromptVideoProps> = ({ props }) => {
  const { total } = plan(props);
  const size = SIZES[props.format === "wide" ? "wide" : "reel"];
  return { durationInFrames: Math.max(total, FPS), fps: FPS, ...size };
};

/* ------------------------------------------------------------------ motion */

/** Spring in from below; `out` fades the last few frames of a slot. */
const useEnter = (startFrame: number, out?: { at: number; frames?: number }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame: frame - startFrame, fps, config: { damping: 200, mass: 0.7 } });
  const exit = out
    ? interpolate(frame, [out.at - (out.frames ?? 8), out.at], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : 1;
  return { opacity: enter * exit, lift: (1 - enter) * 26, enter };
};

/* -------------------------------------------------------------- background */

const FORMULAE = [
  "f′(x)", "dy/dx", "x² + y² = r²", "lim h→0", "sin²θ + cos²θ = 1", "∫ f(x) dx",
  "Σ aₙ", "eⁱᵖ + 1 = 0", "a₁ + a₂ + ⋯ + aₙ", "Δy/Δx", "∂", "√x", "n!", "∞", "π",
  "∮", "d/dx", "∇·F", "P(A∩B)", "θ", "λ", "logₐ x", "x = −b ± √(b²−4ac) / 2a", "∴",
];

/** Deterministic PRNG, so the wallpaper is identical on every render of the same video. */
const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const Wallpaper: React.FC<{ t: Theme; width: number; height: number }> = ({ t, width, height }) => {
  const frame = useCurrentFrame();
  const items = React.useMemo(() => {
    const rnd = mulberry(7);
    return FORMULAE.concat(FORMULAE.slice(0, 8)).map((text, i) => ({
      text,
      x: rnd() * 1.1 - 0.05,
      y: rnd(),
      size: 26 + rnd() * 34,
      drift: 10 + rnd() * 26,
      phase: rnd() * Math.PI * 2,
      tilt: (rnd() - 0.5) * 10,
      fade: 0.45 + rnd() * 0.75,
      i,
    }));
  }, []);
  return (
    <AbsoluteFill style={{ overflow: "hidden", fontFamily: MATH_FONT }}>
      {items.map((it) => (
        <span
          key={it.i}
          style={{
            position: "absolute",
            left: it.x * width,
            top: it.y * height,
            fontSize: it.size,
            color: t.wallpaper,
            opacity: it.fade,
            whiteSpace: "nowrap",
            transform: `translateY(${Math.sin(frame / 90 + it.phase) * it.drift}px) rotate(${it.tilt}deg)`,
          }}
        >
          {it.text}
        </span>
      ))}
    </AbsoluteFill>
  );
};

const Backdrop: React.FC<{ t: Theme; width: number; height: number }> = ({ t, width, height }) => {
  const frame = useCurrentFrame();
  const breathe = 1 + Math.sin(frame / 110) * 0.06;
  return (
    <>
      <AbsoluteFill style={{ background: t.canvas }} />
      <AbsoluteFill
        style={{
          background: `radial-gradient(${58 * breathe}% ${34 * breathe}% at 50% 6%, ${t.glow} 0%, transparent 72%),
                       radial-gradient(70% 40% at 100% 96%, ${t.glowFaint} 0%, transparent 70%),
                       radial-gradient(60% 36% at 0% 70%, ${t.glowFaint} 0%, transparent 70%)`,
        }}
      />
      <Wallpaper t={t} width={width} height={height} />
      <AbsoluteFill
        style={{ background: `radial-gradient(130% 80% at 50% 50%, transparent 38%, ${t.canvasEdge} 100%)`, opacity: 0.85 }}
      />
    </>
  );
};

/* ------------------------------------------------------------------ chrome */

const TopProgress: React.FC<{ t: Theme; total: number }> = ({ t, total }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 6, background: "rgba(255,255,255,0.07)" }}>
      <div
        style={{
          width: `${Math.min(100, (frame / Math.max(total, 1)) * 100)}%`,
          height: "100%",
          background: `linear-gradient(90deg, ${t.brandDeep}, ${t.brandBright})`,
        }}
      />
    </div>
  );
};

const ChapterPill: React.FC<{ t: Theme; no: number; label: string }> = ({ t, no, label }) => (
  <div
    style={{
      alignSelf: "center",
      background: t.brandSoft,
      border: `2px solid ${t.brandBorder}`,
      color: t.brandBright,
      borderRadius: 999,
      padding: "10px 26px",
      fontSize: 27,
      fontWeight: 700,
      letterSpacing: "0.1em",
      textTransform: "uppercase",
      whiteSpace: "nowrap",
    }}
  >
    {String(no).padStart(2, "0")} · {label}
  </div>
);

/** Headline sized down as it gets longer, so it never wraps past two lines. */
const Headline: React.FC<{ t: Theme; text: string; width: number; maxSize?: number; lines?: 1 | 2 }> = ({
  t,
  text,
  width,
  maxSize = 84,
  lines = 2,
}) => {
  const plain = text.replace(/[*$]/g, "");
  // Shrink until `lines` lines of this column can hold it; ~0.54em is the average glyph
  // advance of Inter at weight 800.
  let size = maxSize;
  const room = lines === 1 ? width * 0.95 : width * 1.85;
  while (size > 40 && plain.length * size * 0.54 > room) size -= 2;
  return (
    <div style={{ width, textAlign: "center", marginTop: lines === 1 ? 14 : 20 }}>
      <RichText
        size={size}
        mathSize={size * 0.95}
        highlight={t.brandBright}
        style={{ fontWeight: 800, color: t.ink, letterSpacing: "-0.02em", lineHeight: 1.12, display: "block" }}
      >
        {text}
      </RichText>
    </div>
  );
};

const QuestionCard: React.FC<{ t: Theme; question: string; width: number; startFrame: number; compact?: boolean }> = ({
  t,
  question,
  width,
  startFrame,
  compact,
}) => {
  const { opacity, lift } = useEnter(startFrame);
  const size = compact
    ? question.length > 110 ? 30 : question.length > 70 ? 34 : 38
    : question.length > 90 ? 34 : question.length > 56 ? 40 : 46;
  return (
    <div
      style={{
        position: "relative",
        width,
        // Same surface as the step-by-step board below it, so the two read as one set.
        background: t.board,
        border: `2px solid ${t.boardLine}`,
        borderRadius: compact ? 26 : 32,
        boxShadow: t.boardShadow,
        overflow: "hidden",
        opacity,
        transform: `translateY(${lift}px)`,
      }}
    >
      {/* A straight accent bar, clipped by the card corners (a thick border-left curves). */}
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 8, background: t.brand }} />
      <div style={{ padding: compact ? "20px 36px 22px 44px" : "30px 40px 34px 48px" }}>
        <div style={{ fontSize: compact ? 19 : 22, fontWeight: 800, letterSpacing: "0.14em", color: t.brandBright, textTransform: "uppercase" }}>
          Question
        </div>
        <RichText
          size={size}
          mathSize={size * 1.08}
          highlight={t.brandBright}
          style={{ display: "block", marginTop: compact ? 8 : 14, fontWeight: 700, color: t.boardHeader, lineHeight: 1.3 }}
        >
          {question}
        </RichText>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------- the board */

type Row = { item: Timed; index: number };

const GUTTER = 210;

const LABEL = (size: number, color: string): React.CSSProperties => ({
  width: GUTTER,
  flexShrink: 0,
  fontSize: size,
  fontWeight: 700,
  letterSpacing: "0.1em",
  color,
  textTransform: "uppercase",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

const BoardRow: React.FC<{
  t: Theme;
  row: Row;
  state: "past" | "active" | "future";
  eqSize: number;
  labelSize: number;
  space: number;
}> = ({ t, row, state, eqSize, labelSize, space }) => {
  const { scene, from } = row.item;
  // Shrink a long line rather than letting it run off the board. ~0.5em is the average advance
  // of the serif maths stack; \frac and friends do not print, so they come off the count.
  const printed = (scene.equation ?? "").replace(/\\[A-Za-z]+|[{}]/g, "  ").length;
  const size = Math.max(22, Math.min(eqSize, Math.floor(space / Math.max(printed * 0.5, 1))));
  const { opacity, lift } = useEnter(from);
  const rule = scene.kind === "rule";
  const dim = state === "past" ? 0.68 : 1;
  if (state === "future") {
    return (
      <div style={{ display: "flex", alignItems: "baseline", gap: 26, opacity: 1 }}>
        <div style={LABEL(labelSize, t.ghost)}>{scene.label ?? ""}</div>
        <Tex size={size} color={t.ghost}>
          {scene.equation ?? ""}
        </Tex>
      </div>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: 26,
        opacity: opacity * dim,
        transform: `translateY(${lift * 0.5}px)`,
      }}
    >
      <div style={LABEL(labelSize, rule ? t.brandBright : t.inkMuted)}>{scene.label ?? ""}</div>
      <Tex size={size} color={rule ? t.brandBright : t.ink}>
        {scene.equation ?? ""}
      </Tex>
    </div>
  );
};

const AnswerPill: React.FC<{ t: Theme; equation: string; from: number; size: number; width: number }> = ({
  t,
  equation,
  from,
  size,
  width,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const printed = equation.replace(/\\[A-Za-z]+|[{}]/g, "  ").length;
  const fitted = Math.max(26, Math.min(size, Math.floor((width - 190) / Math.max(printed * 0.5, 1))));
  const pop = spring({ frame: frame - from, fps, config: { damping: 11, mass: 0.6, stiffness: 120 } });
  const pulse = 0.75 + Math.sin(Math.max(0, frame - from) / 9) * 0.25;
  return (
    <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
      <div
        style={{
          background: `linear-gradient(135deg, ${t.brand}, ${t.brandDeep})`,
          color: "#FFFFFF",
          borderRadius: 22,
          padding: "20px 52px",
          boxShadow: `0 0 ${40 + pulse * 40}px rgba(255, 132, 0, ${0.25 + pulse * 0.25})`,
          transform: `scale(${0.82 + pop * 0.18})`,
          opacity: Math.min(1, pop * 1.6),
        }}
      >
        <Tex size={fitted} color="#FFFFFF" style={{ fontWeight: 600 }}>
          {equation}
        </Tex>
      </div>
    </div>
  );
};

const SolutionBoard: React.FC<{
  t: Theme;
  rows: Row[];
  activeIndex: number;
  width: number;
  maxHeight: number;
  /** Keep the board at maxHeight from the start, so nothing around it moves as rows appear. */
  fixed?: boolean;
}> = ({
  t,
  rows,
  activeIndex,
  width,
  maxHeight,
  fixed,
}) => {
  const n = rows.length;
  const gap = n >= 7 ? 16 : n >= 5 ? 22 : 28;
  // Rows containing a fraction, a radical or a limit are roughly 2.4x the height of a plain
  // one, so count them before choosing a size rather than letting the board overflow.
  const tallRows = rows.filter((r) => /\\[dt]?frac|\\sqrt|\\lim|\\sum|\\int/.test(r.item.scene.equation ?? "")).length;
  const chrome = 32 * 1.3 + 26 + 70; // title + its margin + padding
  const isTall = (r: Row) => /\\[dt]?frac|\\sqrt|\\lim|\\sum|\\int/.test(r.item.scene.equation ?? "");
  const estimate = (size: number) => chrome + n * gap + (n - tallRows) * size * 1.3 + tallRows * size * 2.45;
  let eqSize = n >= 8 ? 36 : n >= 7 ? 40 : n >= 6 ? 44 : n >= 5 ? 48 : 52;
  // A short, wide board (the computer layout) should not shrink the maths to fit every row:
  // it keeps a readable size and scrolls instead (below).
  const floor = fixed ? 30 : 26;
  while (eqSize > floor && estimate(eqSize) > maxHeight) eqSize -= 2;
  const labelSize = Math.max(17, Math.round(eqSize * 0.42));

  // If the rows shown so far still do not fit, drop the oldest ones so the current step and
  // the ghost of the next stay on the board, like a scrolling whiteboard.
  const rowHeight = (r: Row) =>
    r.item.scene.kind === "answer" ? (eqSize + 8) * 1.3 + 44 : isTall(r) ? eqSize * 2.25 : eqSize * 1.3;
  const last = Math.min(activeIndex + 1, n - 1);
  let first = 0;
  const used = (from: number) => {
    let h = chrome;
    for (let i = from; i <= last; i++) h += rowHeight(rows[i]) + gap;
    return h;
  };
  while (first < activeIndex && used(first) > maxHeight) first++;
  return (
    <div
      style={{
        width,
        maxHeight,
        height: fixed ? maxHeight : undefined,
        background: t.board,
        border: `2px solid ${t.boardLine}`,
        borderRadius: 32,
        boxShadow: t.boardShadow,
        padding: "32px 40px 38px",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <div style={{ fontSize: 32, fontWeight: 700, color: t.boardHeader, marginBottom: 26, letterSpacing: "-0.01em" }}>
        Step-by-step solution
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap }}>
        {rows.map((row, i) => {
          // Reveal one row ahead as a ghost, as the reference reel does.
          if (i > activeIndex + 1 || i < first) return null;
          const state = i > activeIndex ? "future" : i === activeIndex ? "active" : "past";
          if (row.item.scene.kind === "answer" && state !== "future") {
            return <AnswerPill key={i} t={t} equation={row.item.scene.equation ?? ""} from={row.item.from} size={eqSize + 8} width={width} />;
          }
          return <BoardRow key={i} t={t} row={row} state={state} eqSize={eqSize} labelSize={labelSize} space={width - GUTTER - 106} />;
        })}
      </div>
    </div>
  );
};

/* ---------------------------------------------------------------- subtitle */

const Caption: React.FC<{ t: Theme; item: Timed; width: number; compact?: boolean }> = ({ t, item, width, compact }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const text = item.scene.text;
  if (!text) return null;
  const local = frame - item.from;
  const pop = spring({ frame: local, fps, config: { damping: 200, mass: 0.5 } });
  const out = interpolate(local, [item.duration - 6, item.duration], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const size = compact ? (text.length > 90 ? 32 : 36) : text.length > 86 ? 36 : text.length > 56 ? 41 : 46;
  return (
    <div style={{ width, display: "flex", justifyContent: "center", opacity: pop * out, transform: `scale(${0.97 + pop * 0.03})` }}>
      <div
        style={{
          background: t.caption,
          borderRadius: 22,
          padding: "20px 30px",
          maxWidth: width,
          textAlign: "center",
        }}
      >
        <RichText
          size={size}
          mathSize={size * 1.05}
          highlight={t.brandBright}
          style={{ fontWeight: 700, color: t.captionInk, lineHeight: 1.3, display: "block", overflowWrap: "anywhere" }}
        >
          {text}
        </RichText>
      </div>
    </div>
  );
};

const Footer: React.FC<{ t: Theme }> = ({ t }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14 }}>
    <Img src={staticFile("logo.png")} style={{ width: 42, height: 42 }} />
    <span style={{ fontSize: 30, fontWeight: 700, color: t.inkSoft }}>mathemly.com</span>
  </div>
);

/* ------------------------------------------------------------ intro / outro */

const Logo: React.FC<{ size: number; from: number }> = ({ size, from }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - from, fps, config: { damping: 12, mass: 0.7 } });
  return (
    <div style={{ position: "relative", transform: `scale(${0.7 + pop * 0.3})` }}>
      <div
        style={{
          position: "absolute",
          inset: -size * 0.3,
          borderRadius: 999,
          background: "radial-gradient(circle, rgba(255,132,0,0.4) 0%, transparent 65%)",
        }}
      />
      <Img src={staticFile("logo.png")} style={{ width: size, height: size, position: "relative" }} />
    </div>
  );
};

const Intro: React.FC<{ t: Theme; title: string; question: string; duration: number; width: number }> = ({
  t,
  title,
  question,
  duration,
  width,
}) => {
  const { opacity, lift } = useEnter(0, { at: duration, frames: 9 });
  const text = question || title;
  const size = text.length > 64 ? 46 : text.length > 40 ? 54 : 62;
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "0 80px", textAlign: "center" }}>
      <div style={{ opacity, transform: `translateY(${lift}px)`, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Logo size={168} from={0} />
        <div style={{ fontSize: 68, fontWeight: 800, color: t.ink, marginTop: 26, letterSpacing: "-0.02em" }}>
          Mathe<span style={{ color: t.brand }}>mly</span>
        </div>
        <div style={{ fontSize: 28, fontWeight: 700, color: t.brandBright, letterSpacing: "0.16em", textTransform: "uppercase", marginTop: 34 }}>
          Step-by-step solution
        </div>
        <div style={{ width: 120, height: 3, background: t.brandBorder, borderRadius: 999, margin: "22px 0 24px" }} />
        <RichText
          size={size}
          mathSize={size * 1.08}
          highlight={t.brandBright}
          style={{ fontWeight: 800, color: t.ink, lineHeight: 1.22, maxWidth: width, display: "block" }}
        >
          {text}
        </RichText>
      </div>
    </AbsoluteFill>
  );
};

const Outro: React.FC<{ t: Theme; topic: string }> = ({ t, topic }) => {
  const { opacity, lift } = useEnter(0);
  const frame = useCurrentFrame();
  const fadeIn = interpolate(frame, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", textAlign: "center", opacity: fadeIn }}>
      <div style={{ opacity, transform: `translateY(${lift}px)`, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Logo size={188} from={2} />
        <div style={{ fontSize: 52, fontWeight: 800, color: t.ink, marginTop: 34, lineHeight: 1.2 }}>
          Master {topic} with
        </div>
        <div style={{ fontSize: 72, fontWeight: 800, color: t.brand, letterSpacing: "-0.02em", marginTop: 4 }}>Mathemly</div>
        <div style={{ fontSize: 30, fontWeight: 600, color: t.inkSoft, letterSpacing: "0.06em", marginTop: 16 }}>
          Learn · Practice · Excel
        </div>
        <div
          style={{
            marginTop: 42,
            background: `linear-gradient(135deg, ${t.brand}, ${t.brandDeep})`,
            color: "#FFFFFF",
            fontSize: 38,
            fontWeight: 800,
            borderRadius: 999,
            padding: "20px 54px",
            boxShadow: t.answerGlow,
          }}
        >
          mathemly.com
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------- stage */

const Stage: React.FC<{
  t: Theme;
  props: PromptVideoProps;
  layout: ReturnType<typeof plan>;
  wide: boolean;
  width: number;
  height: number;
}> = ({ t, props, layout, wide, width, height }) => {
  const frame = useCurrentFrame();
  const { timed, intro, outroFrom } = layout;
  if (frame < intro || frame >= outroFrom || !timed.length) return null;

  const activeIndex = Math.max(0, timed.findIndex((s, i) => frame < s.from + s.duration || i === timed.length - 1));
  const active = timed[activeIndex];
  const rows: Row[] = timed.map((item, index) => ({ item, index })).filter((r) => r.item.scene.equation);
  const activeRow = rows.reduce((acc, r, i) => (r.index <= activeIndex ? i : acc), -1);
  const plotScene = active.scene.plot ? active.scene : null;

  const pad = 64;
  const colWidth = width - pad * 2;
  const question = props.question || props.title;

  if (wide) {
    // Computer layout: the mobile reel's single centred column (chapter, headline, question,
    // board, subtitle bar), set in a 1360px column so it reads the same on a 16:9 screen.
    const col = Math.min(1360, width - 240);
    const progress = interpolate(frame - active.from, [0, active.duration], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    // Top: 44 padding + pill 52 + headline (one line) ~92 + gaps; bottom: subtitle bar + footer.
    const top = 32 + 52 + 80 + 18;
    const bottom = 200; // subtitle bar (up to two lines) + footer
    const body = plotScene ? (
      <div style={{ width: col, display: "flex", gap: 26, alignItems: "flex-start" }}>
        <PlotCard
          t={t}
          plot={plotScene.plot!}
          width={plotScene.plot!.table ? Math.round(col * 0.58) : col}
          height={height - top - bottom - 20}
          progress={progress}
        />
        {plotScene.plot!.table ? (
          <div style={{ flex: 1 }}>
            <PlotTable
              t={t}
              rows={plotScene.plot!.table!}
              limitColumn={plotScene.plot!.limitColumn}
              reveal={interpolate(frame - active.from, [active.duration * 0.28, active.duration * 0.96], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })}
            />
          </div>
        ) : null}
      </div>
    ) : (
      <>
        <QuestionCard t={t} question={question} width={col} startFrame={intro} compact />
        {rows.length ? (
          // Fixed height, so nothing above it moves as rows are revealed.
          <SolutionBoard t={t} rows={rows} activeIndex={activeRow} width={col} maxHeight={height - top - bottom - 150} fixed />
        ) : null}
      </>
    );
    return (
      <AbsoluteFill style={{ padding: "32px 0 0", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: col }}>
          <ChapterPill t={t} no={active.chapterNo} label={active.chapter || "Solution"} />
          {active.heading ? <Headline t={t} text={active.heading} width={col} maxSize={58} lines={1} /> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, width: col }}>{body}</div>
      </AbsoluteFill>
    );
  }

  const header = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: colWidth }}>
      <ChapterPill t={t} no={active.chapterNo} label={active.chapter || "Solution"} />
      {active.heading ? <Headline t={t} text={active.heading} width={colWidth} /> : null}
    </div>
  );

  const body = plotScene ? (
    <div style={{ width: colWidth }}>
      <PlotCard
        t={t}
        plot={plotScene.plot!}
        width={colWidth}
        height={Math.min(Math.round(colWidth * 0.86), wide ? 560 : 760)}
        progress={interpolate(frame - active.from, [0, active.duration], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
      />
      {plotScene.plot!.table ? (
        <PlotTable
          t={t}
          rows={plotScene.plot!.table!}
          limitColumn={plotScene.plot!.limitColumn}
          // The columns fill in as the point slides, so the table and the graph tell the same
          // story at the same moment.
          reveal={interpolate(frame - active.from, [active.duration * 0.28, active.duration * 0.96], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })}
        />
      ) : null}
    </div>
  ) : (
    <>
      <QuestionCard t={t} question={question} width={colWidth} startFrame={intro} />
      {rows.length ? (
        <SolutionBoard t={t} rows={rows} activeIndex={activeRow} width={colWidth} maxHeight={820} />
      ) : null}
    </>
  );

  return (
    <AbsoluteFill style={{ padding: `290px ${pad}px 0`, display: "flex", flexDirection: "column", alignItems: "center", gap: 34 }}>
      {header}
      <div style={{ display: "flex", flexDirection: "column", gap: 26, width: colWidth, marginTop: 10 }}>{body}</div>
    </AbsoluteFill>
  );
};

/* --------------------------------------------------------------- the video */

export const PromptVideo: React.FC<PromptVideoProps> = (props) => {
  const { title, theme = "dark", introAudio, outroAudio, topic } = props;
  const t = THEMES[theme] ?? THEMES.dark;
  const { width, height } = useVideoConfig();
  const frame = useCurrentFrame();
  const wide = props.format === "wide";
  const layout = React.useMemo(() => plan(props), [props]);
  const { intro, outro, timed, outroFrom, total } = layout;

  const active = timed.find((s) => frame >= s.from && frame < s.from + s.duration) ?? timed[timed.length - 1];
  const inScenes = frame >= intro && frame < outroFrom;

  return (
    <AbsoluteFill style={{ fontFamily: FONT_FAMILY, color: t.ink, background: t.canvas }}>
      <Backdrop t={t} width={width} height={height} />

      <Sequence durationInFrames={intro}>
        <Intro t={t} title={title} question={props.question ?? ""} duration={intro} width={width - 160} />
        {introAudio ? <Audio src={introAudio} /> : null}
      </Sequence>

      <Stage t={t} props={props} layout={layout} wide={wide} width={width} height={height} />

      {/* Narration stays on its own sequence per scene; the visuals read the global frame
          so the board can accumulate across scenes instead of being remounted. */}
      {timed.map((item, i) =>
        item.scene.audio ? (
          <Sequence key={i} from={item.from} durationInFrames={item.duration}>
            <Audio src={item.scene.audio} />
          </Sequence>
        ) : null,
      )}

      <Sequence from={outroFrom} durationInFrames={outro}>
        <Outro t={t} topic={topic || "maths"} />
        {outroAudio ? <Audio src={outroAudio} /> : null}
      </Sequence>

      {inScenes && active ? (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: wide ? 64 : 160, display: "flex", justifyContent: "center" }}>
          <Caption t={t} item={active} width={wide ? 1300 : Math.min(width - 150, 920)} compact={wide} />
        </div>
      ) : null}

      {frame < outroFrom ? (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: wide ? 18 : 58, transform: wide ? "scale(0.85)" : undefined }}>
          <Footer t={t} />
        </div>
      ) : null}

      <TopProgress t={t} total={total} />
    </AbsoluteFill>
  );
};

export const MyComposition = () => (
  <Composition
    id="PromptVideo"
    component={PromptVideo}
    durationInFrames={FPS * 30}
    fps={FPS}
    width={SIZES.reel.width}
    height={SIZES.reel.height}
    defaultProps={{
      title: "Find the derivative of 3x² + 5x − 2",
      question: "Find the derivative of $f(x) = 3x^2 + 5x - 2$",
      topic: "calculus",
      theme: "dark",
      format: "reel",
      scenes: [
        {
          kind: "given",
          chapter: "The problem",
          heading: "Differentiate *term by term*",
          label: "Given",
          text: "We need the derivative of $3x^2 + 5x - 2$.",
          equation: "f(x) = 3x^2 + 5x - 2",
          seconds: 4,
        },
        {
          kind: "rule",
          label: "Power rule",
          text: "The *power rule* drops the exponent in front.",
          equation: "\\frac{d}{dx} x^n = n\\,x^{n-1}",
          seconds: 4,
        },
        {
          kind: "step",
          chapter: "Solve",
          heading: "Apply it to *each term*",
          label: "Step 1",
          text: "So $3x^2$ becomes $6x$.",
          equation: "\\frac{d}{dx}(3x^2) = 3 \\cdot 2x = 6x",
          seconds: 4,
        },
        { kind: "step", label: "Step 2", text: "A plain $5x$ differentiates to *5*.", equation: "\\frac{d}{dx}(5x) = 5", seconds: 3.5 },
        { kind: "step", label: "Step 3", text: "And a constant has *zero* slope.", equation: "\\frac{d}{dx}(-2) = 0", seconds: 3.5 },
        {
          kind: "answer",
          chapter: "Answer",
          heading: "The derivative is *6x + 5*",
          label: "Answer",
          text: "So the answer is $6x + 5$!",
          equation: "f'(x) = 6x + 5",
          seconds: 4,
        },
      ],
    } satisfies PromptVideoProps}
    calculateMetadata={calculateMetadata}
  />
);
