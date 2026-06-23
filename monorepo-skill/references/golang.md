# Go Monorepo Reference

Stack: **go workspaces** (`go work`) (dependency linking) + **Task (Taskfile)** or **Mage**
(orchestration) + **golangci-lint** (lint) + **gofumpt** (format) + **lefthook** (git hooks) +
**buf** (proto codegen).

---

## Tool 1: Go Workspaces (`go work`) — Dependency Linking

Go workspaces are built into Go 1.18+. No third-party tooling required for internal package
linking.

### `go.work` file

```
go 1.23

use (
    ./services/api
    ./services/worker
    ./pkg/shared
    ./pkg/events
    ./gen/go           // generated proto code (if applicable)
)

// optional: replace an external dep across the entire workspace
// replace example.com/somelib => ../local-somelib
```

Rules:
- `use` paths are relative to the directory containing `go.work`
- Each listed directory must contain a valid `go.mod`
- `replace` directives apply workspace-wide

### Internal package imports

No special syntax. Once a module is listed under `use`, any other workspace module imports it
via the full module path declared in that module's `go.mod`:

```go
// services/worker/main.go
// pkg/shared's go.mod declares: module github.com/myorg/myrepo/pkg/shared

import "github.com/myorg/myrepo/pkg/shared/config"
```

The workspace resolves this import to the local disk path. No `replace` directives needed
between workspace modules — that's the entire point of `go work`.

### Key commands

```bash
go work init ./services/api ./services/worker ./pkg/shared  # initialize workspace
go work use ./services/newservice     # add a new module
go work edit -dropuse ./services/old  # remove a module
go work sync                          # sync all go.mod files to workspace-resolved versions
go work verify                        # verify workspace consistency
```

`go work sync` runs MVS (Minimal Version Selection) across all modules collectively, then
upgrades each individual `go.mod` to match. Run after adding new external deps.

### CI: do NOT commit `go.work`

This is the most important Go workspace rule. Add to `.gitignore`:

```
go.work
go.work.sum
```

Reasons:
1. CI should validate each module's `go.mod` independently
2. Workspace mode can silently satisfy cross-module imports that wouldn't work if a module
   were published independently
3. `go work sync` can produce `go.mod` changes that aren't obvious to review

CI pattern — test each module independently:

```bash
for dir in services/api services/worker pkg/shared; do
  (cd $dir && go test ./... -race) &
done
wait
```

If you genuinely need workspace mode in CI (e.g., integration tests across modules), be explicit:

```bash
GOWORK=/path/to/go.work go test ./...
# or disable:
GOWORK=off go test ./...
```

---

## Tool 2: Task (Taskfile.yml) — Task Orchestration

Task dominates Go monorepos in 2025. Mage has niche adoption. Task's YAML approach wins over
Mage's Go-code approach for most teams: readable diffs, no build step for the build tool itself,
easier onboarding.

Install: `brew install go-task` or `go install github.com/go-task/task/v3/cmd/task@latest`

### Monorepo structure with includes

**Root `Taskfile.yml`:**

```yaml
version: '3'

includes:
  api:
    taskfile: ./services/api/Taskfile.yml
    dir: ./services/api
  worker:
    taskfile: ./services/worker/Taskfile.yml
    dir: ./services/worker
  shared:
    taskfile: ./pkg/shared/Taskfile.yml
    dir: ./pkg/shared

tasks:
  build:all:
    desc: Build all services (shared first, then services in parallel)
    cmds:
      - task: shared:build
      - task: api:build
      - task: worker:build

  test:all:
    deps: [api:test, worker:test, shared:test]  # parallel

  lint:all:
    desc: Lint all workspace modules
    cmds:
      - go work edit -json | jq -r '.Use[].DiskPath' | xargs -P4 -I{} sh -c 'cd {} && golangci-lint run ./...'

  generate:
    desc: Run buf generate + go generate
    cmds:
      - buf generate
      - go generate ./...
```

**Service-level `Taskfile.yml` (e.g., `services/api/Taskfile.yml`):**

```yaml
version: '3'

tasks:
  build:
    desc: Build api binary
    sources:
      - ./**/*.go
      - go.mod
      - go.sum
    generates:
      - ./bin/api
    cmds:
      - go build -o bin/api ./cmd/api

  test:
    desc: Run tests with race detector
    sources:
      - ./**/*.go
    cmds:
      - go test -race -count=1 ./...

  lint:
    sources:
      - ./**/*.go
    generates:
      - .task/lint.stamp
    cmds:
      - golangci-lint run ./...
      - touch .task/lint.stamp
```

### File-based caching

`sources` + `generates` is Task's caching mechanism. Task hashes source files; if unchanged since
last run (hash stored in `.task/`), it skips the task. Add `.task/` to `.gitignore`.

For tasks without a clear `generates` artifact, use stamp files:

```yaml
lint:
  sources: [./**/*.go]
  generates: [.task/lint.stamp]
  cmds:
    - golangci-lint run ./...
    - touch .task/lint.stamp
```

### CI: affected-only runs

Task has no built-in git-diff-based affected detection. Implement it with a shell script:

```bash
# Run tests only for changed modules
changed=$(git diff --name-only origin/main...HEAD | grep -oP '^(services|pkg)/[^/]+' | sort -u)
for mod in $changed; do
  (cd $mod && go test ./... -race)
done
```

Task's `sources` caching covers the local case: if source files haven't changed since the
last build, Task skips the task without running the test.

---

## Tool 3: golangci-lint — Unified Lint + Format

golangci-lint aggregates many linters into one tool. One `.golangci.yml` at repo root covers
all modules (it walks upward from where it's invoked).

**Current major version: v2.x** (released early 2025). The `version: "2"` key at the top
is required; without it, v2 treats the file as v1 format.

### Root `.golangci.yml`

```yaml
version: "2"

run:
  timeout: 5m
  tests: true
  modules-download-mode: readonly

linters:
  default: none   # start from zero (v2 replaces v1's disable-all)
  enable:
    # Correctness
    - errcheck       # check ignored errors
    - staticcheck    # comprehensive static analysis
    - unused         # unused code detection
    - ineffassign    # ineffectual variable assignments
    - govet          # vet checks

    # Style / quality
    - revive         # opinionated style (replaces deprecated golint)
    - gocritic       # wide set of diagnostic checks
    - misspell       # catch common misspellings

    # Imports
    - importas       # enforce import alias consistency

    # Safety
    - gosec          # security vulnerability patterns
    - bodyclose      # HTTP response body close check
    - noctx          # HTTP requests without context

    # Modern Go idioms
    - copyloopvar    # Go 1.22+ loop variable semantics
    - intrange       # prefer `for i := range n` over `for i := 0; i < n; i++`

  settings:
    revive:
      rules:
        - name: exported
          arguments: [checkPrivateReceivers]
        - name: unused-parameter
        - name: var-naming
    gosec:
      excludes: [G115]   # integer overflow — too noisy in practice

  exclusions:
    generated: strict
    presets: [common-false-positives]
    rules:
      - path: "_test\\.go$"
        linters: [gosec, errcheck]
      - path: "\\.pb\\.go$"        # generated proto files
        linters: [revive, gocritic, godot]
      - path: "mock_.*\\.go$"
        linters: [revive, gocritic]

formatters:
  enable:
    - gofumpt     # stricter gofmt (superset)
    - goimports   # import grouping + formatting
  settings:
    goimports:
      local-prefixes:
        - github.com/yourorg/yourrepo  # your module path prefix

issues:
  max-issues-per-linter: 0
  max-same-issues: 0
```

### v1 → v2 migration

```bash
golangci-lint config migrate   # auto-converts v1 config to v2
```

Key changes from v1:
- `disable-all` → `default: none`
- `linters-settings` → `linters.settings`
- `issues.exclude-rules` → `linters.exclusions.rules`
- Formatters (`gofmt`, `goimports`, `gofumpt`) moved to `formatters` section

### Running across workspace modules

golangci-lint doesn't natively walk `go.work` modules. Drive it from workspace metadata
(parallel, 4 at a time):

```bash
go work edit -json | jq -r '.Use[].DiskPath' | \
  xargs -P4 -I{} sh -c 'cd {} && golangci-lint run ./...'
```

golangci-lint finds `.golangci.yml` by walking upward from the invocation directory —
root config is used for every submodule automatically.

### Per-module overrides

v2 has no `extends`. Instead of per-module config files, use `path`-based exclusions in the
root config to handle generated code and special directories:

```yaml
# In root .golangci.yml
linters:
  exclusions:
    rules:
      - path: "gen/go/.*\\.pb\\.go$"
        linters: [revive, gocritic, godot]
      - path: "testutil/.*\\.go$"
        linters: [gosec]
```

### GitHub Actions

Run as a matrix over workspace modules:

```yaml
strategy:
  matrix:
    module: [services/api, services/worker, pkg/shared]
steps:
  - uses: golangci/golangci-lint-action@v8
    with:
      version: v2.x
      working-directory: ${{ matrix.module }}
```

---

## Tool 4: buf — Proto Codegen

`buf` manages protobuf linting, breaking-change detection, and code generation.
Current config version: **v2** (`buf.work.yaml` is deprecated).

### `buf.yaml` v2 — single workspace config

Place at repo root. This replaces the old `buf.work.yaml` + per-module `buf.yaml` pattern.

```yaml
# buf.yaml
version: v2

modules:
  - path: proto/common
    name: buf.build/yourorg/common      # optional: BSR name for remote publishing

  - path: proto/user
    name: buf.build/yourorg/user

  - path: proto/billing
    name: buf.build/yourorg/billing
    lint:
      use: [MINIMAL]    # module-level override (replaces, not merges, workspace default)

# External dependencies — pinned in buf.lock
deps:
  - buf.build/googleapis/googleapis
  - buf.build/grpc/grpc

lint:
  use: [STANDARD]
  except: [PACKAGE_DIRECTORY_MATCH]

breaking:
  use: [FILE]
```

Cross-module proto imports work automatically within the workspace — no explicit dep
declaration between workspace modules needed. Import paths are relative to each module root.

### `buf.gen.yaml` v2

```yaml
# buf.gen.yaml
version: v2

inputs:
  - directory: proto/user
  - directory: proto/billing
  - directory: proto/common

plugins:
  - remote: buf.build/protocolbuffers/go
    out: gen/go
    opt: [paths=source_relative]

  - remote: buf.build/connectrpc/go
    out: gen/go
    opt: [paths=source_relative]

  - remote: buf.build/grpc/go
    out: gen/go
    opt:
      - paths=source_relative
      - require_unimplemented_servers=false

managed:
  enabled: true
  override:
    - file_option: go_package_prefix
      value: github.com/yourorg/yourrepo/gen/go
```

Run: `buf generate` (reads everything from `buf.gen.yaml`).

### Integration with Go workspace

Generated Go code lives in its own module at `gen/go/` with its own `go.mod`, then listed
in `go.work`:

```
go 1.23

use (
    ./services/api
    ./services/worker
    ./gen/go          # generated proto code
    ./pkg/shared
)
```

Workflow:

```bash
buf generate    # regenerate from .proto files
go work sync    # sync any new deps introduced by generated code
```

---

## Tool 5: lefthook — Git Hooks

lefthook is the right choice for Go monorepos: written in Go, single binary, zero runtime deps,
parallel by default, fast.

### Install

```bash
go install github.com/evilmartians/lefthook@latest
# or: brew install lefthook

lefthook install   # installs hooks into .git/hooks/
```

### `lefthook.yml`

```yaml
pre-commit:
  parallel: true

  commands:
    lint:
      glob: "*.go"
      run: golangci-lint run --fix {staged_files}
      stage_fixed: true

    buf-lint:
      glob: "*.proto"
      run: buf lint

    buf-fmt:
      glob: "*.proto"
      run: buf format -w {staged_files}
      stage_fixed: true

    mod-tidy:
      glob: "go.{mod,sum}"
      run: go mod tidy && git diff --exit-code go.mod go.sum

pre-push:
  parallel: false
  commands:
    tests:
      glob: "*.go"
      run: go test ./... -race

commit-msg:
  commands:
    conventional:
      run: |
        msg=$(cat {1})
        if ! echo "$msg" | grep -qP '^(feat|fix|docs|style|refactor|test|chore|ci)(\(.+\))?: .+'; then
          echo "Commit message must follow Conventional Commits"
          exit 1
        fi
```

`{staged_files}` expands to staged files matching the glob. `stage_fixed: true` re-stages
auto-fixed files automatically.

### Caveat: per-file vs per-package linting

Passing individual files to golangci-lint bypasses some whole-package linters (`unused`,
`deadcode`). For pre-commit speed, this is acceptable. Run a full package lint on pre-push:

```yaml
pre-push:
  commands:
    full-lint:
      glob: "*.go"
      run: |
        go work edit -json | jq -r '.Use[].DiskPath' | \
          xargs -P4 -I{} sh -c 'cd {} && golangci-lint run ./...'
```

### Per-service roots

```yaml
pre-commit:
  parallel: true
  commands:
    api-lint:
      root: "services/api/"
      glob: "*.go"
      run: golangci-lint run --fix {staged_files}
      stage_fixed: true

    worker-lint:
      root: "services/worker/"
      glob: "*.go"
      run: golangci-lint run --fix {staged_files}
      stage_fixed: true
```

When `root` is set, `{staged_files}` only expands to files within that root. If no staged
files match, the command is skipped entirely.

---

## Full Picture

```
Developer commits
    ↓
lefthook pre-commit
    ↓ golangci-lint on staged .go files (fast, per-file)
    ↓ buf lint on staged .proto files
    ↓ go mod tidy check
    ↓ (fails → abort; passes → continue)
    ↓
go work resolves internal imports via local disk paths
    ↓
task build:all
    ↓ shared:build → api:build, worker:build (parallel)
    ↓ caches via sources/generates hash in .task/
    ↓
CI: test each module independently (GOWORK=off)
    ↓ golangci-lint matrix across modules
    ↓ git diff determines changed modules
    ↓ only changed modules + dependents are tested
```

---

## Summary Table

| Problem | Tool | Mechanism |
|---|---|---|
| Share code without module proxy | `go work` | `use` directive, implicit import resolution |
| Run tasks in dep order | Task (Taskfile) | `cmds:` sequential ordering |
| Skip unchanged packages | Task cache | `sources`/`generates` hash in `.task/` |
| CI: only changed modules | git diff script | `git diff --name-only` + module filter |
| Single lint config | golangci-lint | root `.golangci.yml` + filesystem walk-up |
| Enforce quality at commit | lefthook | `{staged_files}` + parallel commands |
| Proto codegen | buf | `buf.yaml` v2 workspace + `buf.gen.yaml` |

---

## Common Gotchas

- **`go.work` in version control** — Don't commit it. CI must validate each module's `go.mod`
  independently. Add `go.work` and `go.work.sum` to `.gitignore`.
- **golangci-lint v2 config format** — Missing `version: "2"` at the top causes v2 to parse
  as v1 (with warnings). Always include it.
- **golangci-lint no extends** — v2 has no config inheritance. Use path-based `exclusions.rules`
  in root config to handle generated/special directories instead of per-module configs.
- **buf v2 cross-module imports** — Import paths are relative to each module's root directory,
  not the workspace root. Two modules cannot expose the same import path.
- **Task `deps:` parallelism** — Tasks under `deps:` run in parallel. Use `cmds:` for sequential
  ordering when dep order matters (e.g., `shared:build` before `api:build`).
- **`go work sync` side effects** — Running `go work sync` may bump versions in individual
  `go.mod` files. Review diffs before committing.
