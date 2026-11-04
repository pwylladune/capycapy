# capycapy

An open-source API that serves an endless feed of openly licensed capybara photos.

Live: **https://capycapy-4e0z.netlify.app** (demo feed) · [API spec](https://capycapy-4e0z.netlify.app/v1/openapi.json)

- **1,800+ photos** from [iNaturalist](https://www.inaturalist.org) (research-grade observations) and [Wikimedia Commons](https://commons.wikimedia.org).
- **Only reusable licenses**: CC0, public domain, CC BY and CC BY-SA. No NC or ND images.
- **Every photo carries its attribution**, source page and license.
- **Endless**: follow `nextCursor` forever. The collection is reshuffled on every lap.
- **Stateless and cacheable**: a cursor fully determines its page.

## API

Base path: `/v1`. Full spec: [`/v1/openapi.json`](src/openapi.ts) (OpenAPI 3.1).

### `GET /v1/capybaras`

| Query | Description |
|---|---|
| `limit` | Page size, 1–50 (default 10). |
| `seed` | Start a reproducible feed (`[A-Za-z0-9_.-]{1,64}`). Omit for a random one. |
| `cursor` | Continue a feed, using `nextCursor` from the previous page. Can't be combined with `seed`. |

```bash
curl 'https://capycapy-4e0z.netlify.app/v1/capybaras?limit=1&seed=chill'
```

```json
{
  "data": [
    {
      "id": "inat-442661970",
      "source": "inaturalist",
      "sourceUrl": "https://www.inaturalist.org/photos/442661970",
      "author": "Ña Bárbara",
      "attribution": "(c) Ña Bárbara, some rights reserved (CC BY)",
      "license": { "code": "CC-BY-4.0", "name": "CC BY 4.0", "url": "https://creativecommons.org/licenses/by/4.0/" },
      "width": 2048,
      "height": 1537,
      "images": {
        "small": "https://inaturalist-open-data.s3.amazonaws.com/photos/442661970/small.jpeg",
        "medium": "…/medium.jpeg",
        "large": "…/large.jpeg",
        "original": "…/original.jpeg"
      }
    }
  ],
  "nextCursor": "MToxOmNoaWxs",
  "links": { "next": "/v1/capybaras?cursor=MToxOmNoaWxs&limit=1" }
}
```

The `next` link is also sent as a `Link: <…>; rel="next"` header. Cursors are opaque. They stay valid across deploys, but if the collection changes, the order after that point changes too.

### `GET /v1/capybaras/{id}`

One capybara by `id`. Returns 404 if it doesn't exist.

### `GET /v1/health`

`{ "status": "ok", "count": 1851, "generatedAt": "…" }`

### Errors

Errors use [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) `application/problem+json`:

```json
{ "type": "about:blank", "status": 400, "title": "Invalid limit", "detail": "limit must be an integer from 1 to 50" }
```

### Using the images

Images are hotlinked from iNaturalist's AWS Open Data bucket and Wikimedia's servers; the API never proxies them. **You must show `attribution` (linked to `sourceUrl`) wherever you show a photo**, except for CC0 and public-domain photos, where it's courteous but not required. CC BY-SA photos also require derivatives to be shared under the same license.

### Stability

`/v1` is stable. Fields may be added, but none will be removed or change meaning within `v1`. Breaking changes go to `/v2`.

## Running it

Requires Node 22.18 or later.

```bash
npm install
npm test             # unit + HTTP contract + manifest license checks
npm run typecheck
npx netlify-cli dev  # API on /v1, demo feed on /
```

Deploy by connecting the repository to Netlify; `netlify.toml` has the settings.

## The photo collection

`data/capybaras.json` is generated, not hand-edited. Building it takes two steps:

```bash
npm run build:manifest           # 1. fetch candidates into data/candidates.json, then filter
npm run review:photos            # 2. vision review of new candidates into data/review.json
npm run build:manifest -- --offline   # 3. re-filter with the new verdicts
```

[`scripts/build-manifest.ts`](scripts/build-manifest.ts) collects candidates from these sources:

- **iNaturalist**: the lead photo of each research-grade *Hydrochoerus* observation. It skips observations annotated as dead or as scat, tracks or bones.
- **Wikimedia Commons**: JPEGs in [Category:Hydrochoerus hydrochaeris](https://commons.wikimedia.org/wiki/Category:Hydrochoerus_hydrochaeris), except range maps, tracks and similar.

iNaturalist accepts scat, footprints, carcasses and habitat shots as evidence of a species, and most of them aren't annotated. So **only photos that a vision review judged to show a live capybara ship**. [`scripts/review-photos.ts`](scripts/review-photos.ts) asks a local [Ollama](https://ollama.com) vision model (`qwen2.5vl:7b` by default; set `REVIEW_MODEL` to change it) and caches each verdict in [`data/review.json`](data/review.json). Unreviewed photos are left out, and a test enforces this.

To remove a photo the review missed (wrong animal, distressing, license problem), add its id to [`data/exclude.txt`](data/exclude.txt) with a reason, then run `npm run build:manifest -- --offline`.

## License

Code: [MIT](LICENSE). Each photo keeps its own license, which the API returns with it.
