// Minimal render server:
//   POST /render {title, scenes[], theme?, narrate?} -> {jobId}
//   GET  /jobs/:id        -> {status, stage, progress, error?}
//   GET  /jobs/:id/file   -> the mp4 (supports Range)
//   GET  /audio/:id/:n.wav -> narration clips (used by the renderer itself)
//   GET  /scene-prompt    -> {prompt, version}: the scene-authoring prompt the UI sends to the
//                            model. The UI fetches it rather than keeping its own copy, so a
//                            field added to the renderer cannot go missing from the prompt.
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { SCENE_SYSTEM_PROMPT } from "./scriptPrompt.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try {
  process.loadEnvFile(path.join(root, ".env")); // OPENROUTER_API_KEY, NARRATION_* (optional)
} catch {
  // no .env: narration stays off unless the variables are set in the environment
}
const { narrationConfig, sceneScript, introScript, speak } = await import("./narration.mjs");

const outDir = path.join(root, "out");
fs.mkdirSync(outDir, { recursive: true });
const PORT = Number(process.env.PORT || 3100);
const API_KEY = process.env.RENDER_API_KEY || "";
const MAX_SCENES = 12;
const AUDIO_BASE = `http://127.0.0.1:${PORT}/audio`;

const jobs = new Map(); // id -> {status, stage, progress, error}
let queue = Promise.resolve();

console.log("Bundling Remotion project...");
const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts") });
console.log("Bundle ready.");
console.log(narrationConfig().key ? `Narration on (${narrationConfig().model}, voice ${narrationConfig().voice}).` : "Narration off (no OPENROUTER_API_KEY).");

const KINDS = new Set(["given", "rule", "step", "answer", "note", "plot"]);

// Lets a caller tell whether the prompt it holds is the current one without diffing the text.
const PROMPT_VERSION = crypto.createHash("sha256").update(SCENE_SYSTEM_PROMPT).digest("hex").slice(0, 12);

function sanitizePlot(p) {
  if (!p || typeof p !== "object" || typeof p.fn !== "string") return undefined;
  const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(Number(n))) ? [Number(v[0]), Number(v[1])] : undefined);
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : undefined);
  // Number(null) and Number("") are 0, which would draw a tangent at x = 0 nobody asked for.
  const num = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v)) ? Number(v) : undefined;
  return {
    fn: p.fn.slice(0, 120),
    domain: pair(p.domain),
    range: pair(p.range),
    label: str(p.label, 40),
    badge: str(p.badge, 60),
    tangentAt: num(p.tangentAt),
    lineLabel: str(p.lineLabel, 40),
    secant: pair(p.secant),
    secantTo: num(p.secantTo),
    becomesTangent: p.becomesTangent === true,
    riseRun: p.riseRun === true,
    zoomTo: pair(p.zoomTo),
    limitColumn: p.limitColumn === true,
    points: (Array.isArray(p.points) ? p.points : [])
      .slice(0, 4)
      .filter((pt) => Number.isFinite(Number(pt?.x)))
      .map((pt) => ({ x: Number(pt.x), toX: num(pt.toX), label: str(pt.label, 24), accent: pt.accent === true })),
    table: (Array.isArray(p.table) ? p.table : [])
      .slice(0, 4)
      .map((row) => (Array.isArray(row) ? row.slice(0, 8).map((c) => String(c).slice(0, 12)) : []))
      .filter((row) => row.length),
  };
}

function sanitize(body) {
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : undefined);
  const title = str(body?.title, 120)?.trim();
  if (!title) return null;
  const scenes = (Array.isArray(body.scenes) ? body.scenes : []).slice(0, MAX_SCENES).map((s) => ({
    kind: KINDS.has(s?.kind) ? s.kind : undefined,
    chapter: str(s?.chapter, 40),
    heading: str(s?.heading, 80),
    label: str(s?.label, 24),
    text: str(s?.text, 220),
    equation: str(s?.equation, 160),
    plot: sanitizePlot(s?.plot),
    seconds: Math.min(Math.max(Number(s?.seconds) || 4, 2), 15),
  }));
  const theme = body?.theme === "light" ? "light" : "dark";
  const format = body?.format === "wide" ? "wide" : "reel";
  const narrate = body?.narrate !== false;
  return {
    title,
    question: str(body?.question, 220) || title,
    topic: str(body?.topic, 40) || "maths",
    theme,
    format,
    narrate,
    scenes: scenes.length ? scenes : [{ kind: "given", label: "Question", text: title, seconds: 4 }],
  };
}

/** Record the intro + one clip per scene, then stretch each part so the voice fits. */
async function addNarration(id, props, job) {
  const cfg = narrationConfig();
  if (!props.narrate || !cfg.key) return props;
  const dir = path.join(outDir, id);
  fs.mkdirSync(dir, { recursive: true });
  // One clip per beat: the opening line, then each scene's caption, which is also its subtitle.
  const parts = [introScript(props), ...props.scenes.map(sceneScript)];
  let done = 0;
  // A few clips at a time keeps it quick without hammering the API.
  const results = new Array(parts.length);
  const worker = async (start) => {
    for (let i = start; i < parts.length; i += 3) {
      results[i] = parts[i] ? await speak(parts[i], path.join(dir, `${i}.wav`), cfg) : null;
      job.progress = Math.round((++done / parts.length) * 20);
    }
  };
  await Promise.all([0, 1, 2].map(worker));
  // results[i] is the clip length in seconds, or null if that clip was dropped (left silent).
  const url = (i) => (results[i] == null ? undefined : `${AUDIO_BASE}/${id}/${i}.wav`);
  const missing = results.filter((r, i) => r == null && parts[i]).length;
  if (missing) job.warning = `Narration was skipped for ${missing} part(s) of this video.`;
  return {
    ...props,
    introAudio: url(0),
    introSeconds: results[0] == null ? undefined : Math.max(2.8, results[0] + 1),
    scenes: props.scenes.map((s, i) => ({
      ...s,
      audio: url(i + 1),
      // Reel pacing: give the voice room, but never let one beat sit on screen for ages.
      seconds: results[i + 1] == null ? s.seconds : Math.min(Math.max(s.seconds, results[i + 1] + 0.9), 12),
    })),
  };
}

function startJob(baseProps) {
  const id = crypto.randomUUID();
  jobs.set(id, { status: "queued", stage: "queued", progress: 0 });
  queue = queue.then(async () => {
    const job = jobs.get(id);
    job.status = "processing";
    try {
      let inputProps = baseProps;
      if (baseProps.narrate && narrationConfig().key) {
        job.stage = "voice";
        try {
          inputProps = await addNarration(id, baseProps, job);
        } catch (e) {
          // A voice problem should not cost the student their video: render it silent instead.
          console.error(`job ${id}: narration failed, rendering without sound:`, e.message);
          job.warning = "Narration failed; the video has no sound.";
        }
      }
      job.stage = "render";
      const base = job.progress;
      const composition = await selectComposition({ serveUrl, id: "PromptVideo", inputProps });
      await renderMedia({
        composition, serveUrl, inputProps, codec: "h264",
        outputLocation: path.join(outDir, `${id}.mp4`),
        onProgress: ({ progress }) => { job.progress = Math.round(base + progress * (100 - base)); },
      });
      job.status = "complete"; job.stage = "done"; job.progress = 100;
    } catch (e) {
      console.error(e);
      job.status = "failed"; job.error = String(e.message || e);
    }
  });
  return id;
}

const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

function sendFile(req, res, file, type) {
  const size = fs.statSync(file).size; const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0; const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "content-length": size });
  return fs.createReadStream(file).pipe(res);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");

  // Narration clips are fetched by the headless renderer, which cannot send the API key.
  // The job ids are random UUIDs and the server only listens on 127.0.0.1.
  const a = url.pathname.match(/^\/audio\/([0-9a-f-]{36})\/(\d{1,2})\.wav$/);
  if (req.method === "GET" && a) {
    const file = path.join(outDir, a[1], `${a[2]}.wav`);
    return fs.existsSync(file) ? sendFile(req, res, file, "audio/wav") : send(res, 404, { error: "not found" });
  }

  if (API_KEY && req.headers["x-api-key"] !== API_KEY) return send(res, 401, { error: "unauthorized" });
  const m = url.pathname.match(/^\/jobs\/([0-9a-f-]{36})(\/file)?$/);

  // The scene schema lives here, next to the renderer that has to draw it. Serving the prompt
  // means the Next.js app has one less copy to keep in step.
  if (req.method === "GET" && url.pathname === "/scene-prompt") {
    return send(res, 200, { prompt: SCENE_SYSTEM_PROMPT, version: PROMPT_VERSION });
  }

  if (req.method === "POST" && url.pathname === "/render") {
    let raw = ""; for await (const c of req) { raw += c; if (raw.length > 100_000) return send(res, 413, { error: "too large" }); }
    let props; try { props = sanitize(JSON.parse(raw)); } catch { props = null; }
    if (!props) return send(res, 400, { error: "title (string) required" });
    return send(res, 202, { jobId: startJob(props) });
  }
  if (req.method === "GET" && m && !m[2]) {
    const j = jobs.get(m[1]); return j ? send(res, 200, j) : send(res, 404, { error: "not found" });
  }
  if (req.method === "GET" && m && m[2]) {
    const j = jobs.get(m[1]); const file = path.join(outDir, `${m[1]}.mp4`);
    if (!j || j.status !== "complete" || !fs.existsSync(file)) return send(res, 404, { error: "not ready" });
    return sendFile(req, res, file, "video/mp4");
  }
  send(res, 404, { error: "not found" });
}).listen(PORT, "127.0.0.1", () => console.log(`Render server on http://127.0.0.1:${PORT}`));
