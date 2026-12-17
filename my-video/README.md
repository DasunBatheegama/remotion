# Mathemly prompt-to-video

Turns a student's maths question into a vertical reel (1080×1920, 30 fps) with narration.

The look is taken from the two reference reels in `D:\mathemly reels`:

| reel | what it contributes |
| --- | --- |
| `Mathemly_Calculus_Reel_60s.mp4` | the solve segment: numbered chapter pill, headline with one orange keyword, white question card, a dark **Step-by-step solution** board whose rows accumulate, small-caps labels in the left gutter, an orange answer pill, and a subtitle bar |
| `mathemly-derivative-x2-v2.MP4` | the concept segment: a graph card with a live badge and a running table, with one spoken clause on screen at a time |

## Commands

```console
npm i --loglevel=error
npm run dev            # Remotion Studio
npm run render-server  # the HTTP render server on 127.0.0.1:3100
npm run lint           # eslint + tsc
npx remotion render src/index.ts PromptVideo out/test.mp4
npx remotion still  src/index.ts PromptVideo out/f.png --frame=300
```

## How a video is built

1. The Next.js app posts the student's prompt to `/api/ai-solve`, whose system prompt is the
   canonical copy in **`server/scriptPrompt.mjs`** — that file is the contract for the scene
   schema below. Change one, change the other.
2. `/api/video` forwards `{title, question, topic, scenes, theme, format, narrate}` to
   `POST /render` here. Equations are **passed through as LaTeX**; the renderer typesets them.
3. `server/index.mjs` records one narration clip per beat, stretches each scene to fit its
   clip, then renders with Remotion.

## Scene schema

```ts
type Scene = {
  kind?: "given" | "rule" | "step" | "answer" | "note" | "plot";
  chapter?: string;   // 1-3 words for the numbered pill; only on the first scene of a chapter
  heading?: string;   // headline under the pill; *stars* mark the words drawn orange
  label?: string;     // the board's left gutter: "Given", "Power rule", "Step 2"
  text?: string;      // the spoken line AND the subtitle; $...$ for maths, *stars* for orange
  equation?: string;  // raw LaTeX for this row of the board
  plot?: Plot;        // an animated graph instead of a board row - see below
  seconds?: number;   // 3-5; the server grows this to fit the narration
};
```

`chapter` and `heading` are inherited by the scenes that follow, which is how several steps share
one chapter.

### The board accumulates

Rows are **not** one card per step. Every equation stays on screen as the next appears, the next
row shows as a ghost, and the row marked `kind: "answer"` becomes the orange result pill. The
board picks its own font size so that however many rows there are, and however many contain
fractions, it fits the space it has.

## Modules

| file | what it does |
| --- | --- |
| `src/Composition.tsx` | the reel: backdrop, chapter chrome, question card, board, subtitles, intro and outro |
| `src/math.tsx` | a dependency-free LaTeX typesetter — fractions, scripts, radicals, `\lim`, stretched fences, ~120 macros. `<Tex>` for equations, `<RichText>` for prose with `$...$` and `*stars*` |
| `src/plot.tsx` | the animated graph card; expressions are parsed by a shunting-yard parser, never `eval` |
| `src/theme.ts` | every colour in the reel, light and dark |
| `server/scriptPrompt.mjs` | the prompt that writes the scenes |
| `server/narration.mjs` | LaTeX → speech, and one clip per subtitle |

### The graph moves

A `plot` scene is not a picture, it is a move. Everything on the card is a function of how far
through the scene we are, so one scene can carry the whole `h → 0` argument:

```ts
type Plot = {
  fn: string;                  // "x^2"; + - * / ^ ( ), x, sin cos tan sqrt abs exp ln log
  domain?: [number, number];   // the x window at the START
  zoomTo?: [number, number];   // ...and at the end: the view zooms as the point slides
  range?: [number, number];    // fixed y window; by default it follows the visible curve
  label?: string;              // printed on the curve; "x^2" is drawn as x²
  points?: { x: number; toX?: number; label?: string; accent?: boolean }[];
  secant?: [number, number];   // the line through these two x values
  secantTo?: number;           // slide the far point here: the h → 0 move
  becomesTangent?: boolean;    // settle into the tangent at secant[0]
  tangentAt?: number;          // ...or just draw a still tangent
  riseRun?: boolean;           // dashed rise/run triangle, labelled with the live numbers
  lineLabel?: string;          // "y = 4x - 4", printed once the line settles
  badge?: string;              // "secant slope = {slope}"
  table?: string[][];          // columns arrive as the point slides
  limitColumn?: boolean;       // ring the last column: the limit the numbers head for
};
```

`{slope}`, `{h}`, `{rise}` and `{run}` in `badge` and in a point's `label` are replaced every
frame with the real numbers, so the chip counts `5 → 4.50 → 4.01` as the secant rotates. Give an
animated scene 5-7 seconds; the labels and the triangle fade out by themselves once the two
points are too close together to tell apart.

## Writing a good reel

The reference reels are readable at reel speed because of four habits the prompt enforces:

- **one clause per shot** — 6 to 14 words, spoken exactly as subtitled, never read off the equation
- **one orange word per clause** — `*stars*` in `text` and `heading`
- **the maths is typeset, not spelled out** — `\frac{d}{dx}`, not "d over dx"
- **nothing disappears** — the viewer can see the whole derivation when the answer lands
