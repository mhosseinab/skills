# Python Monorepo Reference

Stack: **uv workspaces** (dependency linking) + **Task (Taskfile)** or **Pants** (orchestration) +
**Ruff** (lint + format) + **pre-commit** or **lefthook** (git hooks).

---

## Tool 1: uv Workspaces — Dependency Linking

`uv` (astral-sh/uv) is the modern Python package manager. Workspaces are its monorepo feature,
introduced in uv 0.2+. A single `uv.lock` covers the entire workspace.

### Directory structure

```
myrepo/
├── pyproject.toml          ← workspace root (declares members)
├── uv.lock                 ← single lockfile for all members
├── packages/
│   ├── core/
│   │   └── pyproject.toml
│   └── shared/
│       └── pyproject.toml
└── apps/
    ├── api/
    │   └── pyproject.toml
    └── worker/
        └── pyproject.toml
```

### Root `pyproject.toml`

```toml
[project]
name = "myrepo"
version = "0.1.0"
requires-python = ">=3.12"

[tool.uv.workspace]
members = ["packages/*", "apps/*"]
# exclude = ["packages/experimental"]  # optional

# Declare internal deps as workspace sources at root level
[tool.uv.sources]
core   = { workspace = true }
shared = { workspace = true }

[build-system]
requires = ["uv_build>=0.11.18,<0.12"]
build-backend = "uv_build"
```

### Member `pyproject.toml` (e.g., `apps/api/pyproject.toml`)

```toml
[project]
name = "api"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = [
    "core",            # internal dep — listed by name
    "fastapi>=0.115",
]

# The workspace:* equivalent: { workspace = true }
[tool.uv.sources]
core = { workspace = true }

[build-system]
requires = ["uv_build>=0.11.18,<0.12"]
build-backend = "uv_build"
```

There is no `workspace:*` shorthand — `{ workspace = true }` is the only form. Internal deps
are installed as editable installs automatically.

### Key commands

```bash
uv lock                        # lock entire workspace (always global)
uv sync                        # sync workspace root env
uv sync --package api          # sync only api's env
uv run python -m api           # run in workspace root context
uv run --package api uvicorn api.main:app  # run in specific member context
uv add fastapi --package api   # add external dep to a member
uv add core --package api      # add internal dep (auto-resolves workspace)
```

### Caching

uv uses a **global content-addressable cache** at `~/.cache/uv` (Linux/macOS). All projects and
workspaces share it via hard links — no copies. Override with `UV_CACHE_DIR`.

For CI: `uv cache prune --ci` at job end drops downloaded wheels but keeps source-built ones,
keeping cache size manageable across runs.

### One virtualenv for the entire workspace

`uv sync` creates a **single `.venv` at the repo root**. All workspace members are installed
into it as editable installs. There is no per-package virtualenv — no version skew, no
per-project interpreter switching in your IDE.

```bash
uv sync --group dev       # creates .venv, installs everything including dev tools
source .venv/bin/activate # or point your IDE to .venv/bin/python once, at root
```

Add `.venv/` and `.task/` to `.gitignore`.

---

## Tool 2: Task Orchestration

### Recommended: Task (Taskfile.yml)

Task is a YAML-based task runner with file-hash caching. It's **language-agnostic** — despite
being distributed as a Go binary, it has nothing to do with Go and requires no Go installation.
It works with any language stack. It's the right choice for most Python monorepos; Pants is the
upgrade path if you need fine-grained per-file caching and automatic import-based dependency inference.

**Install (no Go required):**

```bash
# macOS / Linux via Homebrew
brew install go-task

# Linux: direct install script (no Go needed)
sh -c "$(curl --location https://taskfile.dev/install.sh)" -- -d -b ~/.local/bin

# pip (thin wrapper that downloads the binary)
pip install go-task --break-system-packages
```

Or download a binary directly from https://github.com/go-task/task/releases — pick the
`task_linux_amd64.tar.gz` / `task_darwin_arm64.tar.gz` for your platform.

If you already have Go: `go install github.com/go-task/task/v3/cmd/task@latest` also works,
but it's not required.

**Root `Taskfile.yml`:**

```yaml
version: '3'

includes:
  core:
    taskfile: ./packages/core/Taskfile.yml
    dir: ./packages/core
  api:
    taskfile: ./apps/api/Taskfile.yml
    dir: ./apps/api
  worker:
    taskfile: ./apps/worker/Taskfile.yml
    dir: ./apps/worker

tasks:
  lint:
    desc: Lint all packages
    cmds:
      - task: core:lint
      - task: api:lint
      - task: worker:lint

  test:
    desc: Test in dependency order
    cmds:
      - task: core:test   # sequential: core must pass before api
      - task: api:test
      - task: worker:test

  build:
    deps: [core:build]    # deps run in parallel; cmds run after all deps complete
    cmds:
      - task: api:build
      - task: worker:build
```

**Package-level `Taskfile.yml` (e.g., `apps/api/Taskfile.yml`):**

```yaml
version: '3'

tasks:
  lint:
    sources:
      - src/**/*.py
      - pyproject.toml
    generates:
      - .task/lint.stamp
    cmds:
      - uv run ruff check src/
      - uv run ruff format --check src/
      - touch .task/lint.stamp

  typecheck:
    sources:
      - src/**/*.py
    generates:
      - .task/typecheck.stamp
    cmds:
      - uv run mypy src/
      - touch .task/typecheck.stamp

  test:
    deps: [lint, typecheck]
    sources:
      - src/**/*.py
      - tests/**/*.py
    generates:
      - .task/test.stamp
    cmds:
      - uv run pytest tests/ -x
      - touch .task/test.stamp

  build:
    sources:
      - src/**/*.py
      - pyproject.toml
    generates:
      - dist/*.whl
    cmds:
      - uv build
```

**`deps` vs `cmds` ordering:** Tasks in `deps:` run in parallel. Tasks in `cmds:` run sequentially.
Put upstream tasks in `cmds:` before the downstream task to enforce dep order.

**Caching:** Task hashes `sources` files and stores state in `.task/`. If unchanged, skips the task.
Add `.task/` to `.gitignore`.

> **Upgrade path:** If you have >10 packages and need per-file caching or import-based dependency
> inference, replace Task with [Pants](https://www.pantsbuild.org/). Not needed for most projects.

### CI: affected-only runs

Task has no `--affected` built-in. A naive loop over changed package names is wrong — if
`packages/shared` changes, `apps/api` and `apps/worker` (which depend on it) must also run.
Use a reverse-dependency map:

```bash
#!/usr/bin/env bash
CHANGED=$(git diff --name-only origin/main...HEAD)

declare -A RDEPS=(
  [shared]="api worker"
  [events]="api worker"
)

PACKAGES=()
mark() {
  local pkg=$1
  [[ " ${PACKAGES[*]} " =~ " ${pkg} " ]] && return
  PACKAGES+=("$pkg")
  for dep in ${RDEPS[$pkg]:-}; do mark "$dep"; done
}

echo "$CHANGED" | grep -q "^packages/shared/" && mark "shared"
echo "$CHANGED" | grep -q "^packages/events/" && mark "events"
echo "$CHANGED" | grep -q "^apps/api/"        && mark "api"
echo "$CHANGED" | grep -q "^apps/worker/"     && mark "worker"

for pkg in "${PACKAGES[@]}"; do task "${pkg}:test"; done
```

**Simpler alternative:** run `task test:all` every time. Task's `sources`/`generates` caching
skips packages whose files haven't changed. Same outcome, no script to maintain.

---

## Tool 3: Ruff — Unified Lint + Format

Ruff is the Biome of Python: one tool, one config, replaces Flake8 + Black + isort + more.

### Config placement

Put all config in root `pyproject.toml`. Ruff searches upward from each file for the nearest
`[tool.ruff]` section. Subpackages with their own `pyproject.toml` but no `[tool.ruff]` section
automatically fall through to root config. Only add `extend` in a subpackage if you need overrides:

```toml
# packages/proto-gen/pyproject.toml (generated code — relax rules)
[tool.ruff]
extend = "../../pyproject.toml"
lint.ignore = ["E501", "F401", "N"]
```

### Root `pyproject.toml` — complete Ruff config

```toml
[tool.ruff]
line-length = 88
indent-width = 4
target-version = "py312"
src = ["src"]   # tells Ruff where source roots are for import resolution

[tool.ruff.lint]
select = [
    "E",    # pycodestyle errors
    "W",    # pycodestyle warnings
    "F",    # Pyflakes
    "I",    # isort
    "B",    # flake8-bugbear
    "UP",   # pyupgrade
    "N",    # pep8-naming
    "F401", # unused imports  ← Biome noUnusedImports equivalent
    "F841", # unused locals   ← Biome noUnusedVariables equivalent
]
ignore = [
    "E501",  # line too long — handled by formatter
    "B008",  # function calls in default arguments
]
fixable = ["ALL"]

[tool.ruff.lint.per-file-ignores]
"tests/**/*.py" = ["S101", "F841"]   # allow assert, unused vars in tests
"__init__.py"   = ["F401"]           # allow re-exports in __init__

[tool.ruff.lint.isort]
known-first-party = ["core", "api", "worker"]  # list all workspace package names

[tool.ruff.format]
quote-style = "double"
indent-style = "space"
docstring-code-format = true
```

### Biome → Ruff rule mapping

| Biome rule | Ruff equivalent | Notes |
|---|---|---|
| `noUnusedImports` | `F401` | Auto-fixable |
| `noUnusedVariables` | `F841` | Catches assigned-but-unused locals |
| `useConst` | No equivalent | Python has no `const` — use `RUF012` for mutable class vars |

**Important:** Ruff does not support merging configs. A subpackage with `[tool.ruff]` in its
`pyproject.toml` fully replaces the root config unless it uses `extend`. Keep tooling config
at root only; use `extend` only for genuine exceptions.

---

## Tool 4: Type Checking — mypy

Use mypy for CI gating. It's stricter and has broader plugin ecosystem support.
For editor experience, pyright (VS Code's built-in checker) works alongside mypy without config conflicts.

### mypy — root `pyproject.toml`

```toml
[tool.mypy]
python_version = "3.12"
strict = true
warn_return_any = true

# List all internal package source roots explicitly (no glob support in mypy_path)
mypy_path = "$MYPY_CONFIG_FILE_DIR/packages/core/src:$MYPY_CONFIG_FILE_DIR/packages/shared/src"

[[tool.mypy.overrides]]
module = "core.*"
disallow_untyped_defs = true

# Suppress missing stubs for third-party libs
[[tool.mypy.overrides]]
module = ["untyped_lib.*"]
ignore_missing_imports = true
```

### How mypy finds this config — critical distinction from Ruff

**mypy does not walk up the directory tree per file.** It reads config from the directory where
it is *invoked* — not from the file being checked. Running `uv run mypy src/` from inside
`apps/api/` finds no `[tool.mypy]`, silently falls back to non-strict defaults, and your
`strict = true` is ignored.

**Always invoke mypy from the repo root:**

```bash
uv run mypy apps/ packages/
```

This is the opposite of Ruff, which discovers config per-file by walking upward.

**Do not put `[tool.mypy]` in subpackage `pyproject.toml` files.** mypy has no `extend`
mechanism — a subpackage config fully replaces the root. All mypy config stays at root only.

---

## Tool 5: Git Hooks — pre-commit

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.9.0   # check for latest at github.com/astral-sh/ruff-pre-commit/releases
    hooks:
      - id: ruff-check    # linter (must run before formatter)
        args: [--fix]
        types_or: [python, pyi]
      - id: ruff-format   # formatter
        types_or: [python, pyi]

  # Do NOT use pre-commit/mirrors-mypy here.
  # That hook runs mypy in an isolated virtualenv with no access to your uv workspace's
  # editable installs — `from shared import ...` produces false ImportError failures.
  # Use language: system so it runs in your project's .venv instead:
  - repo: local
    hooks:
      - id: mypy
        name: mypy
        language: system              # uses .venv, not an isolated env
        entry: uv run mypy
        args: [apps/, packages/, --config-file, pyproject.toml]
        types: [python]
        pass_filenames: false         # mypy needs whole-package context, not individual files

  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v5.0.0
    hooks:
      - id: trailing-whitespace
      - id: end-of-file-fixer
      - id: check-yaml
      - id: check-toml
      - id: check-merge-conflict
```

pre-commit **automatically passes only staged files** to Ruff. mypy uses `pass_filenames: false`
because it needs whole-package context to resolve imports correctly.

```bash
uv tool install pre-commit   # install once
pre-commit install            # wire up .git/hooks/
pre-commit run --all-files    # run manually on everything
```

---

## Shared `pyproject.toml` Pattern

Keep all tooling config at root. Packages only declare project metadata:

```toml
# packages/core/pyproject.toml
[project]
name = "core"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = []

[build-system]
requires = ["uv_build>=0.11.18,<0.12"]
build-backend = "uv_build"

# No [tool.ruff], [tool.mypy], [tool.pytest] — all from root
```

### Dev dependencies at root

Use `[dependency-groups]` (PEP 735, supported by uv):

```toml
# root pyproject.toml
[dependency-groups]
dev = [
    "pytest>=8",
    "pytest-asyncio>=0.25",   # required for asyncio_mode = "auto"
    "pytest-cov>=5",
    "mypy>=1.15",
    "ruff>=0.9",
    "pydantic[mypy]>=2.0",    # provides the pydantic.mypy plugin
    "types-requests",
]
```

Install with `uv sync --group dev`. The `--group dev` flag is also what CI should pass.

---

## CI — GitHub Actions

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v5
        with:
          enable-cache: true
      - run: uv sync --frozen --group dev
        # --frozen: fail if uv.lock is out of date
      - run: uv run ruff check apps/ packages/
      - run: uv run ruff format --check apps/ packages/
      - run: uv run mypy apps/ packages/   # always from repo root
      - run: uv run pytest apps/ packages/ -x --cov
      - run: uv cache prune --ci
```

---

## Deploying One App from the Monorepo

The hard part of a Python monorepo isn't building — it's Docker. You need an image for
`apps/api` that includes `packages/shared` without shipping the whole repo or dev toolchain.

```dockerfile
# apps/api/Dockerfile
FROM python:3.12-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app

# Copy manifests first (dep install layer is cached separately from source)
COPY pyproject.toml uv.lock ./
COPY packages/shared/pyproject.toml packages/shared/pyproject.toml
COPY apps/api/pyproject.toml        apps/api/pyproject.toml

RUN uv sync \
    --package api \    # install only api + its transitive deps (shared, events, etc.)
    --no-dev \         # exclude pytest, mypy, ruff
    --frozen \         # fail if uv.lock is stale
    --no-editable      # copy source into site-packages; image needs no source tree

# Copy source after dep install (changes here don't bust dep cache)
COPY packages/shared/src packages/shared/src
COPY apps/api/src        apps/api/src

FROM python:3.12-slim
COPY --from=builder /app/.venv /app/.venv
ENV PATH="/app/.venv/bin:$PATH"
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

`--no-editable` is the critical flag: without it, editable installs point back at source paths
in the build context and the final image requires the source tree to be mounted.

---

## Common Gotchas

- **No `workspace:*` shorthand** — Python's uv uses `{ workspace = true }`, not a special version string.
- **mypy invocation location** — mypy reads config from CWD, not per-file like Ruff. Always run
  `uv run mypy apps/ packages/` from the repo root. Running from a subpackage silently ignores `strict = true`.
- **mypy no-extend problem** — Don't put `[tool.mypy]` in subpackages; it fully replaces root config (no merge).
- **pre-commit mirrors-mypy isolation** — The standard `pre-commit/mirrors-mypy` hook runs in an
  isolated env with no access to workspace editable installs. Use `language: system` + `pass_filenames: false` instead.
- **`--frozen` in CI** — Always pass `uv sync --frozen` in CI. Without it, uv silently updates
  deps if `uv.lock` is stale, meaning CI may test different versions than developers have locally.
- **`--no-editable` in Docker** — Editable installs point at source paths in the build context.
  Use `uv sync --package api --no-editable` in Dockerfiles so the `.venv` is self-contained.
- **Ruff config discovery** — A subpackage's `pyproject.toml` with `[tool.ruff]` overrides root.
  Use `extend` if you need subpackage overrides, or omit `[tool.ruff]` entirely.
- **`uv.lock` is committed** — Unlike `go.work.sum`, `uv.lock` is not gitignored. It is the
  canonical lockfile for the whole workspace.
- **Task `deps` parallelism** — Tasks in `deps:` run in parallel. Use `cmds:` for sequential ordering.
