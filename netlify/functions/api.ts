import { handle } from "hono/netlify";
import manifest from "../../data/capybaras.json" with { type: "json" };
import { createApp } from "../../src/app.ts";
import type { Manifest } from "../../src/types.ts";

export default handle(createApp(manifest as Manifest));

export const config = { path: "/v1/*" };
