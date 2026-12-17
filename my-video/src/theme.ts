/**
 * Mathemly reel theme.
 *
 * The values below are read off the two reference reels in `D:\mathemly reels`
 * (Mathemly_Calculus_Reel_60s.mp4 and mathemly-derivative-x2-v2.MP4): a warm near-black
 * canvas with an orange glow, a white "question" card, a dark "solution board", orange
 * accents for rules and answers, and a subtitle bar pinned near the bottom.
 *
 * To restyle every video, change the values here and restart the render server
 * (it bundles the project at start-up).
 */

export type ThemeName = "dark" | "light";

export type Theme = {
  canvas: string; // page background
  canvasEdge: string; // vignette colour at the corners
  glow: string; // warm radial glow
  glowFaint: string; // second, weaker glow
  wallpaper: string; // drifting background formulae

  card: string; // the light question card
  cardInk: string;
  cardInkSoft: string;
  cardLine: string;

  board: string; // the dark step-by-step board
  boardLine: string;
  boardHeader: string;

  ink: string; // main text on the canvas
  inkSoft: string;
  inkMuted: string; // gutter labels
  ghost: string; // rows that have not been revealed yet

  brand: string; // logo orange
  brandBright: string; // headline / keyword orange
  brandDeep: string; // pressed orange, gradient end
  brandSoft: string; // tinted fill
  brandTint: string; // pill fill
  brandBorder: string;

  caption: string; // subtitle bar background
  captionInk: string;

  shadow: string;
  boardShadow: string;
  answerGlow: string;
};

export const THEMES: Record<ThemeName, Theme> = {
  // The reels are dark. This is the default.
  dark: {
    canvas: "#0B0A09",
    canvasEdge: "#050404",
    glow: "rgba(255, 132, 0, 0.18)",
    glowFaint: "rgba(255, 132, 0, 0.07)",
    wallpaper: "rgba(255, 238, 222, 0.055)",

    card: "#FFFFFF",
    cardInk: "#101828",
    cardInkSoft: "#475467",
    cardLine: "#E7EAF0",

    board: "#15171C",
    boardLine: "#272B33",
    boardHeader: "#E7EAF0",

    ink: "#F4F5F7",
    inkSoft: "#C6CAD2",
    inkMuted: "#8A909B",
    ghost: "rgba(244, 245, 247, 0.13)",

    brand: "#FF8400",
    brandBright: "#FF9E33",
    brandDeep: "#E26200",
    brandSoft: "rgba(255, 132, 0, 0.12)",
    brandTint: "rgba(255, 132, 0, 0.18)",
    brandBorder: "rgba(255, 150, 40, 0.55)",

    caption: "rgba(9, 8, 7, 0.84)",
    captionInk: "#FFFFFF",

    shadow: "0 30px 70px -20px rgba(0, 0, 0, 0.75)",
    boardShadow: "0 24px 60px -24px rgba(0, 0, 0, 0.8)",
    answerGlow: "0 0 60px rgba(255, 132, 0, 0.45)",
  },

  // The "White" style in the chat: same layout on a white page, with only a faint orange glow.
  light: {
    canvas: "#FFFFFF",
    canvasEdge: "#FAFAFB",
    glow: "rgba(255, 132, 0, 0.08)",
    glowFaint: "rgba(255, 132, 0, 0.03)",
    wallpaper: "rgba(15, 23, 42, 0.05)",

    card: "#FFFFFF",
    cardInk: "#101828",
    cardInkSoft: "#475467",
    cardLine: "#E7EAF0",

    board: "#FFFFFF",
    boardLine: "#E7EAF0",
    boardHeader: "#0F172A",

    ink: "#0F172A",
    inkSoft: "#475569",
    inkMuted: "#7A8496",
    ghost: "rgba(15, 23, 42, 0.12)",

    brand: "#FF8400",
    brandBright: "#C2410C",
    brandDeep: "#E26200",
    brandSoft: "#FFF7EE",
    brandTint: "#FFEBD5",
    brandBorder: "#FFB46B",

    caption: "rgba(15, 23, 42, 0.86)",
    captionInk: "#FFFFFF",

    shadow: "0 2px 4px rgb(15 23 42 / 0.04), 0 24px 48px -12px rgb(15 23 42 / 0.14)",
    boardShadow: "0 2px 4px rgb(15 23 42 / 0.04), 0 24px 48px -12px rgb(15 23 42 / 0.14)",
    answerGlow: "0 0 50px rgba(255, 132, 0, 0.35)",
  },
};

export const FONT_FAMILY = "MathemlyInter, Inter, ui-sans-serif, system-ui, sans-serif";

/** Serif stack for typeset maths, so equations read like a textbook rather than like UI text. */
export const MATH_FONT =
  "'Latin Modern Math', 'STIX Two Math', 'Cambria Math', 'Times New Roman', Georgia, serif";
