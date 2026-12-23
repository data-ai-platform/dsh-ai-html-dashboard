#!/usr/bin/env python3
"""把重建后的产物同步到已通过 file: 安装的 profile（file: 依赖是复制，不感知更新）。

用法:
    python3 scripts/sync_profile.py --profile-dir ~/.dsh/profiles/web
"""
import argparse
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKAGE_NAME = "dsh-ai-html-dashboard"


def find_installed(profile: Path) -> list[Path]:
    hits: list[Path] = []
    for manifest in profile.rglob("package.json"):
        if "node_modules" not in manifest.parts:
            continue
        try:
            data = json.loads(manifest.read_text(encoding="utf-8"))
        except Exception:
            continue
        if data.get("name") == PACKAGE_NAME:
            hits.append(manifest.parent)
    return hits


def main() -> None:
    ap = argparse.ArgumentParser(description="同步插件产物到 profile")
    ap.add_argument("--profile-dir", required=True, help="profile 目录（含 node_modules）")
    args = ap.parse_args()

    profile = Path(args.profile_dir).expanduser().resolve()
    if not profile.is_dir():
        print(json.dumps({"ok": False, "error": "profile dir not found", "path": str(profile)}))
        sys.exit(1)

    targets = find_installed(profile)
    if not targets:
        print(json.dumps({
            "ok": False,
            "error": "plugin not installed in profile",
            "hint": "dsh plugin --profile <name> add file:<插件绝对路径>",
        }, ensure_ascii=False))
        sys.exit(1)

    for target in targets:
        dst_lib = target / "lib"
        if dst_lib.exists():
            shutil.rmtree(dst_lib)
        shutil.copytree(ROOT / "lib", dst_lib)
        for name in ("package.json", "cordis.patch.yml"):
            shutil.copy2(ROOT / name, target / name)
        print(json.dumps({"ok": True, "synced": str(target)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
