const capybara = {
  type: "object",
  required: ["id", "source", "sourceUrl", "author", "attribution", "license", "width", "height", "images"],
  properties: {
    id: { type: "string", example: "inat-758878869" },
    source: { type: "string", enum: ["inaturalist", "wikimedia"] },
    sourceUrl: { type: "string", format: "uri", description: "Page where the photo and its license are published." },
    author: { type: "string" },
    attribution: { type: "string", description: "Show this with the image; the license requires it (except CC0/public domain)." },
    license: {
      type: "object",
      required: ["code", "name", "url"],
      properties: {
        code: { type: "string", example: "CC-BY-4.0" },
        name: { type: "string", example: "CC BY 4.0" },
        url: { type: "string", format: "uri" },
      },
    },
    width: { type: ["integer", "null"] },
    height: { type: ["integer", "null"] },
    images: {
      type: "object",
      required: ["small", "medium", "large", "original"],
      properties: Object.fromEntries(["small", "medium", "large", "original"].map((k) => [k, { type: "string", format: "uri" }])),
    },
  },
} as const;

const problem = {
  description: "Problem details (RFC 9457)",
  content: {
    "application/problem+json": {
      schema: {
        type: "object",
        properties: { type: { type: "string" }, status: { type: "integer" }, title: { type: "string" }, detail: { type: "string" } },
      },
    },
  },
};

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Capycapy API",
    version: "1.0.0",
    description:
      "An endless feed of openly licensed capybara photos. Image licenses vary per photo (CC0, public domain, CC BY, CC BY-SA); always display `attribution`.",
    license: { name: "MIT (code)", identifier: "MIT" },
  },
  servers: [{ url: "/" }],
  paths: {
    "/v1/capybaras": {
      get: {
        summary: "Endless feed of capybaras",
        description:
          "Returns a page of capybaras and a `nextCursor`. Following `nextCursor` never ends: the collection is reshuffled for each lap. Pass `seed` to get a reproducible feed; omit both `seed` and `cursor` for a random one.",
        parameters: [
          { name: "cursor", in: "query", schema: { type: "string" }, description: "Opaque cursor from a previous page. Excludes `seed`." },
          { name: "seed", in: "query", schema: { type: "string", pattern: "^[A-Za-z0-9_.-]{1,64}$" }, description: "Starts a reproducible feed. Excludes `cursor`." },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 10 } },
        ],
        responses: {
          "200": {
            description: "A page of the feed",
            headers: { Link: { schema: { type: "string" }, description: 'rel="next" link' } },
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["data", "nextCursor", "links"],
                  properties: {
                    data: { type: "array", items: { $ref: "#/components/schemas/Capybara" } },
                    nextCursor: { type: "string" },
                    links: { type: "object", properties: { next: { type: "string" } } },
                  },
                },
              },
            },
          },
          "400": problem,
        },
      },
    },
    "/v1/capybaras/{id}": {
      get: {
        summary: "One capybara by id",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "The capybara",
            content: {
              "application/json": {
                schema: { type: "object", properties: { data: { $ref: "#/components/schemas/Capybara" } } },
              },
            },
          },
          "404": problem,
        },
      },
    },
    "/v1/health": {
      get: { summary: "Liveness and collection size", responses: { "200": { description: "OK" } } },
    },
  },
  components: { schemas: { Capybara: capybara } },
} as const;
