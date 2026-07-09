#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_DIR="${BIN_DIR:-$HOME/.local/bin}"
PI_HOME="${PI_HOME:-$HOME/.pi}"
PACKAGE_MANIFEST="${PACKAGE_MANIFEST:-$ROOT/package-manifest.json}"
DRY_RUN=0
PREFLIGHT=0
INSTALL_DEPS=1
INSTALL_PI_PACKAGES=1
LINK_CONFIG=1

usage() {
  cat <<'USAGE'
Usage: scripts/setup-machine.sh [options]

Options:
  --dry-run              Print actions without changing files
  --preflight            Validate commands, manifest, and link targets without changing files
  --skip-deps           Do not run npm/bun dependency installs
  --skip-pi-packages    Do not run pi install for package-manifest.json
  --skip-links          Do not create ~/.pi and ~/.local/bin symlinks
  -h, --help            Show this help

Environment:
  BIN_DIR               Where command symlinks are written (default: ~/.local/bin)
  PI_HOME               Pi home directory (default: ~/.pi)
  PACKAGE_MANIFEST      Pi package manifest to install (default: package-manifest.json)
USAGE
}

while (($#)); do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      ;;
    --preflight)
      PREFLIGHT=1
      ;;
    --skip-deps)
      INSTALL_DEPS=0
      ;;
    --skip-pi-packages)
      INSTALL_PI_PACKAGES=0
      ;;
    --skip-links)
      LINK_CONFIG=0
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

run() {
  printf '+'
  printf ' %q' "$@"
  printf '\n'
  if [[ "$DRY_RUN" == "0" ]]; then
    "$@"
  fi
}

need_command() {
  local command="$1"
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Missing required command: $command" >&2
    exit 1
  fi
}

need_install_command() {
  local command="$1"
  if command -v "$command" >/dev/null 2>&1; then
    return
  fi
  if [[ "$DRY_RUN" == "1" ]]; then
    echo "Dry run: would require command at install time: $command" >&2
    return
  fi
  echo "Missing required command: $command" >&2
  exit 1
}

command_status() {
  local command="$1"
  local path
  if path="$(command -v "$command" 2>/dev/null)"; then
    echo "Command OK: $command ($path)"
    return 0
  fi
  echo "Command missing: $command" >&2
  return 1
}

validate_manifest() {
  node -e '
const { readFileSync } = require("node:fs");
const manifestPath = process.argv[1];

function fail(message) {
  console.error(`Invalid package manifest: ${manifestPath}`);
  console.error(message);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  fail(error.message);
}

if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
  fail("manifest must be a JSON object");
}

if (!Array.isArray(manifest.packages)) {
  fail("manifest.packages must be an array");
}

const packages = new Set();
for (const [index, packageName] of manifest.packages.entries()) {
  if (typeof packageName !== "string" || packageName.trim() === "") {
    fail(`manifest.packages[${index}] must be a non-empty string`);
  }
  if (/\s/.test(packageName)) {
    fail(`manifest.packages[${index}] must not contain whitespace`);
  }
  if (packages.has(packageName)) {
    fail(`manifest.packages[${index}] duplicates ${packageName}`);
  }
  packages.add(packageName);
}

if (manifest.workarounds !== undefined && !Array.isArray(manifest.workarounds)) {
  fail("manifest.workarounds must be an array when present");
}

for (const [index, workaround] of (manifest.workarounds || []).entries()) {
  if (!workaround || typeof workaround !== "object" || Array.isArray(workaround)) {
    fail(`manifest.workarounds[${index}] must be an object`);
  }
  for (const field of ["id", "package", "reason", "dependency"]) {
    if (typeof workaround[field] !== "string" || workaround[field].trim() === "") {
      fail(`manifest.workarounds[${index}].${field} must be a non-empty string`);
    }
  }
  if (!packages.has(workaround.package)) {
    fail(`manifest.workarounds[${index}].package must reference a package in manifest.packages`);
  }
}

console.error(`Pi package manifest OK: ${manifestPath} (${manifest.packages.length} packages, ${(manifest.workarounds || []).length} workarounds)`);
' "$PACKAGE_MANIFEST"
}

json_packages() {
  node -e 'const manifest = require(process.argv[1]); for (const name of manifest.packages || []) console.log(name)' "$PACKAGE_MANIFEST"
}

json_pi_web_access_workaround_dependencies() {
  node -e 'const manifest = require(process.argv[1]); for (const workaround of manifest.workarounds || []) if (workaround.package === "npm:pi-web-access") console.log(workaround.dependency)' "$PACKAGE_MANIFEST"
}

link_plan() {
  printf '%s\t%s\n' "$ROOT/agent/AGENTS.md" "$PI_HOME/agent/AGENTS.md"
  printf '%s\t%s\n' "$ROOT/agent/mcp.json" "$PI_HOME/agent/mcp.json"
  printf '%s\t%s\n' "$ROOT/agent/models.json" "$PI_HOME/agent/models.json"
  printf '%s\t%s\n' "$ROOT/agent/permissions.json" "$PI_HOME/agent/permissions.json"
  printf '%s\t%s\n' "$ROOT/agent/settings.json" "$PI_HOME/agent/settings.json"
  printf '%s\t%s\n' "$ROOT/agent/extensions" "$PI_HOME/agent/extensions"
  printf '%s\t%s\n' "$ROOT/agent/contexts" "$PI_HOME/agent/contexts"
  printf '%s\t%s\n' "$ROOT/agent/prompts" "$PI_HOME/agent/prompts"
  printf '%s\t%s\n' "$ROOT/agent/skills" "$PI_HOME/agent/skills"
  printf '%s\t%s\n' "$ROOT/agent/agents" "$PI_HOME/agent/agents"
  printf '%s\t%s\n' "$ROOT/agent/context" "$PI_HOME/agent/context"
  printf '%s\t%s\n' "$ROOT/tools" "$PI_HOME/tools"
  printf '%s\t%s\n' "$ROOT/tools/tend" "$BIN_DIR/tend"
  printf '%s\t%s\n' "$ROOT/scripts/tend-app" "$BIN_DIR/tend-app"
}

LINK_NEEDS_UPDATE=0

describe_link_path() {
  local source="$1"
  local target="$2"
  local current
  LINK_NEEDS_UPDATE=0
  if [[ ! -e "$source" ]]; then
    echo "Missing link source: $source" >&2
    return 1
  fi
  if [[ -L "$target" ]]; then
    current="$(readlink "$target")"
    if [[ "$current" == "$source" ]]; then
      echo "Link OK: $target -> $source"
      return 0
    fi
    echo "Link update: $target -> $source (currently $current)"
    LINK_NEEDS_UPDATE=1
    return 0
  fi
  if [[ -e "$target" && ! -L "$target" ]]; then
    echo "Refusing to replace non-symlink path: $target" >&2
    return 1
  fi
  echo "Link create: $target -> $source"
  LINK_NEEDS_UPDATE=1
}

link_path() {
  local source="$1"
  local target="$2"
  describe_link_path "$source" "$target"
  if [[ "$LINK_NEEDS_UPDATE" == "1" ]]; then
    run ln -sfn "$source" "$target"
  fi
}

check_link_plan() {
  local failed=0
  local source
  local target
  while IFS=$'\t' read -r source target; do
    [[ -z "$source" ]] && continue
    if ! describe_link_path "$source" "$target"; then
      failed=1
    fi
  done < <(link_plan)
  return "$failed"
}

create_config_links() {
  local source
  local target
  run mkdir -p "$PI_HOME/agent" "$BIN_DIR"
  while IFS=$'\t' read -r source target; do
    [[ -z "$source" ]] && continue
    link_path "$source" "$target"
  done < <(link_plan)
}

preflight() {
  local failed=0
  local have_node=0
  echo "Tend setup preflight"
  echo "Root: $ROOT"
  echo "Pi home: $PI_HOME"
  echo "Bin dir: $BIN_DIR"
  echo "Package manifest: $PACKAGE_MANIFEST"

  if [[ "$INSTALL_DEPS" == "1" ]]; then
    command_status npm || failed=1
    command_status bun || failed=1
  else
    echo "Dependency install commands: skipped"
  fi

  if [[ "$INSTALL_PI_PACKAGES" == "1" ]]; then
    if command_status node; then
      have_node=1
    else
      failed=1
    fi
    command_status npm || failed=1
    command_status pi || failed=1
    if [[ "$have_node" == "1" ]]; then
      validate_manifest || failed=1
    fi
  else
    echo "Pi package install commands: skipped"
  fi

  if [[ "$LINK_CONFIG" == "1" ]]; then
    check_link_plan || failed=1
  else
    echo "Config links: skipped"
  fi

  if [[ "$failed" == "0" ]]; then
    echo "Preflight OK."
  else
    echo "Preflight failed." >&2
    exit 1
  fi
}

if [[ "$PREFLIGHT" == "1" ]]; then
  preflight
  exit 0
fi

if [[ "$INSTALL_PI_PACKAGES" == "1" ]]; then
  need_command node
  validate_manifest
fi

if [[ "$INSTALL_DEPS" == "1" ]]; then
  need_install_command npm
  need_install_command bun
  run bun install --cwd "$ROOT"
  run npm install --prefix "$ROOT/agent/extensions"
  run bun install --cwd "$ROOT/tools"
fi

if [[ "$INSTALL_PI_PACKAGES" == "1" ]]; then
  need_install_command npm
  need_install_command pi
  while IFS= read -r package; do
    [[ -z "$package" ]] && continue
    run pi install "$package"
  done < <(json_packages)

  if [[ "$DRY_RUN" == "1" ]]; then
    while IFS= read -r dependency; do
      [[ -z "$dependency" ]] && continue
      run npm install --prefix "\$(npm root -g)/pi-web-access" "$dependency"
    done < <(json_pi_web_access_workaround_dependencies)
  else
    pi_web_access_root="$(npm root -g)/pi-web-access"
    if [[ -d "$pi_web_access_root" ]]; then
      while IFS= read -r dependency; do
        [[ -z "$dependency" ]] && continue
        run npm install --prefix "$pi_web_access_root" "$dependency"
      done < <(json_pi_web_access_workaround_dependencies)
    else
      echo "Skipping pi-web-access workaround; global package not found at $pi_web_access_root" >&2
    fi
  fi
fi

if [[ "$LINK_CONFIG" == "1" ]]; then
  create_config_links
fi

echo "Tend setup complete."
