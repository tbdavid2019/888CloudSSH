#!/usr/bin/env python3
"""檢查並套用 888CloudSSH 每週相容上游 pnpm 工作區與 overrides 更新（遵循 minimumReleaseAge）。"""

from __future__ import annotations

import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
ROOT_PACKAGE = ROOT / "package.json"
FRONTEND_PACKAGE = ROOT / "frontend/package.json"
WORKSPACE_YAML = ROOT / "pnpm-workspace.yaml"
CHANGELOG = ROOT / "CHANGELOG.md"

DEFAULT_MIN_RELEASE_AGE_MINUTES = 10080  # 7 days (matches pnpm-workspace.yaml)

ALIGNED_FAMILIES: dict[str, tuple[tuple[str, str], ...]] = {
    "vitest": (("root", "vitest"), ("root", "@vitest/coverage-v8")),
    "typescript": (("root", "typescript"), ("frontend", "typescript")),
    "vite": (("frontend", "vite"), ("override", "vite")),
}


def parse_semver(version: str) -> tuple[int, int, int, str] | None:
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?", version.strip())
    if not match:
        return None
    return (
        int(match.group(1)),
        int(match.group(2)),
        int(match.group(3)),
        match.group(4) or "",
    )


def split_spec(spec: str) -> tuple[str, str] | None:
    stripped = spec.strip()
    if stripped.startswith(("^", "~")):
        prefix, raw = stripped[0], stripped[1:]
    else:
        prefix, raw = "", stripped
    if parse_semver(raw) is None:
        return None
    return prefix, raw


def read_workspace_config() -> tuple[int, dict[str, str]]:
    text = WORKSPACE_YAML.read_text(encoding="utf-8")
    min_age = DEFAULT_MIN_RELEASE_AGE_MINUTES
    m_age = re.search(r"^minimumReleaseAge:\s*(\d+)", text, flags=re.M)
    if m_age:
        min_age = int(m_age.group(1))

    overrides: dict[str, str] = {}
    in_overrides = False
    for line in text.splitlines():
        if re.match(r"^overrides:\s*$", line):
            in_overrides = True
            continue
        if in_overrides:
            if line and not line.startswith((" ", "\t", "#")):
                break
            m = re.match(r'^\s{2,}(["\']?[^:"\']+["\']?)\s*:\s*(["\']?)([^"\'#\s]+)\2', line)
            if m:
                key = m.group(1).strip("'\"")
                val = m.group(3).strip()
                overrides[key] = val
    return min_age, overrides


def write_workspace_override(pkg_name: str, new_spec: str) -> None:
    text = WORKSPACE_YAML.read_text(encoding="utf-8")
    escaped = re.escape(pkg_name)
    pattern = re.compile(rf'^(\s{{2,}}["\']?{escaped}["\']?\s*:\s*)([^\s#]+)(.*)$', flags=re.M)
    updated, count = pattern.subn(rf"\g<1>{new_spec}\g<3>", text, count=1)
    if count != 1:
        raise ValueError(f"Expected override {pkg_name!r} in pnpm-workspace.yaml")
    WORKSPACE_YAML.write_text(updated, encoding="utf-8")


def npm_view_times(package_name: str) -> dict[str, str]:
    result = subprocess.run(
        ["npm", "view", package_name, "time", "--json"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )
    data = json.loads(result.stdout.strip() or "{}")
    return data if isinstance(data, dict) else {}


def eligible_versions(
    package_name: str,
    min_age_minutes: int,
    now_utc: datetime | None = None,
) -> list[str]:
    times = npm_view_times(package_name)
    now = now_utc or datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=min_age_minutes)
    out: list[str] = []
    for ver, ts in times.items():
        if ver in ("created", "modified"):
            continue
        parsed = parse_semver(ver)
        if not parsed or parsed[3]:
            continue
        try:
            pub_dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        except ValueError:
            continue
        if pub_dt <= cutoff:
            out.append(ver)
    return out


def get_locked_versions(subdir: str | None = None) -> dict[str, str]:
    cmd = ["pnpm", "list", "--depth=0", "--json"] if not subdir else ["pnpm", "--dir", subdir, "list", "--depth=0", "--json"]
    result = subprocess.run(cmd, cwd=ROOT, check=True, capture_output=True, text=True, timeout=60)
    data = json.loads(result.stdout or "[]")
    locked: dict[str, str] = {}
    items = data if isinstance(data, list) else [data]
    for entry in items:
        for sec in ("dependencies", "devDependencies"):
            for pkg_name, meta in (entry.get(sec) or {}).items():
                if isinstance(meta, dict) and meta.get("version"):
                    locked[pkg_name] = str(meta["version"])
    return locked


def is_compatible_update(
    prefix: str,
    current_base: str,
    locked_version: str | None,
    latest: str,
) -> tuple[bool, str | None]:
    cur = parse_semver(current_base)
    lat = parse_semver(latest)
    if not cur or not lat or lat[3]:
        return False, None

    if prefix == "~":
        if lat[:2] != cur[:2]:
            return False, f"{locked_version or current_base} -> {latest}"
    elif cur[0] == 0:
        if lat[:2] != cur[:2]:
            return False, f"{locked_version or current_base} -> {latest}"
    elif lat[0] != cur[0]:
        return False, f"{locked_version or current_base} -> {latest}"

    baseline = parse_semver(locked_version) if locked_version else cur
    if baseline and lat[:3] > baseline[:3]:
        return True, None
    return False, None


def latest_eligible_compatible(
    pkg_name: str,
    prefix: str,
    current_base: str,
    locked_version: str | None,
    min_age_minutes: int,
) -> tuple[str | None, str | None]:
    vers = eligible_versions(pkg_name, min_age_minutes)
    compat = []
    highest_all: str | None = None
    highest_t = (-1, -1, -1)
    for v in vers:
        p = parse_semver(v)
        if not p:
            continue
        if p[:3] > highest_t:
            highest_t = p[:3]
            highest_all = v
        ok, _ = is_compatible_update(prefix, current_base, locked_version, v)
        if ok:
            compat.append(v)
    if compat:
        return max(compat, key=lambda s: parse_semver(s)[:3]), None  # type: ignore[index]
    if highest_all and highest_all != (locked_version or current_base):
        _, reason = is_compatible_update(prefix, current_base, locked_version, highest_all)
        if reason:
            return None, reason
    return None, None


def update_workspace_packages() -> tuple[list[tuple[str, str, str, str]], list[tuple[str, str]]]:
    min_age, overrides = read_workspace_config()
    root_pkg = json.loads(ROOT_PACKAGE.read_text(encoding="utf-8"))
    fe_pkg = json.loads(FRONTEND_PACKAGE.read_text(encoding="utf-8"))
    root_locked = get_locked_versions(None)
    fe_locked = get_locked_versions("frontend")

    updated: list[tuple[str, str, str, str]] = []
    skipped_majors: list[tuple[str, str]] = []
    handled: set[tuple[str, str]] = set()

    def get_target_dict_and_locked(scope: str, pkg_name: str) -> tuple[dict[str, str] | None, str | None, str]:
        if scope == "root":
            for sec in ("dependencies", "devDependencies"):
                if pkg_name in root_pkg.get(sec, {}):
                    return root_pkg[sec], root_locked.get(pkg_name), f"root:{sec}"
        elif scope == "frontend":
            for sec in ("dependencies", "devDependencies"):
                if pkg_name in fe_pkg.get(sec, {}):
                    return fe_pkg[sec], fe_locked.get(pkg_name), f"frontend:{sec}"
        elif scope == "override" and pkg_name in overrides:
            return overrides, overrides[pkg_name].lstrip("^~"), "workspace:override"
        return None, None, ""

    # 1. 對齊套件群組
    for fam_members in ALIGNED_FAMILIES.values():
        infos = []
        valid = True
        for scope, pkg_name in fam_members:
            store, lver, label = get_target_dict_and_locked(scope, pkg_name)
            if store is None:
                valid = False
                break
            sp = split_spec(store[pkg_name])
            if not sp:
                valid = False
                break
            infos.append((scope, pkg_name, store, sp[0], sp[1], lver, label))
        if not valid:
            continue
        for scope, pkg_name, *_ in infos:
            handled.add((scope, pkg_name))

        compat_sets: list[set[str]] = []
        for _scope, pkg_name, _store, prefix, base, lver, _label in infos:
            vers = eligible_versions(pkg_name, min_age)
            compat_sets.append(
                {v for v in vers if is_compatible_update(prefix or "^", base, lver, v)[0]}
            )
        common = set.intersection(*compat_sets) if compat_sets else set()
        if common:
            target = max(common, key=lambda s: parse_semver(s)[:3])  # type: ignore[index]
            for scope, pkg_name, store, prefix, base, lver, label in infos:
                old_v = lver or base
                new_spec = f"{prefix}{target}"
                if scope == "override":
                    write_workspace_override(pkg_name, new_spec)
                    overrides[pkg_name] = new_spec
                else:
                    store[pkg_name] = new_spec
                updated.append((label, pkg_name, old_v, target))

    # 2. 其餘套件（root, frontend, workspace overrides）
    for scope, pkg_obj, locked_map in (
        ("root", root_pkg, root_locked),
        ("frontend", fe_pkg, fe_locked),
    ):
        for sec in ("dependencies", "devDependencies"):
            sec_deps = pkg_obj.get(sec, {})
            for pkg_name, spec in list(sec_deps.items()):
                if (scope, pkg_name) in handled:
                    continue
                sp = split_spec(spec)
                if not sp:
                    continue
                prefix, base = sp
                lver = locked_map.get(pkg_name)
                target, skipped = latest_eligible_compatible(pkg_name, prefix, base, lver, min_age)
                if skipped:
                    skipped_majors.append((f"{scope}:{pkg_name}", skipped))
                if target:
                    sec_deps[pkg_name] = f"{prefix}{target}"
                    updated.append((f"{scope}:{sec}", pkg_name, lver or base, target))

    for pkg_name, spec in list(overrides.items()):
        if ("override", pkg_name) in handled:
            continue
        sp = split_spec(spec)
        if not sp:
            continue
        prefix, base = sp
        target, skipped = latest_eligible_compatible(pkg_name, prefix, base, base, min_age)
        if skipped:
            skipped_majors.append((f"override:{pkg_name}", skipped))
        if target:
            new_spec = f"{prefix}{target}"
            write_workspace_override(pkg_name, new_spec)
            overrides[pkg_name] = new_spec
            updated.append(("workspace:override", pkg_name, base, target))

    if updated:
        ROOT_PACKAGE.write_text(json.dumps(root_pkg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        FRONTEND_PACKAGE.write_text(json.dumps(fe_pkg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        subprocess.run(
            [
                "pnpm",
                "install",
                "--no-frozen-lockfile",
                "--config.strict-dep-builds=false",
            ],
            cwd=ROOT,
            check=True,
            timeout=300,
        )
        subprocess.run(
            [
                "pnpm",
                "dedupe",
                "--config.strict-dep-builds=false",
            ],
            cwd=ROOT,
            check=True,
            timeout=300,
        )

    return updated, skipped_majors


def update_changelog(npm_changes: list[tuple[str, str, str, str]]) -> None:
    if not npm_changes or not CHANGELOG.exists():
        return
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    bullets = [
        f"- `{sec}` `{pkg}` (`{old_v}` → `{new_v}`)"
        for sec, pkg, old_v, new_v in npm_changes
    ]
    changelog = CHANGELOG.read_text(encoding="utf-8")
    header = f"## {today}"
    if header in changelog:
        idx = changelog.find(header)
        after_header = changelog.find("\n", idx) + 1
        insert = "\n### Updated\n" + "\n".join(bullets) + "\n"
        changelog = changelog[:after_header] + insert + changelog[after_header:]
    else:
        entry = f"{header}\n\n### Updated\n" + "\n".join(bullets) + "\n\n"
        first_section = changelog.find("\n## ")
        if first_section != -1:
            changelog = changelog[: first_section + 1] + entry + changelog[first_section + 1 :]
        else:
            changelog = changelog.rstrip() + "\n\n" + entry
    CHANGELOG.write_text(changelog, encoding="utf-8")


def write_output(name: str, value: str) -> None:
    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with open(output_path, "a", encoding="utf-8") as handle:
            handle.write(f"{name}={value}\n")


def write_summary(
    npm_changes: list[tuple[str, str, str, str]],
    skipped_majors: list[tuple[str, str]],
) -> None:
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    lines = ["### 888CloudSSH Weekly Upstream Update Check", ""]
    if npm_changes:
        lines.append(f"- **PNPM updates ({len(npm_changes)})**:")
        for sec, pkg, old_v, new_v in npm_changes:
            lines.append(f"  - `{sec}` `{pkg}`: `{old_v}` -> `{new_v}`")
    else:
        lines.append("- **PNPM updates**: none eligible past minimumReleaseAge & semver guard")
    if skipped_majors:
        lines.append("")
        lines.append("#### Skipped Major / Minor-Locked Releases")
        for pkg, desc in skipped_majors:
            lines.append(f"- `{pkg}`: `{desc}`")
    text = "\n".join(lines) + "\n"
    print(text)
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as handle:
            handle.write(text)


def main() -> None:
    npm_changes, skipped_majors = update_workspace_packages()
    if npm_changes:
        update_changelog(npm_changes)
    write_output("changed", "true" if npm_changes else "false")
    write_summary(npm_changes, skipped_majors)


if __name__ == "__main__":
    main()
