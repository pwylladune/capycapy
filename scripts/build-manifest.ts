/**
 * Builds data/capybaras.json: a curated index of openly licensed capybara
 * photos from iNaturalist (research-grade observations) and Wikimedia Commons.
 *
 * Only licenses that allow reuse (including commercial reuse) are kept:
 * CC0, public domain, CC BY and CC BY-SA. Every entry carries the attribution
 * its license requires.
 *
 * Two stages:
 *   1. Fetch every candidate into data/candidates.json.
 *   2. Ship only candidates that the vision review (scripts/review-photos.ts,
 *      data/review.json) judged to show a live capybara. Unreviewed photos never ship.
 *
 * Usage: node scripts/build-manifest.ts            # fetch, then filter
 *        node scripts/build-manifest.ts --offline  # re-filter the existing candidates
 */
import { readFile, writeFile } from "node:fs/promises";
import type { Capybara, License, Manifest } from "../src/types.ts";

const USER_AGENT = "capycapy-manifest/1.0 (https://github.com/pwylladune/capycapy)";
const OUT = new URL("../data/capybaras.json", import.meta.url);
const CANDIDATES = new URL("../data/candidates.json", import.meta.url);
const REVIEW = new URL("../data/review.json", import.meta.url);
const EXCLUDE = new URL("../data/exclude.txt", import.meta.url);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (res.ok) return res.json();
    if (attempt >= 4 || (res.status < 500 && res.status !== 429)) {
      throw new Error(`${res.status} ${res.statusText} for ${url}`);
    }
    await sleep(2000 * attempt);
  }
}

const INAT_LICENSES: Record<string, License> = {
  cc0: { code: "CC0-1.0", name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
  "cc-by": { code: "CC-BY-4.0", name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
  "cc-by-sa": { code: "CC-BY-SA-4.0", name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
};

const INAT_BASE_PARAMS = {
  taxon_name: "Hydrochoerus",
  quality_grade: "research",
  photo_license: Object.keys(INAT_LICENSES).join(","),
};

/** Ids of observations matching an annotation, e.g. Alive or Dead = Dead. */
async function inatObservationIds(annotation: Record<string, string>): Promise<Set<number>> {
  const ids = new Set<number>();
  for (let pageNo = 1; ; pageNo++) {
    const params = new URLSearchParams({ ...INAT_BASE_PARAMS, ...annotation, per_page: "200", page: String(pageNo), only_id: "true" });
    const page = await getJson(`https://api.inaturalist.org/v1/observations?${params}`);
    for (const r of page.results) ids.add(r.id);
    await sleep(1100);
    if (page.results.length < 200) return ids;
  }
}

async function fromINaturalist(): Promise<Capybara[]> {
  // A chill feed: no carcasses (Alive or Dead = Dead) and no scat, tracks or bones (Evidence of Presence).
  const skip = new Set([
    ...(await inatObservationIds({ term_id: "17", term_value_id: "19" })),
    ...(await inatObservationIds({ term_id: "22", term_value_id: "25,26,27" })),
  ]);
  const out: Capybara[] = [];
  let idBelow: number | undefined;
  // id_below pagination avoids iNaturalist's 10k-result page window.
  for (;;) {
    const params = new URLSearchParams({
      ...INAT_BASE_PARAMS,
      per_page: "200",
      order_by: "id",
      order: "desc",
    });
    if (idBelow) params.set("id_below", String(idBelow));
    const page = await getJson(`https://api.inaturalist.org/v1/observations?${params}`);
    if (page.results.length === 0) break;
    for (const obs of page.results) {
      if (skip.has(obs.id)) continue;
      // First photo only: it is the observer's chosen lead shot, and later
      // photos are often habitat, tracks or scat.
      const photo = obs.photos?.[0];
      const license = photo && INAT_LICENSES[photo.license_code];
      if (!license || !photo.url) continue;
      const base = photo.url as string; // .../photos/<id>/square.<ext>
      const size = (s: string) => base.replace(/\/square\.(\w+)$/, `/${s}.$1`);
      out.push({
        id: `inat-${photo.id}`,
        source: "inaturalist",
        sourceUrl: `https://www.inaturalist.org/photos/${photo.id}`,
        author: obs.user?.name || obs.user?.login || "Unknown",
        attribution: photo.attribution,
        license,
        width: photo.original_dimensions?.width ?? null,
        height: photo.original_dimensions?.height ?? null,
        images: { small: size("small"), medium: size("medium"), large: size("large"), original: size("original") },
      });
    }
    idBelow = page.results.at(-1).id;
    process.stderr.write(`\rinaturalist: ${out.length}`);
    await sleep(1100); // iNaturalist asks for <= 1 req/s
  }
  process.stderr.write("\n");
  return out;
}

function wikimediaLicense(meta: any): License | null {
  const short: string = meta.LicenseShortName?.value ?? "";
  const url: string = (meta.LicenseUrl?.value ?? "").replace(/^http:/, "https:");
  if (/^(CC0|Public domain)/i.test(short)) {
    return { code: /^CC0/i.test(short) ? "CC0-1.0" : "PDM-1.0", name: short, url: url || "https://creativecommons.org/publicdomain/mark/1.0/" };
  }
  const m = short.match(/^CC BY(-SA)? (\d\.\d)/i);
  if (!m) return null; // excludes NC/ND variants and anything unrecognised
  return { code: `CC-BY${m[1] ? "-SA" : ""}-${m[2]}`, name: short, url };
}

const stripHtml = (s: string) =>
  s.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

// The category also holds range maps, diagrams, tracks, scat and carcasses.
const WIKIMEDIA_TITLE_DENY = /\b(map|range|ranges|distribution|feca|feces|scat|huellas|tracks?|dead|carcass|skull|skeleton|banner)\b|scaveng/i;

/** Wikimedia appends utm_* tracking parameters to imageinfo URLs. */
const stripTracking = (url: string) => url.replace(/\?utm_[^#]*$/, "");

// Wikimedia only renders thumbnails at standard widths, so ask for each one.
const WIKIMEDIA_WIDTHS = { small: 330, medium: 960, large: 1920 } as const;

async function fromWikimedia(): Promise<Capybara[]> {
  const byPage = new Map<number, Capybara>();
  for (const [size, width] of Object.entries(WIKIMEDIA_WIDTHS) as [keyof typeof WIKIMEDIA_WIDTHS, number][]) {
    let cont: Record<string, string> = {};
    do {
      const params = new URLSearchParams({
        action: "query",
        format: "json",
        generator: "categorymembers",
        gcmtitle: "Category:Hydrochoerus hydrochaeris",
        gcmtype: "file",
        gcmlimit: "50",
        prop: "imageinfo",
        iiprop: "url|size|mime|extmetadata",
        iiurlwidth: String(width),
        ...cont,
      });
      const page = await getJson(`https://commons.wikimedia.org/w/api.php?${params}`);
      for (const p of Object.values<any>(page.query?.pages ?? {})) {
        const info = p.imageinfo?.[0];
        // Photos only: on Commons, PNGs in this category are almost all maps and figures.
        if (!info || info.mime !== "image/jpeg" || WIKIMEDIA_TITLE_DENY.test(p.title.replace(/_/g, " "))) continue;
        let entry = byPage.get(p.pageid);
        if (!entry) {
          const license = wikimediaLicense(info.extmetadata);
          if (!license) continue;
          const author = stripHtml(info.extmetadata.Artist?.value ?? "") || "Unknown";
          entry = {
            id: `wm-${p.pageid}`,
            source: "wikimedia",
            sourceUrl: info.descriptionurl,
            author,
            attribution: `${author}, ${license.name}, via Wikimedia Commons`,
            license,
            width: info.width,
            height: info.height,
            images: { small: stripTracking(info.url), medium: stripTracking(info.url), large: stripTracking(info.url), original: stripTracking(info.url) },
          };
          byPage.set(p.pageid, entry);
        }
        // thumburl falls back to the original when it is narrower than `width`.
        entry.images[size] = stripTracking(info.thumburl ?? info.url);
      }
      cont = page.continue ?? {};
      await sleep(250);
    } while (Object.keys(cont).length);
  }
  process.stderr.write(`wikimedia: ${byPage.size}\n`);
  return [...byPage.values()];
}

const byId = (a: Capybara, b: Capybara) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

let candidates: Capybara[];
if (process.argv.includes("--offline")) {
  candidates = (JSON.parse(await readFile(CANDIDATES, "utf8")) as Manifest).capybaras;
} else {
  // Sorted by id so diffs are reviewable and feed order is stable.
  candidates = [...(await fromINaturalist()), ...(await fromWikimedia())].sort(byId);
  const out: Manifest = { generatedAt: new Date().toISOString(), count: candidates.length, capybaras: candidates };
  await writeFile(CANDIDATES, JSON.stringify(out, null, 0) + "\n");
}

// data/exclude.txt: one id per line, "#" starts a comment. For removals reported by people.
const excluded = new Set(
  (await readFile(EXCLUDE, "utf8").catch(() => ""))
    .split("\n")
    .map((line) => line.replace(/#.*/, "").trim())
    .filter(Boolean),
);
const review: Record<string, { keep: boolean }> = JSON.parse(await readFile(REVIEW, "utf8").catch(() => "{}"));
const unreviewed = candidates.filter((c) => !review[c.id]).length;
const capybaras = candidates.filter((c) => !excluded.has(c.id) && review[c.id]?.keep === true);

const manifest: Manifest = { generatedAt: new Date().toISOString(), count: capybaras.length, capybaras };
await writeFile(OUT, JSON.stringify(manifest, null, 0) + "\n");
console.log(`wrote ${capybaras.length} of ${candidates.length} candidates to ${OUT.pathname}`);
if (unreviewed) console.log(`${unreviewed} candidates are unreviewed and were left out; run node scripts/review-photos.ts`);
