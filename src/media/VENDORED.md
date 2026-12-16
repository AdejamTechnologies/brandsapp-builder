# VENDORED — do not edit here

`src/builder-core/` is a **copy** of the canonical engine at
`brandsapp-multitenant/lib/builder-core`. It is vendored into this repo because
Cloudflare Workers Builds only checks out this repo, so a sibling-path alias
(the old setup) fails on CI with `ENOENT … lib/builder-core`.

**Edit builder-core in brandsapp-multitenant, then run here:**

```bash
pnpm sync:builder-core
```

That re-copies the folder and drops this marker back in. Long-term (spec §11)
this becomes a published `@brandsapp/builder-core` package consumed by both repos.

## Why `src/media/` is here too

`builder-core/modules/primitives.tsx` imports `../../media/thumb` (the stored
smaller copies of an uploaded photo, 14 Dec 2026). In the multitenant repo that
resolves to `lib/media/thumb.ts`; here it has to resolve to `src/media/thumb.ts`,
so the sync copies that file and the `derived.ts` it needs alongside the engine.

Keep it that way rather than copying the rule into builder-core: one
implementation, in one place, vendored twice. `tests/builder-core.test.ts` in
the multitenant repo pins the list — add a file there before adding an import
that leaves `builder-core`, or this repo's build breaks on a path that does not
exist and the builder (which auto-deploys) goes down.
