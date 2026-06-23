---
name: monorepo-navigation
description: pnpm + turbo monorepo navigation — workspace filters, task dependencies, phantom deps, build order.
when_to_use: When working across apps/* or packages/*, running scoped tasks, debugging cross-package imports, or editing workspace/turbo config. Do not trigger for single-package projects.
paths: ["turbo.json", "pnpm-workspace.yaml"]
---

# Monorepo Navigation (pnpm + turbo)

Workspace structure (this repo): `apps/api`, `apps/client-user`, `apps/client-admin`, `packages/proto`, possibly more under `packages/`.

## pnpm Filter Syntax

Run a script in one package:
```bash
pnpm --filter <name> <script>       # by package.json "name"
pnpm --filter ./apps/api <script>   # by path
pnpm --filter "@org/proto" build
```

Run across packages with selectors:
```bash
pnpm --filter "...^@org/api" test   # api + all its dependencies (^)
pnpm --filter "@org/api..." test    # api + all its dependents (...)
pnpm --filter "./apps/**" lint      # path glob
pnpm --filter "[main]" test         # changed since main branch
```

The `...` selector direction is easy to invert — `^` means "and what it depends on", trailing `...` means "and what depends on it".

## Turbo Task Pipeline

`turbo.json` defines task dependencies. Key fields per task:
- `dependsOn`: `["^build"]` runs `build` in dependencies first (caret); `["build"]` (no caret) runs in same package first
- `outputs`: paths to cache (e.g., `["dist/**"]`) — wrong outputs → broken cache, mysterious build failures
- `inputs`: restrict cache key inputs; omit to use all package files
- `cache: false`: for tasks with side effects (deploy, dev server)

Run scoped tasks:
```bash
pnpm turbo run build --filter=@org/api
pnpm turbo run test --filter=...^@org/api  # api + deps
pnpm turbo run lint --filter="[HEAD^1]"    # changed since last commit
```

## Cross-Package Dependencies

Add a workspace package as a dependency:
```json
"dependencies": {
  "@org/proto": "workspace:*"
}
```

The `workspace:*` protocol resolves to the local version. **Never use `file:../proto`** — breaks hoisting and pnpm's strict-peer-deps.

## Phantom Dependencies (pnpm catches these by default)

pnpm's strict node_modules layout means you can ONLY import what's declared in your `package.json`. If `apps/api/src/x.ts` imports `lodash` but lodash isn't in `apps/api/package.json`, it fails — even if a sibling package has it. This is a feature, not a bug.

When you hit "Cannot find module X":
1. Check `apps/<x>/package.json` lists it
2. Run `pnpm install` from repo root
3. If it's a peer dep, may need to add it explicitly

## Adding/Removing Packages

```bash
pnpm --filter @org/api add zod              # add prod dep
pnpm --filter @org/api add -D vitest        # add dev dep
pnpm --filter @org/api add @org/proto --workspace  # add workspace dep
pnpm --filter @org/api remove lodash
```

After any add/remove: commit the updated `pnpm-lock.yaml`.

## Generated Code (packages/proto)

`packages/proto` likely contains generated code (gRPC/protobuf). Rules:
- Don't hand-edit generated `.ts`/`.js` files — regenerate via the build script
- Build `packages/proto` BEFORE running anything in `apps/*` that imports it (turbo's `dependsOn: ["^build"]` should handle this)
- If types are out of sync: `pnpm --filter packages/proto build` then retry

## Common Mistakes

- Running `pnpm install` inside a sub-package — always install from repo root
- Forgetting `--filter` and running a task globally when you meant one package
- Adding to `dependencies` what should be `devDependencies` (test/build tools)
- Editing `pnpm-lock.yaml` manually — always let pnpm regenerate
- Mixing package managers (npm/yarn/pnpm) — pnpm-lock + package-lock = chaos
