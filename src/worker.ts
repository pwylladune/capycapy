import manifest from "../data/capybaras.json" with { type: "json" };
import { createApp } from "./app.ts";
import type { Manifest } from "./types.ts";

// Cloudflare Workers entry. The Worker runs first only for /v1/* (see wrangler.jsonc);
// every other path is served from web/ by Static Assets without invoking the Worker.
const app = createApp(manifest as Manifest);

export default { fetch: app.fetch };
