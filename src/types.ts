export interface License {
  /** SPDX-style identifier, e.g. "CC-BY-4.0". */
  code: string;
  /** Human-readable name as published by the source. */
  name: string;
  url: string;
}

export interface Capybara {
  /** Stable id: "inat-<photoId>" or "wm-<pageId>". */
  id: string;
  source: "inaturalist" | "wikimedia";
  /** Page where the photo, its author and its license are published. */
  sourceUrl: string;
  author: string;
  /** Attribution text that satisfies the license; show it with the image. */
  attribution: string;
  license: License;
  width: number | null;
  height: number | null;
  images: { small: string; medium: string; large: string; original: string };
}

export interface Manifest {
  generatedAt: string;
  count: number;
  capybaras: Capybara[];
}
