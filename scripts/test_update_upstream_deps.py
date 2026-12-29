#!/usr/bin/env python3
"""Unit tests for 888CloudSSH automated weekly upstream updater."""

from __future__ import annotations

import importlib.util
import json
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
UPDATER_PATH = ROOT / "scripts/update-upstream-deps.py"


def load_updater():
    spec = importlib.util.spec_from_file_location("update_upstream_deps", UPDATER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Update888CloudSSHUpstreamTest(unittest.TestCase):
    def setUp(self) -> None:
        self.updater = load_updater()

    def test_eligible_versions_enforces_minimum_release_age(self) -> None:
        now = datetime(2026, 12, 29, 0, 0, tzinfo=timezone.utc)
        times = {
            "created": "2020-01-01T00:00:00Z",
            "modified": "2026-12-28T00:00:00Z",
            "4.1.12": (now - timedelta(days=20)).isoformat(),
            "4.1.13": (now - timedelta(days=3)).isoformat(),
        }
        with mock.patch.object(self.updater, "npm_view_times", return_value=times):
            res = self.updater.eligible_versions("vitest", 10080, now_utc=now)
        self.assertEqual(res, ["4.1.12"])

    def test_main_updates_root_frontend_workspace_override_and_changelog(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            (tmp_root / "frontend").mkdir(parents=True)
            shutil.copy2(ROOT / "package.json", tmp_root / "package.json")
            shutil.copy2(ROOT / "frontend/package.json", tmp_root / "frontend/package.json")
            shutil.copy2(ROOT / "pnpm-workspace.yaml", tmp_root / "pnpm-workspace.yaml")
            shutil.copy2(ROOT / "CHANGELOG.md", tmp_root / "CHANGELOG.md")

            root_pkg = json.loads((tmp_root / "package.json").read_text(encoding="utf-8"))
            fe_pkg = json.loads((tmp_root / "frontend/package.json").read_text(encoding="utf-8"))
            root_locked = {k: v.lstrip("^~") for k, v in root_pkg["devDependencies"].items()}
            fe_locked = {
                **{k: v.lstrip("^~") for k, v in fe_pkg["dependencies"].items()},
                **{k: v.lstrip("^~") for k, v in fe_pkg["devDependencies"].items()},
            }

            def fake_eligible(pkg: str, min_age: int) -> list[str]:
                if pkg in ("vitest", "@vitest/coverage-v8"):
                    return ["4.1.12", "4.1.13", "5.0.0"]
                if pkg == "typescript":
                    return ["5.7.0", "5.9.3", "6.0.0"]
                if pkg == "vite":
                    return ["6.4.6", "6.4.7", "8.0.0"]
                if pkg == "dompurify":
                    return ["3.5.0", "3.5.2"]
                return []

            cmds = []

            def fake_run(cmd, cwd=None, check=True, timeout=300):
                cmds.append(cmd)
                self.assertIn(cmd[:2], (["pnpm", "install"], ["pnpm", "dedupe"]))
                return mock.Mock(returncode=0)

            with (
                mock.patch.object(self.updater, "ROOT", tmp_root),
                mock.patch.object(self.updater, "ROOT_PACKAGE", tmp_root / "package.json"),
                mock.patch.object(self.updater, "FRONTEND_PACKAGE", tmp_root / "frontend/package.json"),
                mock.patch.object(self.updater, "WORKSPACE_YAML", tmp_root / "pnpm-workspace.yaml"),
                mock.patch.object(self.updater, "CHANGELOG", tmp_root / "CHANGELOG.md"),
                mock.patch.object(self.updater, "get_locked_versions", side_effect=[root_locked, fe_locked]),
                mock.patch.object(self.updater, "eligible_versions", side_effect=fake_eligible),
                mock.patch.object(self.updater.subprocess, "run", side_effect=fake_run),
            ):
                self.updater.os.environ.pop("GITHUB_OUTPUT", None)
                self.updater.os.environ.pop("GITHUB_STEP_SUMMARY", None)
                self.updater.main()

            updated_root = json.loads((tmp_root / "package.json").read_text(encoding="utf-8"))
            updated_fe = json.loads((tmp_root / "frontend/package.json").read_text(encoding="utf-8"))
            self.assertEqual(updated_root["devDependencies"]["vitest"], "4.1.13")
            self.assertEqual(updated_root["devDependencies"]["@vitest/coverage-v8"], "4.1.13")
            self.assertEqual(updated_root["devDependencies"]["typescript"], "^5.9.3")
            self.assertEqual(updated_fe["devDependencies"]["typescript"], "^5.9.3")
            self.assertEqual(updated_fe["devDependencies"]["vite"], "^6.4.7")
            self.assertEqual(updated_fe["dependencies"]["dompurify"], "^3.5.2")
            ws_text = (tmp_root / "pnpm-workspace.yaml").read_text(encoding="utf-8")
            self.assertIn("vite: 6.4.7", ws_text)
            self.assertIn("dompurify", (tmp_root / "CHANGELOG.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
