import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Context } from "hono";
import type { Capybara, Manifest } from "./types.ts";
import { decodeCursor, encodeCursor, InvalidCursorError, isValidSeed, MAX_SEED_LENGTH, page } from "./feed.ts";
import { openapi } from "./openapi.ts";

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;

/** RFC 9457 problem details. */
function problem(c: Context, status: 400 | 404, title: string, detail: string) {
  c.header("Content-Type", "application/problem+json");
  c.header("Cache-Control", "no-store");
  return c.body(JSON.stringify({ type: "about:blank", status, title, detail }), status);
}

const randomSeed = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

export function createApp(manifest: Manifest) {
  const items: readonly Capybara[] = manifest.capybaras;
  const byId = new Map(items.map((c) => [c.id, c]));

  const app = new Hono().basePath("/v1");
  // Netlify added this to function responses implicitly; Workers does not.
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
  });
  app.use("*", cors({ origin: "*", allowMethods: ["GET", "OPTIONS"], exposeHeaders: ["Link"] }));

  app.get("/capybaras", (c) => {
    const cursorParam = c.req.query("cursor");
    const seedParam = c.req.query("seed");
    const limitParam = c.req.query("limit");

    const limit = limitParam === undefined ? DEFAULT_LIMIT : Number(limitParam);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      return problem(c, 400, "Invalid limit", `limit must be an integer from 1 to ${MAX_LIMIT}`);
    }
    if (cursorParam !== undefined && seedParam !== undefined) {
      return problem(c, 400, "Invalid query", "pass either cursor or seed, not both");
    }
    if (seedParam !== undefined && !isValidSeed(seedParam)) {
      return problem(c, 400, "Invalid seed", `seed must be 1-${MAX_SEED_LENGTH} characters of [A-Za-z0-9_.-]`);
    }

    let seed: string;
    let offset: number;
    try {
      ({ seed, offset } = cursorParam !== undefined ? decodeCursor(cursorParam) : { seed: seedParam ?? randomSeed(), offset: 0 });
    } catch (err) {
      if (err instanceof InvalidCursorError) return problem(c, 400, "Invalid cursor", err.message);
      throw err;
    }
    if (!Number.isSafeInteger(offset + 2 * limit)) {
      return problem(c, 400, "Invalid cursor", "cursor offset is out of range");
    }

    const data = page(items, seed, offset, limit);
    const nextCursor = encodeCursor({ seed, offset: offset + limit });
    const next = `/v1/capybaras?cursor=${nextCursor}${limitParam !== undefined ? `&limit=${limit}` : ""}`;

    // A cursor or explicit seed fully determines the page; a fresh random feed does not.
    const deterministic = cursorParam !== undefined || seedParam !== undefined;
    c.header("Cache-Control", deterministic ? "public, max-age=300, s-maxage=86400" : "no-store");
    c.header("Link", `<${next}>; rel="next"`);
    return c.json({ data, nextCursor, links: { next } });
  });

  app.get("/capybaras/:id", (c) => {
    const capybara = byId.get(c.req.param("id"));
    if (!capybara) return problem(c, 404, "Not found", `no capybara with id ${c.req.param("id")}`);
    c.header("Cache-Control", "public, max-age=3600, s-maxage=86400");
    return c.json({ data: capybara });
  });

  app.get("/openapi.json", (c) => c.json(openapi));

  app.get("/health", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ status: "ok", count: items.length, generatedAt: manifest.generatedAt });
  });

  app.notFound((c) => problem(c, 404, "Not found", `no route for ${c.req.method} ${c.req.path}`));

  return app;
}
