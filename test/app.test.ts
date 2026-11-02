import { describe, expect, it } from "vitest";
import { createApp, MAX_LIMIT } from "../src/app.ts";
import type { Capybara, Manifest } from "../src/types.ts";

const capybara = (i: number): Capybara => ({
  id: `inat-${i}`,
  source: "inaturalist",
  sourceUrl: `https://www.inaturalist.org/photos/${i}`,
  author: "Tester",
  attribution: "(c) Tester, some rights reserved (CC BY)",
  license: { code: "CC-BY-4.0", name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
  width: 100,
  height: 100,
  images: { small: "https://x/s.jpg", medium: "https://x/m.jpg", large: "https://x/l.jpg", original: "https://x/o.jpg" },
});

const manifest: Manifest = { generatedAt: "2026-11-02T00:00:00.000Z", count: 12, capybaras: Array.from({ length: 12 }, (_, i) => capybara(i)) };
const app = createApp(manifest);
const get = (path: string) => app.request(`http://localhost${path}`);

describe("GET /v1/capybaras", () => {
  it("returns a page and a cursor, with defaults", async () => {
    const res = await get("/v1/capybaras");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = await res.json();
    expect(body.data).toHaveLength(10);
    expect(body.links.next).toBe(`/v1/capybaras?cursor=${body.nextCursor}`);
    expect(res.headers.get("link")).toBe(`<${body.links.next}>; rel="next"`);
  });

  it("follows cursors forever, past the end of the collection", async () => {
    let next = "/v1/capybaras?seed=forever&limit=5";
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await get(next);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("public");
      const body = await res.json();
      ids.push(...body.data.map((c: Capybara) => c.id));
      next = body.links.next;
      expect(next).toContain("limit=5");
    }
    expect(ids).toHaveLength(60); // five laps of twelve
    for (let lap = 0; lap < 5; lap++) expect(new Set(ids.slice(lap * 12, lap * 12 + 12)).size).toBe(12);
  });

  it("is reproducible for the same seed", async () => {
    const a = await (await get("/v1/capybaras?seed=same")).json();
    const b = await (await get("/v1/capybaras?seed=same")).json();
    expect(a).toEqual(b);
  });

  it.each([
    ["limit=0", "Invalid limit"],
    [`limit=${MAX_LIMIT + 1}`, "Invalid limit"],
    ["limit=abc", "Invalid limit"],
    ["seed=a%20b", "Invalid seed"],
    [`seed=${"x".repeat(65)}`, "Invalid seed"],
    ["cursor=nope", "Invalid cursor"],
    ["cursor=x&seed=y", "Invalid query"],
    [`cursor=${Buffer.from(`1:${Number.MAX_SAFE_INTEGER}:s`).toString("base64url")}`, "Invalid cursor"],
  ])("rejects %s with problem details", async (query, title) => {
    const res = await get(`/v1/capybaras?${query}`);
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(await res.json()).toMatchObject({ status: 400, title });
  });
});

describe("GET /v1/capybaras/:id", () => {
  it("returns one capybara", async () => {
    const res = await get("/v1/capybaras/inat-3");
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(capybara(3));
  });

  it("404s for unknown ids", async () => {
    const res = await get("/v1/capybaras/inat-999");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
  });
});

describe("other routes", () => {
  it("serves health and openapi", async () => {
    expect(await (await get("/v1/health")).json()).toMatchObject({ status: "ok", count: 12 });
    const spec = await (await get("/v1/openapi.json")).json();
    expect(Object.keys(spec.paths)).toEqual(["/v1/capybaras", "/v1/capybaras/{id}", "/v1/health"]);
  });

  it("404s unknown routes as problem details", async () => {
    const res = await get("/v1/nope");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
  });
});
