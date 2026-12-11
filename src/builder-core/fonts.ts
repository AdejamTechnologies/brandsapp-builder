/**
 * Web-font registry + resolution for the Doc theme. The theme stores a font NAME
 * ("Poppins", "Playfair Display", "" = system) for `display` and `body`; this maps
 * a name → a real CSS stack (always ending in a clean system fallback, never an
 * accidental serif) and the Google Fonts spec to load. One source of truth shared
 * by the renderer (CSS vars), the editor canvas/preview, and the tenant SSR (link).
 */

import type { ThemeTokens } from "./schema"

const SYSTEM_SANS =
  "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const SYSTEM_SERIF = "ui-serif, Georgia, Cambria, 'Times New Roman', serif"
/**
 * For a face that IS a system font, which Courier New is.
 *
 * A menu card typeset in Courier is a real art direction and not a mistake —
 * it is the look of a printed carte — and there is nothing to download for it.
 */
const SYSTEM_MONO =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"

interface FontDef {
  family: string
  serif?: boolean
  /** Falls back to the system MONO stack rather than sans or serif. */
  mono?: boolean
  /**
   * Google Fonts `family+weights` spec, e.g. "Inter:wght@400;500;600;700".
   *
   * Absent for a face that is already on the device — there is no stylesheet
   * to load for Courier New, and asking Google for one gets a 400.
   */
  google?: string
}

/** Curated, tasteful set — sans for body/UI, serif/display for headings. */
export const FONTS: Record<string, FontDef> = {
  // sans
  Inter: { family: "Inter", google: "Inter:wght@400;500;600;700;800;900" },
  "DM Sans": { family: "DM Sans", google: "DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700" },
  Poppins: { family: "Poppins", google: "Poppins:wght@400;500;600;700;800" },
  // Jost (11 Dec 2026): Yisha Luxuries' approved design is set in it, light
  // weight throughout, so 300 loads too.
  Jost: { family: "Jost", google: "Jost:wght@300;400;500;600" },
  Montserrat: { family: "Montserrat", google: "Montserrat:wght@400;500;600;700;800" },
  "Space Grotesk": { family: "Space Grotesk", google: "Space+Grotesk:wght@400;500;600;700" },
  "Plus Jakarta Sans": { family: "Plus Jakarta Sans", google: "Plus+Jakarta+Sans:wght@400;500;600;700;800" },
  Manrope: { family: "Manrope", google: "Manrope:wght@400;500;600;700;800" },
  Sora: { family: "Sora", google: "Sora:wght@400;500;600;700;800" },
  Figtree: { family: "Figtree", google: "Figtree:wght@400;500;600;700;800" },
  "Work Sans": { family: "Work Sans", google: "Work+Sans:wght@400;500;600;700;800" },
  // display — heavy and condensed.
  //
  // The registry had none of these, which meant the only "display" choices were
  // five serifs. A property brand, a gym, a festival, a streetwear label — any
  // brand whose headline wants to be a poster rather than an editorial — had
  // nothing to pick, and naming a real face like Anton fell through to Georgia.
  Anton: { family: "Anton", google: "Anton" },
  "Archivo Black": { family: "Archivo Black", google: "Archivo+Black" },
  "Bebas Neue": { family: "Bebas Neue", google: "Bebas+Neue" },
  Oswald: { family: "Oswald", google: "Oswald:wght@400;500;600;700" },
  /**
   * The faces the restaurant designs are drawn in.
   *
   * Added because naming a face the registry does not know fails SILENTLY —
   * `fontStack` returns the system stack and nothing is logged — so a design
   * typeset in Forum and DM Sans came out in system sans, which reads as a
   * careless page rather than a missing font. Four of the five load from
   * Google; Courier New is already on the device.
   */
  Forum: { family: "Forum", serif: true, google: "Forum" },
  "Alfa Slab One": { family: "Alfa Slab One", serif: true, google: "Alfa+Slab+One" },
  "Playwrite CU": { family: "Playwrite CU", google: "Playwrite+CU:wght@100..400" },
  Lato: { family: "Lato", google: "Lato:wght@400;700;900" },
  "Courier New": { family: "Courier New", mono: true },
  // serif / display
  "Playfair Display": { family: "Playfair Display", serif: true, google: "Playfair+Display:wght@500;600;700;800" },
  Lora: { family: "Lora", serif: true, google: "Lora:wght@400;500;600;700" },
  Fraunces: { family: "Fraunces", serif: true, google: "Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700" },
  "DM Serif Display": { family: "DM Serif Display", serif: true, google: "DM+Serif+Display:ital@0;1" },
  "Instrument Serif": { family: "Instrument Serif", serif: true, google: "Instrument+Serif:ital@0;1" },
}

/** Names for the Variables font picker (System first). */
export const FONT_OPTIONS: string[] = Object.keys(FONTS)

const def = (name?: string | null): FontDef | undefined => (name ? FONTS[name.trim()] : undefined)

/**
 * A name → full CSS font-family stack (clean system fallback if unknown).
 *
 * An UNKNOWN name is the dangerous case, and it is silent: the page renders in
 * the fallback with nothing logged, so a generated page that asked for a heavy
 * condensed face comes out in Georgia and reads as bad taste rather than a
 * missing font. Callers that accept a font name from a model should validate it
 * against FONT_OPTIONS first — see the Typography section of the authoring
 * prompt, which lists these names so the model can only pick real ones.
 */
export function fontStack(name?: string | null, serifFallback = false): string {
  const d = def(name)
  if (!d) return serifFallback ? SYSTEM_SERIF : SYSTEM_SANS
  const fallback = d.mono ? SYSTEM_MONO : d.serif ? SYSTEM_SERIF : SYSTEM_SANS
  return `'${d.family}', ${fallback}`
}

/** Is this a face the renderer can actually load? */
export function isKnownFont(name?: string | null): boolean {
  return !!def(name)
}

/** Resolved display/body stacks for the theme (display falls back to serif). */
export function themeFontStacks(theme: ThemeTokens): { display: string; body: string } {
  return {
    display: fontStack(theme.fonts?.display, true),
    body: fontStack(theme.fonts?.body, false),
  }
}

/** One Google Fonts stylesheet URL loading the theme's display + body faces (or
 * null if both are system). Hosts inject this as a <link>/@import. */
export function themeFontHref(theme: ThemeTokens): string | null {
  const specs = new Set<string>()
  for (const name of [theme.fonts?.display, theme.fonts?.body]) {
    const d = def(name)
    // A system face has no spec: asking Google for `family=Courier+New` is a
    // 400, which would take the OTHER face's stylesheet down with it.
    if (d?.google) specs.add(d.google)
  }
  if (specs.size === 0) return null
  const families = [...specs].map((s) => `family=${s}`).join("&")
  return `https://fonts.googleapis.com/css2?${families}&display=swap`
}
