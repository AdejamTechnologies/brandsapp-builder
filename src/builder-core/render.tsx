/**
 * The renderer: an AST Doc → { html, css }. Reconstructs the tree from the flat
 * node map, resolves props (defaults ← node.props ← bindings, escaped by control
 * type), resolves styles (style-sources + per-node + responsive → scoped CSS),
 * and renders each module's React Component with `renderToString`. Pure and
 * Worker-safe. See docs/builder-foundation-spec.md §5.
 */

// 24 Nov 2026: presets, interactions, page transitions.
import { MOTION_CSS, pageTransitionCss, stateClasses } from "./motion"
import { createElement, Fragment as RFragment, type ReactNode } from "react"
import { renderToString } from "react-dom/server"

import { animCss, ANIMATION_KEYFRAMES } from "./anim"
import { choreographFor } from "./choreography"
import { truthyProp } from "./advanced"
import { applyBindings, emptyDataContext, type DataContext } from "./binding"
import { escapeByControl } from "./escape"
import { scopeCss } from "./import-css"
import { migrateDoc } from "./migrate"
import type { ModuleDefinition, ModuleRegistry } from "./registry"
import { parseDoc, type Doc, type Node } from "./schema"
import {
  classForNode,
  classForStyle,
  ruleToCss,
  styleRuleToCss,
  themeToCss,
} from "./style"

export type LoopSource = (config: Record<string, unknown>) => Array<Record<string, unknown>>

export interface RenderOptions {
  registry: ModuleRegistry
  data?: DataContext
  isEditor?: boolean
  /** collection sources for the `loop` module (P3). */
  loopSources?: Record<string, LoopSource>
  /**
   * Editor-only: flatten this breakpoint's responsive overrides onto each node's
   * base (props + style) and drop the `@media` rules, so the inline canvas shows the
   * breakpoint's resolved look at ANY window width. Publish rendering leaves this
   * unset and emits real `@media` queries.
   */
  previewBreakpoint?: string
}

export interface RenderResult {
  html: string
  css: string
  /** module names referenced by the doc but not in the registry. */
  missing: string[]
  /** utility-class tokens used — feed to generateUtilityCss for the atomic CSS. */
  classes: string[]
  /** a runtime-driven module is present → inject BUILDER_RUNTIME on the page. */
  usesRuntime: boolean
}

export interface ReactRenderResult {
  /** The live React tree, wrapped in `.bapp-root` (same wrapper the HTML render uses). */
  node: ReactNode
  css: string
  /** module names referenced by the doc but not in the registry. */
  missing: string[]
  /** utility-class tokens used — feed to generateUtilityCss for the atomic CSS. */
  classes: string[]
  /** a runtime-driven module is present → inject BUILDER_RUNTIME on the page. */
  usesRuntime: boolean
}

const ROOT_CLASS = "bapp-root"

class RenderCtx {
  cssParts: string[] = []
  missing: string[] = []
  /** utility-class tokens present in the render (for render-time UnoCSS generation). */
  classes = new Set<string>()
  /** a runtime-driven module (e.g. tabs) is present → host should inject BUILDER_RUNTIME. */
  usesRuntime = false
  /** a node animates → include the shared keyframes. */
  usesAnim = false
  /** Monotonic counter, so theme-driven motion alternates deterministically. */
  motionSeq = 0
  /** The first band on the page plays on load rather than waiting to be scrolled to. */
  sawFirstBand = false
  /** A word-split heading is present → the runtime has to do the splitting. */
  usesSplit = false
  /** Presets or states are present → MOTION_CSS (24 Nov 2026, motion.ts). */
  usesMotion = false
  /** Interactions by node id, shipped as a JSON block for MOTION_RUNTIME. */
  interactions: Record<string, unknown[]> = {}
  /** Nodes another node's interaction points at — they need their `n-<id>` hook. */
  targetIds = new Set<string>()
  /** >0 while rendering inside a linked-component instance → suppress internal
   * editor selection (the instance is an opaque unit; edit via the master). */
  instanceDepth = 0

  /** Editor selection is active only outside component instances. */
  get selectable(): boolean {
    return this.isEditor && this.instanceDepth === 0
  }

  useNodeAnim(node: Node): void {
    if (!node.anim) return
    this.usesAnim = true
    // Both scroll REVEAL and scroll-LINKED motion need the runtime — the first to
    // add `.bapp-in`, the second to write the progress variable each frame.
    if (node.anim.trigger === "scroll" || node.anim.scroll) this.usesRuntime = true
    this.cssParts.push(animCss(node.id, node.anim))
  }
  private seenStyle = new Set<string>()
  private seenNode = new Set<string>()
  constructor(
    readonly doc: Doc,
    readonly registry: ModuleRegistry,
    readonly isEditor: boolean,
    readonly loopSources: Record<string, LoopSource>,
    readonly previewBreakpoint: string | null = null
  ) {
    for (const n of Object.values(doc.nodes)) for (const it of n.on ?? []) for (const t of it.targets ?? []) this.targetIds.add(t)
  }

  useStyleRule(id: string): void {
    if (this.seenStyle.has(id)) return
    this.seenStyle.add(id)
    const rule = this.doc.styles[id]
    if (rule) this.cssParts.push(styleRuleToCss(rule, this.doc.theme.breakpoints))
  }
  useNodeStyle(node: Node): void {
    if (!node.style && !node.responsive) return
    if (this.seenNode.has(node.id)) return
    this.seenNode.add(node.id)
    const context: Record<string, Record<string, string>> = {}
    if (node.responsive) {
      for (const [bp, ov] of Object.entries(node.responsive)) {
        if (ov.style) context[bp] = ov.style
      }
    }
    this.cssParts.push(
      ruleToCss(`.${classForNode(node.id)}`, node.style, context, this.doc.theme.breakpoints)
    )
  }
}

/**
 * Fill in the motion the THEME asks for, on nodes that do not carry their own.
 *
 * This is the whole reason `choreography` is a token rather than something the
 * generators write: it runs over every node of every document on the way to the
 * screen, so an imported block, a hand-built page and a generated one all move
 * the same way, and none of them had to be annotated to get there.
 */
function choreograph(node: Node, ctx: RenderCtx, depth: number): Node {
  const level = ctx.doc.theme.scale?.choreography ?? "none"
  if (level === "none" || ctx.isEditor) return node
  const isBand = node.module === "section" || node.module === "footer"
  const anim = choreographFor({
    level,
    module: node.module,
    classes: node.classes ?? "",
    depth,
    seq: ctx.motionSeq,
    hasAnim: !!node.anim,
    isFirstBand: isBand && depth <= 2 && !ctx.sawFirstBand,
  })
  if (isBand && depth <= 2) ctx.sawFirstBand = true
  if (!anim) return node
  ctx.motionSeq++
  return { ...node, anim }
}

/** Motion attributes for the `.bapp-root` wrapper — read by the runtime. */
function rootMotionAttrs(doc: Doc, ctx: RenderCtx): Record<string, string> {
  const sc = doc.theme.scale
  if (!sc || ctx.isEditor) return {}
  const attrs: Record<string, string> = {}
  if (sc.choreography && sc.choreography !== "none") attrs["data-bapp-choreography"] = sc.choreography
  if (sc.smoothScroll) attrs["data-bapp-smooth"] = ""
  if (Object.keys(attrs).length) ctx.usesRuntime = true
  return attrs
}

function classNamesFor(node: Node, ctx: RenderCtx): string {
  const classes: string[] = []
  for (const sid of node.styleIds) {
    ctx.useStyleRule(sid)
    classes.push(classForStyle(sid))
  }
  if (node.responsive) {
    for (const ov of Object.values(node.responsive)) {
      for (const sid of ov.styleIds ?? []) {
        ctx.useStyleRule(sid)
        classes.push(classForStyle(sid))
      }
    }
  }
  if (node.style || node.responsive) {
    ctx.useNodeStyle(node)
    classes.push(classForNode(node.id))
  }
  if (node.classes) {
    classes.push(node.classes)
    for (const c of node.classes.split(/\s+/)) if (c) ctx.classes.add(c)
  }
  // Entrance animations are publish-only (editor stays static + editable).
  if (node.anim && !ctx.isEditor) {
    classes.push("bapp-anim", classForNode(node.id))
    if (node.anim.trigger === "scroll") classes.push("bapp-reveal")
    if (node.anim.text) {
      classes.push("bapp-split")
      ctx.usesSplit = true
    }
    // Scroll-linked motion needs the runtime to drive its progress variable; the
    // stagger form drives its CHILDREN, so the two hooks are separate.
    if (node.anim.scroll) {
      const s = node.anim.scroll
      if (s.parallax || s.zoom || s.rotate || s.fade || s.tilt || s.depth || s.horizontal) classes.push("bapp-scroll")
      if (s.pointer) classes.push("bapp-pointer")
      if (s.stagger) classes.push("bapp-stagger")
      if (s.pin) classes.push("bapp-pin")
    }
    // A named behaviour (24 Nov 2026, motion.ts). Publish-only, like entrances.
    if (node.anim.preset) {
      classes.push("bapp-fx", `bapp-fx-${node.anim.preset}`)
      ctx.usesMotion = true
    }
    ctx.useNodeAnim(node)
  }
  // States: each look is ordinary utilities behind `data-[bapp-state~=name]:`,
  // so switching is one attribute and the move is a CSS transition. Emitted in
  // the editor too, so the canvas has the rules when a state is previewed.
  if (node.states && Object.keys(node.states).length) {
    classes.push("bapp-stateful", classForNode(node.id))
    for (const c of stateClasses(node.states)) {
      classes.push(c)
      ctx.classes.add(c)
    }
    ctx.usesMotion = true
  }
  if (node.on?.length && !ctx.isEditor) {
    classes.push(classForNode(node.id))
    ctx.interactions[node.id] = node.on
    ctx.usesMotion = true
  }
  if (ctx.targetIds.has(node.id)) classes.push(classForNode(node.id))
  // One node can collect its `n-<id>` hook from several of the above.
  return [...new Set(classes)].join(" ")
}

/**
 * Fold a breakpoint's overrides onto the node's base and clear `responsive`, so the
 * editor previews the breakpoint's look with no `@media` (which wouldn't match an
 * inline canvas). Only used when `previewBreakpoint` is set.
 */
function effectiveNode(node: Node, bp: string | null): Node {
  const ov = bp ? node.responsive?.[bp] : undefined
  if (!ov) return node
  return {
    ...node,
    props: ov.props ? { ...node.props, ...ov.props } : node.props,
    style: ov.style ? { ...(node.style ?? {}), ...ov.style } : node.style,
    styleIds: ov.styleIds ? [...node.styleIds, ...ov.styleIds] : node.styleIds,
    responsive: undefined,
  }
}

/**
 * An image's words when its author left them blank (17 Dec 2026).
 *
 * Yisha's homepage had 18 images with no alt text: every product photo in its
 * product grids, and its logo twice. Both cases already know what the picture
 * is. A photo whose address comes from a listed item (a product in a loop) is
 * a picture OF that item, so it takes the item's name. The brand's own logo is
 * the brand. Anything the author marked decorative, or wrote words for, is left
 * exactly as it is.
 */
function fallbackAlt(
  def: ModuleDefinition,
  node: Node,
  bound: Record<string, unknown>,
  data: DataContext
): string | null {
  if (def.name !== "image") return null
  if (typeof bound.alt === "string" && bound.alt.trim()) return null
  if (bound.altMode === "decorative") return null
  const srcBinding = node.bindings?.src
  if (srcBinding && (srcBinding.source === "item" || srcBinding.source === "parentItem")) {
    const frame =
      srcBinding.source === "item"
        ? data.entryStack[data.entryStack.length - 1]
        : data.entryStack[data.entryStack.length - 2]
    for (const k of ["name", "title", "label"]) {
      const v = frame?.[k]
      if (typeof v === "string" && v.trim()) return v.trim()
    }
  }
  const site = data.site ?? {}
  const src = typeof bound.src === "string" ? bound.src : ""
  const logo = [site.logo, site.logoUrl].find((v) => typeof v === "string" && v)
  if (src && logo && src === logo) {
    const name = [site.name, site.tenantName].find((v) => typeof v === "string" && v)
    if (typeof name === "string") return name
  }
  return null
}

function resolveProps(node: Node, def: ModuleDefinition, data: DataContext): Record<string, unknown> {
  const merged = { ...def.defaults, ...node.props }
  const bound = applyBindings(merged, node.bindings, data)
  const alt = fallbackAlt(def, node, bound, data)
  if (alt) bound.alt = alt
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(bound)) {
    out[k] = escapeByControl(v, def.schema[k]?.type)
  }
  return out
}

function renderNode(id: string, ctx: RenderCtx, data: DataContext, key: string, depth = 0): ReactNode {
  const raw = ctx.doc.nodes[id]
  if (!raw) return null
  // A hidden node normally vanishes entirely. `keepInHtml` (one of the four
  // shared "advanced" capabilities — see advanced.ts) opts out of that: the
  // node still mounts, but `keptHidden` tells the module's Component to
  // render it inert (rootAttrs adds the `hidden` attribute + display:none)
  // instead of visible, so an in-page anchor or script can still find it.
  const keptHidden = raw.hidden === true && truthyProp(raw.props?.keepInHtml)
  if (raw.hidden && !keptHidden) return null

  // Data-driven section: on PUBLISH, drop the whole section (heading + wrapper)
  // when its feed resolves to no items. In the editor it always shows so the
  // author can design it against sample data.
  if (!ctx.isEditor && raw.props && typeof raw.props.requireFeed === "string" && raw.props.requireFeed) {
    const src = ctx.loopSources[raw.props.requireFeed]
    if (!src || src(raw.props).length === 0) return null
  }

  if (raw.module === "loop") return renderLoop(raw, ctx, data, key)
  if (raw.module === "instance") return renderInstance(raw, ctx, data, key)

  const def = ctx.registry.get(raw.module)
  if (!def) {
    ctx.missing.push(raw.module)
    return null
  }
  if (def.needsRuntime && !ctx.isEditor) ctx.usesRuntime = true
  // Tokens the module's own markup emits (see ModuleDefinition.staticClasses).
  // Collected here, where the module is known, so the utility generator emits
  // rules for them on EVERY page that renders this module.
  if (def.staticClasses) {
    for (const c of def.staticClasses.split(/\s+/)) if (c) ctx.classes.add(c)
  }
  // The same collection, for the classes an AUTHOR passed in as a prop — a
  // module's inner panel or pill, which `staticClasses` cannot name because
  // each design supplies its own. Read off `raw.props` rather than the
  // resolved ones: this runs before `resolveProps`, and a default declared on
  // the module is already in `defaults` where the generator's own pass finds it.
  if (def.classProps) {
    for (const prop of def.classProps) {
      const value = raw.props?.[prop] ?? def.defaults?.[prop]
      if (typeof value !== "string") continue
      for (const c of value.split(/\s+/)) if (c) ctx.classes.add(c)
    }
  }
  const node = choreograph(effectiveNode(raw, ctx.previewBreakpoint), ctx, depth)
  const children = node.children.length
    ? createElement(
        RFragment,
        null,
        ...node.children.map((cid, i) => renderNode(cid, ctx, data, `${cid}-${i}`, depth + 1))
      )
    : null
  return createElement(def.Component, {
    key,
    props: resolveProps(node, def, data),
    children,
    className: classNamesFor(node, ctx),
    theme: ctx.doc.theme,
    nodeId: node.id,
    isEditor: ctx.selectable,
    // Brand settings, for the modules that are about the brand and not the
    // page. Same frame bindings read as `source: "site"`.
    site: data.site,
    keptHidden,
  })
}

/**
 * A linked-component instance: render the referenced master subtree inline. The
 * master's nodes live in the same `doc.nodes` map, so we just recurse from its
 * rootId. `instanceDepth` is bumped so the master's internals don't emit their
 * own `data-node-id` in the editor — the instance is edited via its master. The
 * instance node may carry its own wrapper classes/style (layout in the page).
 */
function renderInstance(raw: Node, ctx: RenderCtx, data: DataContext, key: string): ReactNode {
  const node = effectiveNode(raw, ctx.previewBreakpoint)
  const comp = ctx.doc.components?.[String(node.props.component ?? "")]
  const className = classNamesFor(node, ctx)
  const editorAttrs = ctx.selectable ? { "data-node-id": node.id, "data-instance": "1" } : {}
  if (!comp || !ctx.doc.nodes[comp.rootId]) {
    return createElement("div", { key, className, ...editorAttrs }, ctx.isEditor ? "⚠ missing component" : null)
  }
  ctx.instanceDepth++
  const inner = renderNode(comp.rootId, ctx, data, `${key}::${comp.rootId}`, 1)
  ctx.instanceDepth--
  return createElement("div", { key, className, ...editorAttrs }, inner)
}

function renderLoop(raw: Node, ctx: RenderCtx, data: DataContext, key: string): ReactNode {
  const node = effectiveNode(raw, ctx.previewBreakpoint)
  const sourceId = String(node.props.source ?? "")
  const source = ctx.loopSources[sourceId]
  const items = source ? source(node.props) : []
  const className = classNamesFor(node, ctx)
  const wrapperTag = typeof node.props.tag === "string" ? node.props.tag : "div"
  const rendered = items.flatMap((item, i) => {
    const childData: DataContext = { ...data, entryStack: [...data.entryStack, item] }
    return node.children.map((cid, ci) => renderNode(cid, ctx, childData, `${i}-${cid}-${ci}`, 1))
  })
  const editorAttrs = ctx.selectable ? { "data-node-id": node.id } : {}
  return createElement(wrapperTag, { key, className, ...editorAttrs }, ...rendered)
}

/**
 * Render a Doc to a LIVE React tree + CSS (no serialization). This is what the
 * editor canvas mounts so it can attach selection/edit handlers to real DOM —
 * `renderDoc` below is just this + `renderToString`. Same tree, same CSS, same
 * `.bapp-root` wrapper, so the canvas previews exactly what will publish.
 */
export function renderDocToReact(input: unknown, opts: RenderOptions): ReactRenderResult {
  const parsed = parseDoc(migrateDoc(input))
  const ctx = new RenderCtx(
    parsed,
    opts.registry,
    opts.isEditor ?? false,
    opts.loopSources ?? {},
    opts.previewBreakpoint ?? null
  )
  const data = opts.data ?? emptyDataContext()
  const rootEl = renderNode(parsed.rootId, ctx, data, parsed.rootId)
  // Interactions travel as DATA (24 Nov 2026): a JSON block MOTION_RUNTIME
  // reads, not script, so a hash-pinned CSP passes it like any other content.
  // `<` is escaped so no string in it can close the tag.
  const interactions = Object.keys(ctx.interactions).length
    ? createElement("script", {
        type: "application/json",
        "data-bapp-interactions": "",
        dangerouslySetInnerHTML: { __html: JSON.stringify(ctx.interactions).replace(/</g, "\\u003c") },
      })
    : null
  // The wrapper carries the page's motion contract, so the runtime can read it
  // without the renderer needing to reach outside its own subtree (it cannot set
  // attributes on <html>, and a tenant page is not the only host).
  const node = createElement("div", { className: ROOT_CLASS, ...rootMotionAttrs(parsed, ctx) }, rootEl, interactions)
  const themeCss = themeToCss(parsed.theme, `.${ROOT_CLASS}`)
  /**
   * The rules an HTML import could not turn into node styles — a `:hover`, a
   * `@keyframes`, a `.card:first-child` override.
   *
   * `meta.residualCss` was stored by the importer and rendered by nothing, so
   * `import-css.ts`'s claim that an import "loses nothing visually" was true of
   * the Doc and not of the page anyone was served. Scoped under the page's own
   * root on the way out: a published Doc is one component inside an app shell,
   * and an imported `*{box-sizing:inherit}` would otherwise reach the whole
   * document. Last, so a more specific override lands after the base rule.
   */
  const residual = parsed.meta?.residualCss
    ? scopeCss(parsed.meta.residualCss, `.${ROOT_CLASS}`)
    : ""
  const css = [
    themeCss,
    ctx.usesAnim ? ANIMATION_KEYFRAMES : "",
    ctx.usesMotion ? MOTION_CSS : "",
    // How the browser moves INTO this page (24 Nov 2026). Never in the editor.
    ctx.isEditor ? "" : pageTransitionCss(parsed.meta?.pageTransition),
    ...ctx.cssParts,
    residual,
  ]
    .filter(Boolean)
    .join("")
  return { node, css, missing: ctx.missing, classes: [...ctx.classes], usesRuntime: ctx.usesRuntime }
}

/** Render a Doc (unknown, will be migrated + validated) to HTML + CSS. */
export function renderDoc(input: unknown, opts: RenderOptions): RenderResult {
  const { node, css, missing, classes, usesRuntime } = renderDocToReact(input, opts)
  return { html: renderToString(node), css, missing, classes, usesRuntime }
}
