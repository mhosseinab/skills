# Polyglot Monorepo Reference (TypeScript + Python + Go)

Stack: **pnpm + uv + go work** (parallel workspace managers) + **Task** (cross-language
orchestration) + **buf** (shared contracts) + **lefthook** (cross-language git hooks).

---

## The Core Architecture

There is no single package manager that handles all three languages. Three workspace managers
coexist — each governing its own language, each completely ignorant of the others.

| Language | Manager | Config file | Internal dep syntax |
|---|---|---|---|
| TypeScript | pnpm workspaces | `pnpm-workspace.yaml` | `workspace:*` |
| Python | uv workspaces | root `pyproject.toml` | `{ workspace = true }` |
| Go | go workspaces | `go.work` (gitignored) | module path (implicit) |

They coexist peacefully: pnpm reads `package.json`, uv reads `pyproject.toml`, Go reads
`go.mod`. Different file extensions — no conflicts.

### Standard polyglot layout

```
myrepo/
├── frontend/          ← TypeScript apps
├── services/
│   ├── api/           ← Go services
│   └── ml/            ← Python services
├── packages/          ← TypeScript shared packages
├── pkg/               ← Go shared modules
├── libs/              ← Python shared libraries
├── proto/             ← Protobuf definitions (source of truth)
├── gen/
│   ├── go/            ← Generated Go stubs (own go.mod)
│   ├── python/        ← Generated Python stubs (own pyproject.toml)
│   └── ts/            ← Generated TypeScript stubs
├── Taskfile.yml       ← Root cross-language orchestration
├── pnpm-workspace.yaml
├── package.json       ← Root (biome, lefthook, turbo)
├── pyproject.toml     ← uv workspace root
├── uv.lock            ← committed
├── biome.json
├── .golangci.yml
└── go.work            ← NOT committed (.gitignore)
```

---

## Tool 1: Three Workspace Managers

### TypeScript — `pnpm-workspace.yaml`

```yaml
packages:
  - 'frontend/*'
  - 'packages/*'
  - 'gen/ts'          # generated TypeScript stubs — workspace member, not file: reference
  # Do NOT include Python or Go directories here
```

`gen/ts/` must be a workspace member so consumers reference it with `workspace:*` (symlink —
always live after `buf generate`). A `file:` reference copies at install time and goes stale.

### Python — root `pyproject.toml`

```toml
[project]
name = "myrepo-root"
requires-python = ">=3.12"

[tool.uv.workspace]
# List Python members EXPLICITLY — do not use globs that match dirs without pyproject.toml
# A glob matching a dir that has only package.json (no pyproject.toml) will error
members = [
    "services/ml",
    "services/worker",
    "libs/shared",
    "gen/python",      # generated proto stubs — required for uv sync --package ml to resolve them
]

[tool.uv.sources]
shared = { workspace = true }
```

### Go — `go.work` (gitignored)

```
go 1.23

use (
    ./services/api
    ./pkg/shared
    ./gen/go           ← generated proto stubs as own module
)
```

Add to `.gitignore`:
```
go.work
go.work.sum
.task/
.venv/
node_modules/
.turbo/
.next/
__pycache__/
*.pyc
services/*/bin/
```

CI must use `GOWORK=off` — set it explicitly in every Go CI step, not just by relying on
the file being absent (`.gitignore` doesn't prevent `git add -f`).

### `go.mod` plumbing — how `GOWORK=off` CI actually works

This is the most commonly missed piece. With `GOWORK=off`, each module must declare its
in-repo dependencies using `replace` directives. `go.work` provides these locally; `replace`
makes them explicit in `go.mod` so CI doesn't need `go.work`.

`services/api/go.mod`:

```
module github.com/your-org/myrepo/services/api

go 1.23

require (
    github.com/your-org/myrepo/gen/go    v0.0.0
    github.com/your-org/myrepo/pkg/shared v0.0.0
)

replace (
    github.com/your-org/myrepo/gen/go     => ../../gen/go
    github.com/your-org/myrepo/pkg/shared => ../../pkg/shared
)
```

`replace` directives work with or without `go.work`. Run `GOWORK=off go mod tidy` in each
module after adding them — it fills in the pseudo-versions.

### Bootstrap command

```bash
pnpm install          # TypeScript symlinks
uv sync --group dev   # Python editable installs + dev tools (pytest, mypy, ruff)
task go:init          # creates go.work on a fresh clone (idempotent — see Taskfile.go.yml)
go work sync          # syncs go.mod files after adding new deps
```

`go.work` is gitignored — a fresh clone has none. The `go:init` task creates it once per
machine. The `status: test -f go.work` guard makes it safe to run every time.

`uv sync` creates a **single `.venv` at the repo root** shared by all Python workspace
members. Point your IDE's Python interpreter there once — all internal packages are importable.

---

## Tool 2: Task — Cross-Language Orchestration

Task is the single entry point for everything. The root `Taskfile.yml` includes per-language
taskfiles:

```yaml
# Taskfile.yml (root)
version: '3'

includes:
  ts:     { taskfile: ./Taskfile.ts.yml }
  py:     { taskfile: ./Taskfile.py.yml }
  go:     { taskfile: ./Taskfile.go.yml }
  proto:  { taskfile: ./Taskfile.proto.yml }

tasks:
  doctor:
    desc: Verify all required tools are installed
    cmds:
      - command -v node  || (echo "node not found — https://nodejs.org"  && exit 1)
      - command -v pnpm  || (echo "pnpm not found — npm install -g pnpm" && exit 1)
      - command -v uv    || (echo "uv not found — https://docs.astral.sh/uv" && exit 1)
      - command -v go    || (echo "go not found — https://go.dev/dl" && exit 1)
      - command -v buf   || (echo "buf not found — https://buf.build/docs/cli" && exit 1)
      - command -v jq    || (echo "jq not found — brew install jq" && exit 1)
      - echo "All tools present"

  setup:
    desc: Bootstrap repo
    deps: [doctor]
    cmds:
      - pnpm install --frozen-lockfile
      - uv sync --group dev
      - task: go:init           # creates go.work if missing (idempotent)
      - go work sync
      - task: proto:generate

  build:all:
    desc: Build everything — requires all three toolchains installed
    cmds:
      - task: proto:generate   # proto first — all languages depend on it
      - task: ts:build
      - task: go:build
      - task: py:build

  test:all:
    deps: [ts:test, go:test, py:test]   # parallel

  lint:all:
    deps: [ts:lint, go:lint, py:lint]   # parallel
```

`Taskfile.proto.yml`:

```yaml
version: '3'
tasks:
  generate:
    sources: ['proto/**/*.proto']
    generates: ['gen/go/**/*.go', 'gen/python/**/*_pb2.py', 'gen/ts/**/*_pb.ts']
    cmds:
      - buf lint
      - buf generate
      - buf breaking --against '.git#branch=main'
```

**`deps:` runs tasks in parallel. `cmds:` runs sequentially.** Proto must finish before
the other builds start — put it in `cmds:`, not `deps:`.

### `Taskfile.go.yml` — the `init` task solves the fresh-clone problem

`go.work` is gitignored, so a fresh clone has no workspace file. Add an `init` task with
a `status:` guard so it runs once and is safe to repeat. All other Go tasks declare
`deps: [init]` so `go.work` is guaranteed to exist before any build or test runs.

```yaml
# Taskfile.go.yml (prerequisite: jq — brew install jq / apt install jq)
tasks:
  init:
    desc: Create go.work for local dev (gitignored; run once per clone)
    status:
      - test -f go.work
    cmds:
      - go work init
      - go work use ./services/api ./pkg/shared ./gen/go

  build:
    deps: [init]
    sources: ['services/**/*.go', 'pkg/**/*.go']
    generates: ['services/api/bin/api']
    cmds:
      - cd services/api && go build -o bin/api ./cmd/api

  lint:
    deps: [init]
    sources: ['services/**/*.go', 'pkg/**/*.go']
    generates: ['.task/go-lint.stamp']
    cmds:
      - go work edit -json | jq -r '.Use[].DiskPath' |
          xargs -P4 -I{} sh -c 'cd {} && golangci-lint run ./...'
      - touch .task/go-lint.stamp

  test:
    deps: [init]
    sources: ['services/**/*.go', 'pkg/**/*.go']
    cmds:
      - go work edit -json | jq -r '.Use[].DiskPath' |
          xargs -P4 -I{} sh -c 'cd {} && go test ./... -race'
```

### CI: affected-only per language

```bash
# ci/affected.sh
changed=$(git diff --name-only origin/main...HEAD)

echo "$changed" | grep -qE '^proto/'                           && task proto:generate
echo "$changed" | grep -qE '^(frontend|packages)/'            && task ts:test
echo "$changed" | grep -qE '^(services/api|pkg)/'             && task go:test
echo "$changed" | grep -qE '^(services/ml|services/worker|libs)/' && task py:test
echo "$changed" | grep -qE '^proto/'                           && {
  task ts:test && task go:test && task py:test  # proto change triggers all
}
```

---

## Tool 3: buf — The Cross-Language Contract Layer

A single `.proto` file generates stubs for all three languages simultaneously.
Change the proto once → regenerate → all consumers are in sync.

### `buf.yaml` (root)

```yaml
version: v2
modules:
  - path: proto/analytics
  - path: proto/events
deps:
  - buf.build/googleapis/googleapis
lint:
  use: [STANDARD]
breaking:
  use: [FILE]
```

### `buf.gen.yaml` — one command, three languages

```yaml
version: v2

inputs:
  - directory: proto/analytics
  - directory: proto/events

plugins:
  # Go
  - remote: buf.build/protocolbuffers/go
    out: gen/go
    opt: paths=source_relative
  - remote: buf.build/grpc/go
    out: gen/go
    opt: paths=source_relative

  # Python
  - remote: buf.build/protocolbuffers/python
    out: gen/python
  - remote: buf.build/grpc/python
    out: gen/python
  - remote: buf.build/community/nipunn1313-mypy      # mypy type stubs
    out: gen/python

  # TypeScript — use bufbuild/es, NOT protocolbuffers/js (that's legacy CommonJS)
  - remote: buf.build/bufbuild/es
    out: gen/ts
    opt: target=ts

managed:
  enabled: true
  override:
    - file_option: go_package_prefix
      value: github.com/yourorg/yourrepo/gen/go
```

Run: `buf generate`

### Generated code as first-class modules

Each `gen/` subdirectory is its own module with its own manifest so the three workspace
managers can find it:

```
gen/
├── go/
│   └── go.mod          ← listed in go.work; consumers' go.mod use replace directive
├── python/
│   └── pyproject.toml  ← listed in uv workspace members; consumers use { workspace = true }
└── ts/
    └── package.json    ← listed in pnpm-workspace.yaml; consumers use workspace:*
```

**Generated code is committed.** This makes stubs reviewable in PRs and keeps CI simple
(no generation step in tests). `buf breaking` catches breaking schema changes before they
reach consumers.

---

## Tool 4: Per-Language Root Config

Three config files at repo root — each language scanner finds its own by walking up:

```
repo-root/
├── biome.json      ← TypeScript
├── pyproject.toml  ← Python (ruff + mypy sections)
└── .golangci.yml   ← Go
```

Add exclusions for generated code in each:

```json
// biome.json
{ "files": { "ignore": ["gen/ts/**", "**/node_modules/**"] } }
```

```toml
# pyproject.toml
[tool.ruff]
exclude = ["gen/python"]

[tool.mypy]
python_version = "3.12"
strict = true
exclude = ["gen/python"]
# List internal package source roots explicitly (mypy_path has no glob support)
mypy_path = "$MYPY_CONFIG_FILE_DIR/libs/shared/src"

[[tool.mypy.overrides]]
module = ["*_pb2", "*_pb2_grpc"]
ignore_errors = true   # suppress errors in generated proto stubs

[dependency-groups]
dev = [
    "pytest>=8",
    "pytest-asyncio>=0.25",
    "mypy>=1.15",
    "ruff>=0.9",
]
```

**mypy does not walk up per file** — always invoke from the repo root:
`uv run mypy services/ml/ services/worker/ libs/`. Running from inside a service dir silently
ignores the root `strict = true`.

```yaml
# .golangci.yml
linters:
  exclusions:
    rules:
      - path: "gen/go/.*\\.pb\\.go$"
        linters: [revive, gocritic, errcheck]
```

### `.editorconfig` — baseline cross-language consistency

```ini
root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
trim_trailing_whitespace = true

[*.go]
indent_style = tab
indent_size = 4

[*.{ts,tsx,js,json,yaml,yml,toml}]
indent_style = space
indent_size = 2

[*.py]
indent_style = space
indent_size = 4

[*.proto]
indent_style = space
indent_size = 2
```

For the full configs of each language, read the relevant single-language reference file.

---

## Tool 5: lefthook — Cross-Language Git Hooks

In a polyglot repo, pick **one** hook tool. lefthook handles all three languages in
parallel via file globs.

Install via root `package.json`:

```json
{
  "devDependencies": { "lefthook": "^1.11.0" },
  "scripts": { "prepare": "lefthook install" }
}
```

`pnpm install` wires up hooks for everyone.

### `lefthook.yml`

```yaml
glob_matcher: doublestar  # REQUIRED — makes ** match 0 or more dirs
                          # Without this, **/*.py won't match services/ml/src/ml/main.py

pre-commit:
  parallel: true
  jobs:
    - name: ts-lint
      glob: "**/*.{ts,tsx}"
      run: pnpm biome check --no-errors-on-unmatched {staged_files}

    - name: py-lint
      glob: "**/*.py"
      run: uv run ruff check {staged_files}
      stage_fixed: true

    - name: py-format
      glob: "**/*.py"
      run: uv run ruff format {staged_files}
      stage_fixed: true

    - name: proto-lint
      glob: "**/*.proto"
      run: buf lint

pre-push:
  jobs:
    - name: go-lint
      glob: "**/*.go"
      # golangci-lint cannot lint files across multiple packages (golangci-lint#3715)
      # passing {staged_files} from different packages errors: "named files must all be
      # in one directory". Run per-module in pre-push instead:
      run: go work edit -json | jq -r '.Use[].DiskPath' |
             xargs -P4 -I{} sh -c 'cd {} && GOWORK=off golangci-lint run ./...'

    - name: go-mod-tidy
      glob: "go.{mod,sum}"
      # go mod tidy is per-module in a multi-module workspace:
      run: go work edit -json | jq -r '.Use[].DiskPath' |
             xargs -I{} sh -c 'cd {} && GOWORK=off go mod tidy && git diff --exit-code go.mod go.sum'

    - name: proto-breaking
      glob: "**/*.proto"
      # Guard for first push / no origin/main (new repos, shallow clones)
      run: |
        if git rev-parse origin/main >/dev/null 2>&1; then
          buf breaking --against '.git#branch=main'
        else
          echo "No origin/main — skipping breaking change check"
        fi

    - name: py-typecheck
      glob: "**/*.py"
      # mypy is 10-30s on real codebases — pre-push, not pre-commit
      # pass whole dirs, not {staged_files}: mypy needs package-level context
      run: uv run mypy services/ml/ services/worker/ libs/ --config-file pyproject.toml
```

**`glob_matcher: doublestar` is critical.** Without it, `**/*.py` matches only one directory
level deep — a silent failure where Python files appear checked but aren't. Always verify
with `lefthook run pre-commit --all-files` after first setup.

Each job is skipped if no staged files match its glob — committing only TypeScript changes
doesn't run Go or Python linters.

---

## CI: Three Parallel Language Jobs

Use `dorny/paths-filter` to detect which languages changed and run only those jobs:

```yaml
jobs:
  detect:
    outputs:
      proto: ${{ steps.f.outputs.proto }}
      ts: ${{ steps.f.outputs.ts }}
      go: ${{ steps.f.outputs.go }}
      py: ${{ steps.f.outputs.py }}
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: dorny/paths-filter@v3
        id: f
        with:
          filters: |
            proto: ['proto/**']
            ts: ['frontend/**', 'packages/**', 'gen/ts/**', 'proto/**']
            go: ['services/api/**', 'pkg/**', 'gen/go/**', 'proto/**']
            py: ['services/ml/**', 'libs/**', 'gen/python/**', 'proto/**']

  ts:
    needs: detect
    if: needs.detect.outputs.ts == 'true'
    steps:
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile   # equivalent of uv sync --frozen
      - run: pnpm turbo run typecheck lint test --affected   # fetch-depth: 0 required

  go:
    needs: detect
    if: needs.detect.outputs.go == 'true'
    strategy:
      matrix: { module: [services/api, pkg/shared] }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version-file: ${{ matrix.module }}/go.mod
          cache-dependency-path: ${{ matrix.module }}/go.sum
      # GOWORK=off is explicit — not relying on go.work being absent
      - run: cd ${{ matrix.module }} && GOWORK=off golangci-lint run ./...
      - run: cd ${{ matrix.module }} && GOWORK=off go test ./... -race

  py:
    needs: detect
    if: needs.detect.outputs.py == 'true'
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v5
        with:
          enable-cache: true
      - run: uv sync --frozen --group dev
        # --frozen: fail if uv.lock is out of date (never silently update in CI)
        # --group dev: includes pytest, mypy, ruff
      - run: uv run ruff check services/ml/ services/worker/ libs/
      - run: uv run mypy services/ml/ services/worker/ libs/
        # always from repo root — mypy does not walk up per-file
      - run: uv run pytest services/ml/ services/worker/ libs/ -x
      - run: uv cache prune --ci
```

Note: `proto/**` appears in all four filters — a proto change triggers all language jobs.

---

## Deploying a Python Service from the Monorepo

The hardest polyglot monorepo question: building a Docker image for one Python service
that depends on shared internal packages, without shipping the whole repo or dev toolchain.

Build context **must be the repo root** — `uv sync --package ml` resolves `libs/shared` and
`gen/python` from the workspace. Build with `docker build -f services/ml/Dockerfile .`

Add `.dockerignore` at repo root to keep the context lean:

```dockerignore
frontend/
packages/
node_modules/
.turbo/
.task/
.next/
*.go
go.*
go.work
go.work.sum
.venv/
```

```dockerfile
# services/ml/Dockerfile
FROM python:3.12-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app

# Copy manifests first (dep install layer cached separately from source)
COPY pyproject.toml uv.lock ./
COPY libs/shared/pyproject.toml  libs/shared/pyproject.toml
COPY services/ml/pyproject.toml  services/ml/pyproject.toml

RUN uv sync \
    --package ml \      # install only ml + its transitive deps (libs/shared, gen/python, etc.)
    --no-dev \          # exclude pytest, mypy, ruff
    --frozen \          # fail if uv.lock is stale
    --no-editable       # copy source into site-packages; image needs no source tree

COPY libs/shared/src    libs/shared/src
COPY gen/python         gen/python
COPY services/ml/src    services/ml/src

FROM python:3.12-slim
COPY --from=builder /app/.venv /app/.venv
ENV PATH="/app/.venv/bin:$PATH"
CMD ["uvicorn", "ml.main:app", "--host", "0.0.0.0", "--port", "8080"]
```

Go and TypeScript services follow their own patterns (Go compiles to a static binary;
TypeScript uses `pnpm --filter=@org/web build` + a Node runtime image). The Python service
is the tricky one because editable installs break in Docker without `--no-editable`.

---

## Critical Gotchas

- **Fresh clone needs `task go:init`** — `go.work` is gitignored; a fresh clone has no
  workspace file. The `init` task with `status: test -f go.work` creates it once per
  machine and is safe to run every time. All Go tasks declare `deps: [init]`.

- **`gen/ts/` must be a pnpm workspace member** — a `file:` reference copies at install
  time and goes stale after `buf generate`. Use `workspace:*` (symlinked, always live).

- **Docker build context must be repo root** — `uv sync --package ml` resolves workspace
  deps from the root. Build with `docker build -f services/ml/Dockerfile .` and use
  `.dockerignore` to exclude `node_modules/`, Go source, and the frontend build cache.

- **`GOWORK=off` must be explicit in CI** — set it on every Go step. `.gitignore` prevents
  committing `go.work` but not `git add -f`. Don't rely on the file being absent.

- **`go.mod` replace directives required for CI** — with `GOWORK=off`, each module must have
  `replace github.com/your-org/repo/gen/go => ../../gen/go` in its own `go.mod`. Without
  these, CI fails to find in-repo dependencies. Run `GOWORK=off go mod tidy` after adding.

- **golangci-lint cannot lint files across packages** — `golangci-lint run file1.go file2.go`
  fails with "named files must all be in one directory" when files span packages. Move to
  pre-push where you can run per-module with `jq + xargs`.

- **pnpm needs `--frozen-lockfile` in CI** — same as `uv sync --frozen`. Without it, CI
  silently re-resolves if `pnpm-lock.yaml` is stale.

- **`sources` must include lockfiles** — if `uv.lock`, `pnpm-lock.yaml`, or `go.sum` changes
  without any source file changing, Task serves a stale cached build. Add lockfiles to every
  `sources` list.

- **uv `members` globs** — must not match directories that only have `package.json` (no
  `pyproject.toml`). uv errors. List Python dirs by name.

- **mypy in pre-push, not pre-commit** — mypy is 10-30s on real codebases. Runs on every
  `.py` commit if in `pre-commit`. Move to `pre-push` alongside `buf breaking`.

- **mypy invocation** — mypy reads config from CWD, not per-file like Ruff. Always invoke
  from repo root. In lefthook, pass whole dirs — not `{staged_files}`.

- **`uv sync --frozen` in CI** — without it, uv silently re-resolves if `uv.lock` is stale.

- **`--no-editable` in Python Docker images** — editable installs point at build-context
  source paths. `uv sync --package ml --no-editable` makes `.venv` self-contained.

- **`jq` is a prerequisite** — `Taskfile.go.yml` uses `go work edit -json | jq`. Install
  with `brew install jq` / `apt install jq`. Document in README.

- **`glob_matcher: doublestar` in lefthook** — without this, `**/*.py` silently misses
  nested files. Always verify with `lefthook run pre-commit --all-files` after first setup.

- **Proto changes cascade** — triggers all three language jobs and requires committing
  updated stubs. Make proto changes in dedicated PRs. Deploy consumers before producers
  on proto field additions (never remove/rename fields in one deployment).

- **`buf.build/bufbuild/es` for TypeScript** — not `buf.build/protocolbuffers/js` (legacy CommonJS).

- **Generated code is committed** — `gen/go/`, `gen/python/`, `gen/ts/` are in git.
  Intentional. Exclude them from all linters.

---

## Going Further

**Dependency updates** — use [Renovate](https://docs.renovatebot.com/) (handles pnpm, uv,
and Go modules in a single config). For audits: `pnpm audit`, `uv audit`, `govulncheck ./...`
per Go module.

**Adding a new service checklist:**
- Python: add to `pyproject.toml` `members`, create `pyproject.toml` + `Taskfile.yml` with
  `dir:`, add to `lefthook.yml` paths, add to CI `py` paths-filter
- Go: add to `Taskfile.go.yml init` cmd and `test`/`lint` lists, add CI matrix entry
- TypeScript: add to `pnpm-workspace.yaml`, add Taskfile include with `dir:`

**Cross-language integration tests** — unit tests per language are not enough. Add a
`task test:integration` that starts all three services (Docker Compose) and runs contract
tests against the live stack. [Pact](https://pact.io) works across Go, Python, and TypeScript.

**Environment config** — one `.env` at repo root, read by all three languages:
- TypeScript: `dotenv` / `@t3-oss/env-nextjs`
- Python: `pydantic-settings` with `env_file = ".env"`
- Go: `godotenv.Load()` or pass via Docker env

**CODEOWNERS** — `proto/` should require review from both Go and Python leads. Use GitHub
CODEOWNERS to enforce this on every proto PR.

**Hot reload on proto changes** — `task dev` doesn't re-run `buf generate` when `.proto`
files change. Add a file-watcher (`watchexec`, or `task --watch`) that triggers
`buf generate` and restarts affected dev servers.
