#!/usr/bin/env bash
# Deterministic tiered line-budget & ratchet audit for maintained source files (.ts, .tsx, .css).
# Tiers:
#   - page_shell:      100 lines (packages/frontend/src/app/**/page.tsx)
#   - custom_hook:     150 lines (packages/frontend/src/**/use[A-Z]*.{ts,tsx}, non-test)
#   - ui_component:    150 lines (packages/frontend/src/{components,app}/**/*.tsx, non-shell/hook/test)
#   - backend_handler: 200 lines (packages/backend/src/routes/*.ts, **/{handlers,controllers}/*.ts, *.{handler,controller,routes}.ts, non-test)
#   - other_source:    250 lines (all remaining maintained .ts, .tsx, .css files)
# Ratchet: scripts/line-budget-baseline.json holds temporary grandfathered counts during remediation.
#          Once empty ({}), permanent Zero-Baseline Lock applies across all tiers.

set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASELINE_FILE="$ROOT/scripts/line-budget-baseline.json"

python3 - "$ROOT" "$BASELINE_FILE" <<'EOF'
import json
import os
import re
import sys

root = sys.argv[1]
baseline_path = sys.argv[2]

TIERS = {
    "page_shell": 100,
    "custom_hook": 150,
    "ui_component": 150,
    "backend_handler": 200,
    "other_source": 250,
}

IGNORED_DIRS = {"node_modules", ".next", "dist", "coverage", ".git"}
TEST_SUFFIXES = (".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx")
FRONTEND_ROUTE_SPECIALS = {
    "page.tsx",
    "layout.tsx",
    "error.tsx",
    "global-error.tsx",
    "loading.tsx",
    "not-found.tsx",
}


def is_test_file(rel_posix: str, filename: str) -> bool:
    return "/__tests__/" in f"/{rel_posix}" or filename.endswith(TEST_SUFFIXES)


def classify_file(rel_path: str) -> tuple[str, int]:
    rel_posix = rel_path.replace("\\", "/")
    filename = os.path.basename(rel_posix)

    if is_test_file(rel_posix, filename):
        return "other_source", TIERS["other_source"]

    if rel_posix.startswith("packages/frontend/src/"):
        if rel_posix.startswith("packages/frontend/src/app/") and filename == "page.tsx":
            return "page_shell", TIERS["page_shell"]
        if re.match(r"^use[A-Z].*\.(ts|tsx)$", filename):
            return "custom_hook", TIERS["custom_hook"]
        if filename.endswith(".tsx") and (
            rel_posix.startswith("packages/frontend/src/components/")
            or (
                rel_posix.startswith("packages/frontend/src/app/")
                and filename not in FRONTEND_ROUTE_SPECIALS
            )
        ):
            return "ui_component", TIERS["ui_component"]
        return "other_source", TIERS["other_source"]

    if rel_posix.startswith("packages/backend/src/"):
        if (
            rel_posix.startswith("packages/backend/src/routes/")
            or "/handlers/" in rel_posix
            or "/controllers/" in rel_posix
            or filename.endswith((".handler.ts", ".controller.ts", ".routes.ts"))
        ):
            return "backend_handler", TIERS["backend_handler"]
        return "other_source", TIERS["other_source"]

    return "other_source", TIERS["other_source"]


baseline: dict[str, int] = {}
if os.path.exists(baseline_path):
    with open(baseline_path, "r", encoding="utf-8") as f:
        loaded = json.load(f)
    if not isinstance(loaded, dict):
        print(f"[FAIL] {baseline_path} must be a JSON object mapping relative paths to line counts.")
        sys.exit(1)
    baseline = loaded

scan_dirs = [
    os.path.join(root, "packages", "frontend", "src"),
    os.path.join(root, "packages", "backend", "src"),
    os.path.join(root, "packages", "contracts", "src"),
    os.path.join(root, "scripts"),
]

seen_files: dict[str, tuple[str, int, int]] = {}

dangerfile_path = os.path.join(root, "dangerfile.ts")
if os.path.isfile(dangerfile_path):
    with open(dangerfile_path, "r", encoding="utf-8", errors="ignore") as fp:
        seen_files["dangerfile.ts"] = ("other_source", TIERS["other_source"], sum(1 for _ in fp))

for s_dir in scan_dirs:
    if not os.path.exists(s_dir):
        continue
    is_scripts_dir = os.path.basename(s_dir) == "scripts"
    allowed_exts = (".ts", ".cjs", ".mjs") if is_scripts_dir else (".ts", ".tsx", ".css")
    for dirpath, dirnames, filenames in os.walk(s_dir):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORED_DIRS)
        for fn in sorted(filenames):
            if fn.endswith(".d.ts") or not fn.endswith(allowed_exts):
                continue
            full_path = os.path.join(dirpath, fn)
            rel_path = os.path.relpath(full_path, root).replace("\\", "/")
            with open(full_path, "r", encoding="utf-8", errors="ignore") as fp:
                lines = sum(1 for _ in fp)
            category, limit = classify_file(rel_path)
            seen_files[rel_path] = (category, limit, lines)

exit_code = 0
new_violations = []
grew_violations = []
stale_entries = []
invalid_entries = []
grandfathered = {cat: 0 for cat in TIERS}
reduced_notes = []

for rel_path, allowed in sorted(baseline.items()):
    if not isinstance(allowed, int) or allowed <= 0:
        invalid_entries.append((rel_path, allowed, "baseline value must be a positive integer"))
        exit_code = 1
        continue
    if rel_path not in seen_files:
        stale_entries.append((rel_path, allowed, "file does not exist or is excluded"))
        exit_code = 1
        continue
    category, limit, actual = seen_files[rel_path]
    if allowed > TIERS["other_source"]:
        invalid_entries.append((rel_path, allowed, f"exceeds hard ceiling {TIERS['other_source']}"))
        exit_code = 1
    if actual <= limit:
        stale_entries.append((rel_path, allowed, f"already <= tier limit ({actual} <= {limit}); remove from baseline"))
        exit_code = 1

for rel_path, (category, limit, actual) in sorted(seen_files.items()):
    if actual > TIERS["other_source"] and rel_path not in baseline:
        new_violations.append((category, rel_path, actual, limit))
        exit_code = 1
        continue
    if actual > limit:
        if rel_path in baseline:
            allowed = baseline[rel_path]
            if isinstance(allowed, int) and actual > allowed:
                grew_violations.append((category, rel_path, actual, allowed, limit))
                exit_code = 1
            else:
                grandfathered[category] += 1
                if isinstance(allowed, int) and actual < allowed:
                    reduced_notes.append((rel_path, allowed, actual, limit))
        else:
            new_violations.append((category, rel_path, actual, limit))
            exit_code = 1

print("=== TIERED LINE BUDGET AUDIT (100/150/150/200/250) ===")
for cat, lim in TIERS.items():
    print(f"  - {cat:<16} limit={lim:3d} | baselined={grandfathered[cat]}")
print(f"  Total scanned: {len(seen_files)} | Total baselined: {sum(grandfathered.values())}")

if invalid_entries:
    print(f"\n[FAIL] {len(invalid_entries)} invalid baseline entry/entries:")
    for rel_path, val, reason in invalid_entries:
        print(f"  - {rel_path}: {val} ({reason})")

if stale_entries:
    print(f"\n[FAIL] {len(stale_entries)} stale/graduated baseline entry/entries (remove to ratchet down):")
    for rel_path, val, reason in stale_entries:
        print(f"  - {rel_path}: {val} ({reason})")

if grew_violations:
    print(f"\n[FAIL] {len(grew_violations)} baselined file(s) grew above their recorded line budget:")
    for cat, rel_path, actual, allowed, limit in grew_violations:
        print(f"  - [{cat}] {rel_path}: {actual} > {allowed} baseline (target <= {limit})")

if new_violations:
    print(f"\n[FAIL] {len(new_violations)} unbaselined file(s) exceed tier limit:")
    for cat, rel_path, actual, limit in new_violations:
        print(f"  - [{cat}] {rel_path}: {actual} > {limit}")

if reduced_notes:
    print(f"\n[INFO] {len(reduced_notes)} baselined file(s) shrank; you may ratchet baseline lower.")

if exit_code == 0:
    if len(baseline) == 0:
        print("\n[PASS] Permanent Zero-Baseline Lock: 0 exceptions across all 5 tiers.")
    else:
        print(f"\n[PASS] Tiered ratchet holds: 0 new violations, 0 regressions, {len(baseline)} grandfathered entries.")

sys.exit(exit_code)
EOF
