---
name: monorepo
description: >
  Monorepo setup for TypeScript, Python, Go, and polyglot stacks. Trigger when the user asks
  about: monorepo architecture, sharing code without publishing to a registry, task orchestration
  and build caching, workspace tooling (pnpm, uv, go work), unified linting across packages,
  CI affected-only runs, or organizing multiple services in one repo. Also trigger for polyglot
  monorepos, cross-language contracts (Protobuf/buf), lefthook multi-language hooks, or any
  mention of Turborepo, Nx, Pants, Bazel, golangci-lint, Ruff, Biome, Taskfile, Turborepo,
  or workspace:* in a multi-package context. Use when 2+ services share code or need coordinated builds.
---

# Monorepo Setup & Maintenance

## Step 1: Identify the stack and read the reference

Determine the user's language. Read the reference file — it has all concrete config and commands.

- **TypeScript / Node.js** → read `references/typescript.md`
- **Python** → read `references/python.md`
- **Go** → read `references/golang.md`
- **Polyglot (2+ languages in one repo)** → read `references/polyglot.md`

## Standard directory layout

```
myrepo/
├── apps/          ← runnable services/apps
├── packages/      ← shared libraries (imported by apps, never the reverse)
├── tooling/       ← shared build/lint config
├── proto/         ← protobuf definitions (if applicable)
└── gen/           ← generated proto code
```

## Three problems every monorepo must solve

1. **Dependency linking** — internal packages must import from disk, not a registry
2. **Task ordering + caching** — build deps before consumers; skip unchanged packages
3. **Single tooling config** — one lint config, one formatter config, inherited by all packages

Each reference file shows exactly how the stack solves all three.

For polyglot repos, a fourth problem exists: **cross-language contracts** — services written
in different languages need a shared schema. buf + Protobuf solves this; see `references/polyglot.md`.

## When to push back on monorepo

Tell the user a monorepo is the wrong choice if:
- Fewer than 3 packages and no shared code
- Teams deploy completely independently with no shared dependencies
- Packages are already published externally and have versioned consumers outside the repo
