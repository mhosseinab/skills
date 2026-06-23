# TypeScript / Node.js Monorepo Reference

Stack: **pnpm workspaces** (dependency linking) + **Turborepo** (task orchestration) +
**Biome** (lint + format) + **custom `.githooks/`** (pre-commit).

---

## Tool 1: pnpm Workspaces — Dependency Linking

`pnpm` is the package manager. Workspaces are its monorepo feature.

### Declaration

`pnpm-workspace.yaml` at repo root:

```yaml
packages:
  - 'apps/*'
  - 'packages/*'
  - 'tooling/*'
```

Three lines define the entire workspace. Every directory matched by these globs becomes a package.

### What `pnpm install` does

1. Reads every `package.json` in every workspace directory
2. Hoists shared external deps into a single `node_modules/` at root
3. Creates symlinks for internal packages so they can import each other

### Internal deps: `workspace:*`

```json
// apps/api/package.json
"dependencies": {
  "@chirp/db-schema": "workspace:*",
  "@chirp/proto":     "workspace:*",
  "@chirp/shared-types": "workspace:*"
}
```

`workspace:*` means "don't fetch from npm — link from this workspace." When `api` imports
`@chirp/db-schema`, Node resolves it to `packages/db-schema/src/index.ts` via a symlink in
`.pnpm`. This is what makes sharing work without publishing.

### Why pnpm over npm/yarn

pnpm uses a **content-addressable store** (`.pnpm-store/`). Every version of every package is
stored once globally; workspaces get hard links to the store, not copies:
- Faster installs, less disk space
- Strict by default — packages can't accidentally import undeclared deps

---

## Tool 2: Turborepo — Task Orchestration and Caching

pnpm handles what exists. Turbo handles **when tasks run** and **whether to skip them**.

### Problem Turbo solves

Running `build` across 8 packages in wrong order → stale types. Rebuilding `packages/ui` when
nothing changed → wasted CI minutes. Turbo solves both: dependency-aware ordering + caching.

### `turbo.json` pipeline

```json
{
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**", ".output/**", "generated/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "lint": {
      "dependsOn": ["^build"]
    },
    "typecheck": {
      "dependsOn": ["^build"]
    },
    "test:unit": {
      "dependsOn": ["^build"],
      "outputs": ["coverage/**"]
    }
  }
}
```

Key concepts:

- `"dependsOn": ["^build"]` — `^` prefix means *build all packages this package depends on first*.
  When building `@chirp/api`, Turbo automatically builds `@chirp/proto`, `@chirp/db-schema`, and
  `@chirp/shared-types` first, in the right order.
- `"dependsOn": ["build"]` (no `^`) — run the *same* package's `build` task first (e.g., before e2e tests).
- `"cache": false` — never cache. Used for `dev` (interactive/persistent).
- `"persistent": true` — task runs forever (dev server). Turbo won't wait for it to finish.
- `"outputs"` — Turbo hashes these paths. If inputs haven't changed and outputs exist → cache hit → task skipped.

### Build graph example

```
proto:generate
    ↓
@chirp/proto (build)
    ↓
@chirp/grpc-client (build)
    ↓
apps/api (build)          apps/client-user (build)    apps/client-admin (build)
```

`@chirp/shared-types`, `@chirp/db-schema`, `@chirp/ui` build in parallel (no inter-dependencies).

### Filtering

```json
// root package.json scripts
"dev:user":  "turbo run dev --filter=@chirp/client-user",
"dev:admin": "turbo run dev --filter=@chirp/client-admin",
"dev:api":   "turbo run dev --filter=@chirp/api"
```

`--filter` accepts package names, directory globs, or git-based expressions.

### CI: affected-only runs

```yaml
# .github/workflows/ci.yml
run: pnpm turbo run typecheck lint test:unit build --affected
```

`--affected` uses git diff against the base branch to determine which packages changed, then
runs tasks only on those packages and their dependents. A PR touching only `packages/ui` won't
re-run `api` tests.

---

## Tool 3: Shared Packages — Source-level vs Compiled

### Source-level packages (most common)

No `dist/` folder, no compile step. Consumers import TypeScript source directly:

```json
// packages/shared-types/package.json
{
  "name": "@chirp/shared-types",
  "main":  "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" }
}
```

Works because all consumers in the monorepo are TypeScript — their bundlers handle compilation.
This is the **"internal packages" pattern**.

### Packages that need a build step

When a package generates code (e.g., from `.proto` files), it needs a `build` script:

```json
// packages/proto/package.json
"scripts": {
  "proto:generate": "pnpm exec protoc --ts_out ./generated ...",
  "build": "pnpm run proto:generate"
}
```

Turbo's `"dependsOn": ["^build"]` ensures this runs before any consumer.

---

## Tool 4: Shared TypeScript Config — `tooling/typescript/`

Centralise `compilerOptions` instead of duplicating across every package.

```json
// tooling/typescript/tsconfig.base.json
{
  "compilerOptions": {
    "strict": true,
    "noUnusedLocals": true,
    "noUncheckedIndexedAccess": true,
    "moduleResolution": "bundler",
    "target": "ES2022",
    "module": "ESNext",
    "skipLibCheck": true
  }
}
```

```json
// tooling/typescript/tsconfig.react.json
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": { "jsx": "react-jsx" }
}
```

Each package inherits:

```json
// apps/api/tsconfig.json
{
  "extends": "../../tooling/typescript/tsconfig.base.json",
  "compilerOptions": { "outDir": "./dist", "rootDir": "./src" }
}
```

```json
// packages/ui/tsconfig.json
{
  "extends": "../../tooling/typescript/tsconfig.react.json",
  "include": ["src/**/*.ts", "src/**/*.tsx", "tests/**/*.ts"]
}
```

Change one setting in `tsconfig.base.json` → propagates to every package. No drift.

---

## Tool 5: Biome — Unified Lint + Format

Biome replaces ESLint + Prettier with one tool. One `biome.json` at root applies to the whole repo.

```json
// biome.json (root)
{
  "linter": {
    "rules": {
      "correctness": {
        "noUnusedVariables": "error",
        "noUnusedImports": "error"
      },
      "style": { "useConst": "error" }
    }
  },
  "formatter": {
    "indentStyle": "tab",
    "indentWidth": 2,
    "lineWidth": 100
  }
}
```

Each package's `lint` script runs `biome check .`. Rules are defined once.

---

## Tool 6: Git Hooks — Quality at Commit Time

Custom hooks directory instead of `.git/hooks/` so hooks are versioned.

Setup via `prepare` lifecycle (runs on `pnpm install`):

```json
// root package.json
"scripts": {
  "prepare": "git config core.hooksPath .githooks"
}
```

`.githooks/pre-commit`:

```sh
#!/usr/bin/env sh
pnpm precommit:staged
```

`scripts/biome-staged.mjs` — Biome on staged files only:

```js
import { spawnSync } from "child_process";

const staged = spawnSync("git", ["diff", "--cached", "--name-only", "-z"]);
const files = staged.stdout
  .toString()
  .split("\0")
  .filter(f => /\.(ts|tsx|js|json)$/.test(f));

if (files.length > 0) {
  const result = spawnSync(
    "pnpm", ["exec", "biome", "check", "--no-errors-on-unmatched", ...files],
    { stdio: "inherit" }
  );
  process.exit(result.status ?? 0);
}
```

Only staged files are checked. Fast commits without sacrificing quality.

---

## The Full Picture

```
Developer commits
    ↓
.githooks/pre-commit → biome-staged.mjs
    ↓ Biome checks only staged .ts/.js/.json files
    ↓ (fails → abort; passes → continue)
    ↓
pnpm workspace resolves internal deps via workspace:* symlinks
    ↓
turbo run build
    ↓ reads turbo.json pipeline
    ↓ builds packages in dependency order (proto → grpc-client → api/clients)
    ↓ caches outputs in .turbo/
    ↓
CI: turbo run typecheck lint test:unit build --affected
    ↓ diffs against main branch
    ↓ runs only impacted packages and their dependents
```

---

## Summary Table

| Problem | Tool | Mechanism |
|---|---|---|
| Share code without npm publish | pnpm workspaces | `workspace:*` + symlinks |
| Run tasks in dependency order | Turborepo | `"dependsOn": ["^build"]` |
| Skip unchanged packages | Turbo cache | `outputs` hashing |
| CI: only changed packages | Turbo | `--affected` + git diff |
| Consistent TypeScript config | `tooling/typescript/` | `extends` inheritance |
| Single lint/format config | Biome | root `biome.json` |
| Enforce quality at commit time | `.githooks/` | staged-file Biome check |

---

## Common Gotchas

- **Missing `workspace:*`** — If an internal dep has a `^1.0.0` version range, pnpm may fetch
  from npm instead of the local workspace. Always use `workspace:*` for internal deps.
- **Turbo cache pollution** — if `outputs` paths are wrong, Turbo may report cache hits on stale
  data. Always list every generated artifact path in `outputs`.
- **Source-level packages + bundlers** — some bundlers don't handle `.ts` imports from `node_modules`.
  Add the package to the bundler's `transpile` or `include` list if needed.
- **`persistent: true` tasks** — Turbo won't run non-persistent tasks after persistent ones in the
  same `run` command. Keep `dev` commands separate from `build` commands.
