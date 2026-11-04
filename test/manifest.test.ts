import { describe, expect, it } from "vitest";
import data from "../data/capybaras.json" with { type: "json" };
import reviewData from "../data/review.json" with { type: "json" };
import type { Manifest } from "../src/types.ts";

const manifest = data as Manifest;
const review = reviewData as Record<string, { keep: boolean; subject: string }>;
// Licenses that allow reuse, including commercial reuse. NC/ND must never ship.
const ALLOWED = /^(CC0-1\.0|PDM-1\.0|CC-BY(-SA)?-\d\.\d)$/;

describe("data/capybaras.json", () => {
  it("is non-empty and counted correctly", () => {
    expect(manifest.capybaras.length).toBeGreaterThan(1000);
    expect(manifest.count).toBe(manifest.capybaras.length);
  });

  it("has unique ids, sorted", () => {
    const ids = manifest.capybaras.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(ids.toSorted());
  });

  // iNaturalist "evidence" photos (scat, tracks, carcasses, empty habitat) are rarely annotated,
  // so only photos a vision review judged to show a live capybara may ship.
  it("only ships photos reviewed as showing a live capybara", () => {
    for (const c of manifest.capybaras) {
      expect(review[c.id], `${c.id} has no review verdict`).toBeDefined();
      expect(review[c.id]!.subject, c.id).toBe("live_capybara");
      expect(review[c.id]!.keep, c.id).toBe(true);
    }
  });

  it("only ships reusable licenses with attribution and https URLs", () => {
    for (const c of manifest.capybaras) {
      expect(c.license.code, c.id).toMatch(ALLOWED);
      expect(c.attribution.length, c.id).toBeGreaterThan(0);
      for (const url of [c.sourceUrl, c.license.url, ...Object.values(c.images)]) {
        expect(url, c.id).toMatch(/^https:\/\//);
        expect(url, c.id).not.toContain("utm_");
      }
    }
  });
});
