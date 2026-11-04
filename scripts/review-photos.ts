/**
 * Vision review: asks a local Ollama vision model whether each photo shows a
 * live capybara as its subject, and caches the verdicts in data/review.json.
 *
 * iNaturalist accepts scat, tracks, carcasses and habitat shots as evidence of
 * a species, and most of them are never annotated, so metadata filters miss
 * them. build-manifest.ts only ships photos with a "keep" verdict here.
 *
 * Usage: node scripts/review-photos.ts [--ids id1,id2] [--limit N] [--recheck]
 * Needs Ollama on localhost:11434 with the model below pulled.
 */
import { readFile, writeFile } from "node:fs/promises";
import type { Capybara, Manifest } from "../src/types.ts";

export const MODEL = process.env.REVIEW_MODEL ?? "qwen2.5vl:7b";
const OLLAMA = process.env.OLLAMA_URL ?? "http://localhost:11434";
const CANDIDATES = new URL("../data/candidates.json", import.meta.url);
const REVIEW = new URL("../data/review.json", import.meta.url);

export const SUBJECTS = ["live_capybara", "scat", "tracks", "dead_animal", "no_capybara_visible", "other_animal", "other"] as const;

export interface Verdict {
  keep: boolean;
  subject: (typeof SUBJECTS)[number];
  model: string;
}

const PROMPT = `You are filtering photos for a relaxing slideshow of capybaras.
Look at the photo and answer in JSON with one field "subject", one of:
- "live_capybara": at least one living capybara is clearly visible and is the main subject (not a tiny speck in a landscape)
- "scat": droppings, dung or feces are the main subject
- "tracks": footprints or tracks in mud, sand or soil
- "dead_animal": a dead capybara, carcass, skull, bones or roadkill
- "no_capybara_visible": landscape, water, vegetation or a camera-trap frame with no clearly visible capybara
- "other_animal": the main subject is a different animal
- "other": anything else
Answer only the JSON.`;

async function classify(c: Capybara): Promise<Verdict> {
  const img = await fetch(c.images.medium);
  if (!img.ok) throw new Error(`image ${img.status} for ${c.id}`);
  const b64 = Buffer.from(await img.arrayBuffer()).toString("base64");
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      format: { type: "object", properties: { subject: { type: "string", enum: SUBJECTS } }, required: ["subject"] },
      options: { temperature: 0 },
      messages: [{ role: "user", content: PROMPT, images: [b64] }],
    }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${await res.text()}`);
  const subject = JSON.parse((await res.json()).message.content).subject;
  if (!SUBJECTS.includes(subject)) throw new Error(`unexpected subject ${subject} for ${c.id}`);
  return { keep: subject === "live_capybara", subject, model: MODEL };
}

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const recheck = args.includes("--recheck");

const { capybaras } = JSON.parse(await readFile(CANDIDATES, "utf8")) as Manifest;
const review: Record<string, Verdict> = JSON.parse(await readFile(REVIEW, "utf8").catch(() => "{}"));

let todo = capybaras.filter((c) => recheck || !review[c.id]);
const ids = opt("--ids")?.split(",");
if (ids) todo = capybaras.filter((c) => ids.includes(c.id));
if (opt("--limit")) todo = todo.slice(0, Number(opt("--limit")));

const save = () =>
  writeFile(REVIEW, JSON.stringify(Object.fromEntries(Object.entries(review).sort(([a], [b]) => (a < b ? -1 : 1))), null, 0) + "\n");

let done = 0;
const started = Date.now();
for (const c of todo) {
  try {
    review[c.id] = await classify(c);
  } catch (err) {
    console.error(`\n${c.id}: ${(err as Error).message}`);
    continue;
  }
  done++;
  if (done % 25 === 0) await save();
  const rate = (Date.now() - started) / done;
  process.stderr.write(`\r${done}/${todo.length}  ~${Math.round(((todo.length - done) * rate) / 60000)} min left   `);
}
await save();
const kept = Object.values(review).filter((v) => v.keep).length;
console.log(`\nreviewed ${done}; ${kept}/${Object.keys(review).length} keep`);
