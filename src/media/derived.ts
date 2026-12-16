/**
 * The rules for an image's smaller copies, in one place.
 *
 * Pure: no database, no storage, no browser. The upload path, the serving
 * route, the delete path and the visibility flip all read their constants and
 * their decisions from here, so there is one answer to "which widths" and
 * "which files may be shrunk" rather than four that drift apart.
 *
 * WHY THESE EXIST AT ALL: a blog author's avatar is a 30-40px circle and was
 * being served the full upload — commonly 1600px and sometimes 4096px — on
 * every byline, on every post in a list. On a Nigerian phone connection that
 * was the single most wasteful thing a public page did.
 *
 * WHY WE DERIVE RATHER THAN TRANSFORM PER REQUEST: the edge platform bills a
 * "unique transformation" once per CALENDAR MONTH per image-and-parameter
 * pair, which means re-renting the same unchanged catalogue every month for as
 * long as it exists. Deriving once and storing the result costs storage, which
 * is already metered per brand and billed through.
 */

/**
 * The widths the serving route will answer, and nothing else.
 *
 * Clamped to a small set rather than honouring any number: an open width
 * parameter is a cache-buster, and it is a way to make us render and store a
 * thousand copies of one file on request.
 *
 * SAFE TO EXTEND. Adding a width here makes every NEW upload carry it at once;
 * images already stored have no copy at that width yet, so the route serves
 * their original — the behaviour before any of this existed, never an error.
 * `apps.media.derivatives.missing` then lists what has not caught up, for a
 * backfill at leisure.
 */
export const DERIVED_WIDTHS = [48, 96, 192, 384, 768] as const
export type DerivedWidth = (typeof DERIVED_WIDTHS)[number]

/**
 * The longest edge we keep of an uploaded image, in pixels.
 *
 * The browser downscales to this before a byte leaves, which is why a 10MB
 * phone photo arrives as under 1MB instead of failing halfway up a mobile
 * connection.
 *
 * ONE-WAY FOR ANYTHING ALREADY STORED, which is why it is set generously.
 * No copy can ever be larger than the original we kept, so a width above this
 * can never be derived for an image uploaded under it; raising it later helps
 * new uploads only. 2048 would cover every layout we serve today — the widest
 * derived copy is 768, and a 2x retina screen on a 1024px column needs 2048 —
 * but the only case above it is a full-bleed hero at 2x on a large desktop,
 * and 2560 buys that for about 50% more bytes on the originals that get
 * capped at all. Storage is metered per brand and billed through; a one-way
 * door is not.
 *
 * Images already in storage were never capped (nothing re-processes them),
 * and files whose exact pixels were paid for are exempt entirely — a private
 * download, an ebook's own art. See `isCappable`.
 */
export const ORIGINAL_MAX_DIM = 2560

/**
 * Every derived COPY is webp: smaller at the same quality, and decorative —
 * it is served from our own route with storage's own content type, so nothing
 * has to negotiate it.
 *
 * The ORIGINAL keeps its own format. A jpeg stays a jpeg and a png stays a
 * png, because the original is the file other things point at: a favicon, a
 * PWA manifest icon that declares `image/png`, and an Open Graph image that
 * some social scrapers still will not render as webp. Re-encoding those to
 * save a few KB would trade a visible brand asset for an invisible gain.
 */
export const DERIVED_CONTENT_TYPE = "image/webp"

/**
 * Raster photographs only.
 *
 * Deliberately NOT here:
 *   image/gif  — re-encoding drops every frame but the first, so an animation
 *                would silently become a still.
 *   image/svg+xml — vector: it already scales, and rasterising it to 48px is
 *                strictly worse than sending the source.
 *   image/avif — decode support in a canvas is still uneven; it is already
 *                small enough that shrinking it buys little.
 */
const DERIVABLE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
])

/** Can smaller copies of this file be made at all? */
export function isDerivableImage(contentType: string | null | undefined): boolean {
  if (!contentType) return false
  return DERIVABLE_TYPES.has(contentType.toLowerCase().split(";")[0]!.trim())
}

/**
 * Should the ORIGINAL be downscaled on the way in?
 *
 * Two exemptions, and both are about a file whose exact pixels were paid for
 * or relied on:
 *
 *   PRIVATE — a public image is a page asset; a private one is a download, an
 *   attachment or a document. A print-resolution poster a customer bought is
 *   private, and handing them 2560px of the 6000px file they paid for is not
 *   an optimisation, it is selling them something else.
 *
 *   ebook — the one app whose images ARE the product even when public (cover
 *   art, interior plates).
 *
 * Note what is NOT needed here: a branding exemption. `capOriginal` never
 * changes an image's FORMAT, so a favicon, a PWA icon or an Open Graph image
 * keeps its own type and only loses pixels it had above the cap — which for
 * any of those is none, because none of them is over 2560px to begin with.
 * That is deliberate: a format list would be a list to forget to update.
 */
export function isCappable(
  contentType: string | null | undefined,
  appSource?: string | null,
  visibility?: string | null
): boolean {
  if (!isDerivableImage(contentType)) return false
  if (visibility === "private") return false
  if (appSource === "ebook") return false
  return true
}

/** The requested width, if it is one we serve. Anything else is ignored. */
export function pickDerivedWidth(raw: unknown): DerivedWidth | null {
  const n = Number(raw)
  if (!Number.isFinite(n)) return null
  return (DERIVED_WIDTHS as readonly number[]).includes(n)
    ? (n as DerivedWidth)
    : null
}

/**
 * The widths worth deriving for an image of a given natural width.
 *
 * Never upscale: a 200px logo has no business being stored again at 384 and
 * 768. Those copies would be larger than the original and serve a worse image,
 * so the route is left to fall back to the original for them.
 */
export function widthsFor(naturalWidth: number): DerivedWidth[] {
  return DERIVED_WIDTHS.filter((w) => w < naturalWidth)
}
