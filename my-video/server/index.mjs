// Minimal render server: POST /render {title, scenes[]} -> {jobId}; GET /jobs/:id; GET /jobs/:id/file
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "out");
fs.mkdirSync(outDir, { recursive: true });
const PORT = Number(process.env.PORT || 3100);
const API_KEY = process.env.RENDER_API_KEY || "";
const MAX_SCENES = 12;

const jobs = new Map(); // id -> {status, progress, error}
let queue = Promise.resolve();

console.log("Bundling Remotion project...");
const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts") });
console.log("Bundle ready.");

function sanitize(body) {
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : undefined);
  const title = str(body?.title, 120)?.trim();
  if (!title) return null;
  const scenes = (Array.isArray(body.scenes) ? body.scenes : []).slice(0, MAX_SCENES).map((s) => ({
    heading: str(s?.heading, 100),
    text: str(s?.text, 300),
    equation: str(s?.equation, 120),
    seconds: Math.min(Math.max(Number(s?.seconds) || 5, 2), 15),
  }));
  return { title, scenes: scenes.length ? scenes : [{ text: title, seconds: 4 }] };
}

function startJob(inputProps) {
  const id = crypto.randomUUID();
  jobs.set(id, { status: "queued", progress: 0 });
  queue = queue.then(async () => {
    const job = jobs.get(id);
    job.status = "processing";
    try {
      const composition = await selectComposition({ serveUrl, id: "PromptVideo", inputProps });
      await renderMedia({
        composition, serveUrl, inputProps, codec: "h264",
        outputLocation: path.join(outDir, `${id}.mp4`),
        onProgress: ({ progress }) => { job.progress = Math.round(progress * 100); },
      });
      job.status = "complete"; job.progress = 100;
    } catch (e) {
      console.error(e);
      job.status = "failed"; job.error = String(e.message || e);
    }
  });
  return id;
}

const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  if (API_KEY && req.headers["x-api-key"] !== API_KEY) return send(res, 401, { error: "unauthorized" });
  const url = new URL(req.url, "http://x");
  const m = url.pathname.match(/^\/jobs\/([0-9a-f-]{36})(\/file)?$/);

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
    const size = fs.statSync(file).size; const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = range[1] ? Number(range[1]) : 0; const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": size });
    return fs.createReadStream(file).pipe(res);
  }
  send(res, 404, { error: "not found" });
}).listen(PORT, "127.0.0.1", () => console.log(`Render server on http://127.0.0.1:${PORT}`));
