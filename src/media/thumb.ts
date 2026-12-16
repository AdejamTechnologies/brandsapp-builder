/**
 * Ask the media route for a small copy of an image.
 *
 * A blog author's avatar is a 30-40px circle, and the byline was serving the
 * full upload — commonly 1600px — on every post, in every list. On a Nigerian
 * phone connection that is the single most wasteful thing a public page did.
 *
 * Appends `?w=` for OUR OWN media URLs only. An external avatar (a Gravatar,
 * an OAuth provider's CDN) is returned untouched: adding a parameter another
 * host does not understand achieves nothing and can bust its cache.
 *
 * Where no stored copy exists at that width — an image uploaded before copies
 * were kept, one whose derive failed, one smaller than the width asked for —
 * the route serves the original, exactly as it always did. Never an error.
 */

/**
 * Widths the media route accepts. Anything else is ignored there.
 *
 * Re-exported from lib/media/derived.ts rather than listed again: that file is
 * what the upload path derives and what the serving route resolves, so a
 * second list here could ask for a width nothing ever makes.
 */
import type { DerivedWidth } from "./derived"
import { ORIGINAL_MAX_DIM } from "./derived"

export { DERIVED_WIDTHS as THUMB_WIDTHS } from "./derived"
export type { DerivedWidth as ThumbWidth } from "./derived"

/**
 * This brand's own Bunny photo zone, when photos are served from it (14 Dec
 * 2026). In the browser it comes from the `<meta name="ba-media-cdn">` the
 * brand's Worker writes into every page; on the server, from the Worker's own
 * setting, so server-rendered and browser-rendered pages agree.
 */
let cdnHostMemo: string | null | undefined
export function mediaCdnHost(): string | null {
  if (cdnHostMemo !== undefined) return cdnHostMemo
  let host: string | null = null
  if (typeof document !== "undefined") {
    host =
      document
        .querySelector('meta[name="ba-media-cdn"]')
        ?.getAttribute("content") ?? null
  } else {
    host =
      (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env?.MEDIA_CDN_HOST ?? null
  }
  cdnHostMemo = host && /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(host) ? host : null
  return cdnHostMemo
}

/** For tests only. */
export function resetMediaCdnHost(): void {
  cdnHostMemo = undefined
}

/**
 * A PUBLIC photo's address on this brand's photo zone, or the address as it
 * was. Private files (and anything carrying a token or another query) are
 * never moved: the zone only serves public files.
 *
 *   https://shop.x/api/media/tenants/acme/public/a.jpg?w=384
 *     → https://ba-media-acme.b-cdn.net/tenants/acme/public/a.jpg?w=384
 */
export function viaMediaCdn(url: string, host: string | null = mediaCdnHost()): string {
  if (!host) return url
  const m = /^(?:https?:\/\/[^/]+)?\/api\/media\/(tenants\/[a-z0-9][a-z0-9-]*\/public\/[^?#]+)(\?w=\d+)?$/i.exec(url)
  if (!m || m[1]!.includes("..")) return url
  return `https://${host}/${m[1]}${m[2] ?? ""}`
}

export function thumbUrl(
  url: string | null | undefined,
  width: DerivedWidth
): string | null {
  if (!url) return null
  // Our media route, absolute or relative. Anything else is somebody else's.
  const isOurs = url.startsWith("/api/media/") || url.includes("/api/media/")
  if (!isOurs) return url
  // Leave an existing query alone rather than guessing how to merge: a signed
  // private URL carries a token, and rewriting it would break the signature.
  if (url.includes("?")) return `${url}&w=${width}`
  // A public photo goes through the brand's photo zone when that is on.
  return viaMediaCdn(`${url}?w=${width}`)
}

/**
 * `src` + `srcSet` + `sizes` for one of OUR images, so the browser picks the
 * smallest stored copy that is sharp on this screen (14 Dec 2026).
 *
 * Shop pages used to send the full upload (up to 2560px) for a product card
 * that is ~180px wide on a phone. The WebP copies at 192/384/768 already
 * exist for every image uploaded since copies were kept; this asks for them.
 *
 * The original is listed last as the large candidate (labelled at the stored
 * maximum, ORIGINAL_MAX_DIM). A big screen that needs more than 768px still
 * gets it, and an image with no copies yet falls back to the original at every
 * width — the route serves the original when a copy is missing. Never an error.
 *
 * Somebody else's URL (a stock photo, an OAuth avatar) comes back as plain
 * `src`: their host does not understand `?w=`.
 */
const SRCSET_WIDTHS = [192, 384, 768] as const

export function responsiveImage(
  url: string | null | undefined,
  sizes: string
): { src: string | undefined; srcSet?: string; sizes?: string } {
  if (!url) return { src: undefined }
  const isOurs = url.startsWith("/api/media/") || url.includes("/api/media/")
  if (!isOurs) return { src: url }
  // The original, on the brand's photo zone when that is on (thumbUrl does
  // the same for each copy).
  const original = viaMediaCdn(url)
  const srcSet = [
    ...SRCSET_WIDTHS.map((w) => `${thumbUrl(url, w)} ${w}w`),
    `${original} ${ORIGINAL_MAX_DIM}w`,
  ].join(", ")
  return { src: original, srcSet, sizes }
}
