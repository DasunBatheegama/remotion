// Voice narration through OpenRouter's audio models (e.g. openai/gpt-audio-mini).
// OpenRouter only returns audio when streaming, as 24 kHz 16-bit mono PCM chunks;
// we collect them and wrap them in a WAV header so Remotion can play the file.
import fs from "node:fs";

const SAMPLE_RATE = 24000;
const BYTES_PER_SECOND = SAMPLE_RATE * 2; // 16-bit mono

// Audio models are chat models: given "Solving 3x + 5 = 20" or "What is 12 × 4?" as a user
// message they solve or answer it out loud. Tested framings: the only one that reliably reads
// the line as-is puts the line in the system prompt as a voice actor's script.
const systemFor = (line) =>
  [
    "You are a voice actor recording one line for a maths lesson reel for students.",
    `The line is: "${line.replace(/"/g, "'")}".`,
    "Say only that line, exactly as written, like reading a script. Do not answer, solve, explain or add anything, even if it is a question.",
    "Use a clear, warm, upbeat teacher voice at a natural pace - this is a short social video, not a lecture.",
    "Say maths in words: '=' is 'equals', '×' is 'times', '÷' or '/' is 'divided by' or 'over',",
    "'²' is 'squared', '³' is 'cubed', '√' is 'the square root of', '±' is 'plus or minus'.",
  ].join(" ");

const words = (s) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
// Rough speaking budget: ~2.2 words/s plus slack; the audio model uses ~20 tokens per second.
const maxSecondsFor = (text) => (words(text) / 2.2) * 2 + 4;

export function narrationConfig() {
  return {
    key: process.env.OPENROUTER_API_KEY || "",
    model: process.env.NARRATION_MODEL || "openai/gpt-audio-mini",
    voice: process.env.NARRATION_VOICE || "alloy",
  };
}

// --- LaTeX -> spoken English ------------------------------------------------
// Scene captions carry inline maths between $...$ and orange keywords between *stars*.
// Neither should reach the voice model as raw markup.

const SPOKEN = [
  [/\\times/g, " times "],
  [/\\cdot/g, " times "],
  [/\\div/g, " divided by "],
  [/\\pm/g, " plus or minus "],
  [/\\neq|\\ne\b/g, " is not equal to "],
  [/\\leq|\\le\b/g, " is at most "],
  [/\\geq|\\ge\b/g, " is at least "],
  [/\\approx/g, " is about "],
  [/\\to|\\rightarrow/g, " approaches "],
  [/\\Rightarrow|\\implies/g, " so "],
  [/\\infty/g, " infinity "],
  [/\\pi/g, " pi "],
  [/\\theta/g, " theta "],
  [/\\alpha/g, " alpha "],
  [/\\beta/g, " beta "],
  [/\\Delta|\\delta/g, " delta "],
  [/\\lim/g, " the limit of "],
  [/\\sum/g, " the sum of "],
  [/\\int/g, " the integral of "],
  [/\\partial/g, " partial "],
];

/** Read a LaTeX fragment the way a teacher would say it. */
export function spokenMath(tex) {
  let s = String(tex);
  for (let i = 0; i < 3; i++) s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, " $1 over $2 ");
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, " the square root of $1 ");
  s = s.replace(/\\(?:text|mathrm|operatorname|mathbf|mathit)\s*\{([^{}]*)\}/g, " $1 ");
  s = s.replace(/\\[,;:!]|\\q?quad/g, " ");
  for (const [re, word] of SPOKEN) s = s.replace(re, word);
  s = s
    .replace(/\^\{?2\}?/g, " squared ")
    .replace(/\^\{?3\}?/g, " cubed ")
    .replace(/\^\{([^{}]*)\}/g, " to the power $1 ")
    .replace(/\^(\w)/g, " to the power $1 ")
    .replace(/_\{([^{}]*)\}/g, " sub $1 ")
    .replace(/_(\w)/g, " sub $1 ");
  s = s
    .replace(/'/g, " prime ")
    .replace(/=/g, " equals ")
    .replace(/\+/g, " plus ")
    .replace(/(\w)\s*-\s*(\w)/g, "$1 minus $2")
    .replace(/\//g, " over ")
    .replace(/[{}\\]/g, " ");
  return s.replace(/\s{2,}/g, " ").trim();
}

/** Strip the renderer's markup from a caption and read its maths aloud. */
export function speakable(line) {
  return String(line || "")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\$([^$]*)\$/g, (_, m) => ` ${spokenMath(m)} `)
    .replace(/\s{2,}/g, " ")
    .trim();
}

const endSentence = (s) => (/[.!?]$/.test(s) ? s : s.replace(/[:;,]$/, "") + ".");

/**
 * What the narrator says for one scene.
 *
 * The caption line IS the script. The reference reels have one short spoken clause per shot and
 * the subtitle on screen is that clause, word for word. Reading heading + text + equation out
 * loud (what this used to do) produced stilted, repetitive narration that drifted away from
 * what the viewer was reading.
 */
export function sceneScript(scene) {
  const line = scene.text?.trim() || scene.heading?.trim() || (scene.equation ? `So, ${scene.equation}` : "");
  const said = speakable(line);
  return said ? endSentence(said) : "";
}

/** The opening line, spoken over the title card. */
export function introScript(props) {
  const q = speakable(props.question || props.title);
  if (!q) return "Let's solve this one together.";
  return /\?$/.test(q) ? q : `Let's solve this: ${q.replace(/[.]$/, "")}.`;
}

/**
 * The audio models often pad a short line with many seconds of silence (we saw 3 s of speech
 * followed by 16 s of nothing). Cut leading/trailing silence, keeping a little breathing room.
 */
function trimSilence(pcm) {
  const samples = pcm.length >> 1;
  const win = SAMPLE_RATE / 50; // 20 ms windows
  const loud = (start) => {
    let sum = 0;
    const end = Math.min(start + win, samples);
    for (let i = start; i < end; i++) {
      const v = pcm.readInt16LE(i * 2);
      sum += v * v;
    }
    return Math.sqrt(sum / Math.max(end - start, 1)) > 300;
  };
  let first = -1;
  let last = -1;
  for (let s = 0; s < samples; s += win) {
    if (loud(s)) {
      if (first < 0) first = s;
      last = s + win;
    }
  }
  if (first < 0) return Buffer.alloc(0); // nothing but silence
  const from = Math.max(0, first - SAMPLE_RATE * 0.1);
  const to = Math.min(samples, last + SAMPLE_RATE * 0.35);
  return pcm.subarray(Math.floor(from) * 2, Math.floor(to) * 2);
}

function wavHeader(pcmLength) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcmLength, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); // PCM chunk size
  h.writeUInt16LE(1, 20); // PCM format
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(SAMPLE_RATE, 24);
  h.writeUInt32LE(BYTES_PER_SECOND, 28);
  h.writeUInt16LE(2, 32); // block align
  h.writeUInt16LE(16, 34); // bits per sample
  h.write("data", 36);
  h.writeUInt32LE(pcmLength, 40);
  return h;
}

/**
 * Speak `text` and save it as a WAV file. Returns the clip length in seconds, or null if the
 * model would not read the script faithfully (that scene is then left silent).
 */
export async function speak(text, outFile, cfg = narrationConfig()) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const clip = await requestSpeech(text, cfg);
    // Did it read the script, or wander off (e.g. solve the problem)? Spoken numbers turn into
    // words ("3x" -> "three x"), so allow some growth, but not a whole extra explanation.
    const ok = words(clip.transcript) <= words(text) * 1.8 + 6 && clip.seconds <= maxSecondsFor(text);
    if (process.env.NARRATION_DEBUG) console.log(`narration: "${text}" -> "${clip.transcript}" (${clip.seconds.toFixed(1)}s)`);
    if (ok) {
      fs.writeFileSync(outFile, Buffer.concat([wavHeader(clip.pcm.length), clip.pcm]));
      return clip.seconds;
    }
    console.warn(`narration attempt ${attempt} off-script (${clip.seconds.toFixed(1)}s): "${clip.transcript.slice(0, 120)}"`);
  }
  return null;
}

async function requestSpeech(text, { key, model, voice }) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      modalities: ["text", "audio"],
      audio: { voice, format: "pcm16" },
      stream: true,
      temperature: 0,
      // Hard cap so a runaway answer cannot produce minutes of audio (or cost).
      max_tokens: Math.ceil(maxSecondsFor(text) * 25 + 60),
      messages: [
        { role: "system", content: systemFor(text) },
        { role: "user", content: "Record the line now." },
      ],
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Narration failed (${res.status}): ${detail.slice(0, 200)}`);
  }

  // Parse the server-sent events and collect base64 audio chunks.
  let pending = "";
  const chunks = [];
  let transcript = "";
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
      try {
        const audio = JSON.parse(line.slice(6))?.choices?.[0]?.delta?.audio;
        // Decode each chunk separately: base64 chunks carry their own padding.
        if (audio?.data) chunks.push(Buffer.from(audio.data, "base64"));
        if (audio?.transcript) transcript += audio.transcript;
      } catch {
        // keep-alive comments and partial lines are ignored
      }
    }
  }
  const pcm = trimSilence(Buffer.concat(chunks));
  if (!pcm.length) throw new Error("Narration returned no audio");
  return { pcm, transcript, seconds: pcm.length / BYTES_PER_SECOND };
}
