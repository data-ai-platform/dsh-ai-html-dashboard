#!/usr/bin/env python3
"""把 dsh 发布包里的 @deepseek-ai/* 宿主依赖链进插件 node_modules。

macOS / Linux 用符号链接（Windows 版 junction 的等价做法）。必须在 npm install
之后运行，npm install 会清掉这个链接。

用法:
    python3 scripts/link_deps.py [--host <宿主的 @deepseek-ai 目录或 node_modules 目录>]

宿主探测顺序: --host → DSH_HOST_MODULES → ~/.workbuddy/binaries/dsh-host/*/node_modules
→ 全局 npm root → ~/.npm/_npx/*/node_modules。
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "node_modules" / "@deepseek-ai"
SCOPE = "@deepseek-ai"


def candidates() -> list[Path]:
    found: list[Path] = []

    explicit = os.environ.get("DSH_HOST_MODULES", "").strip()
    if explicit:
        found.append(Path(explicit).expanduser())

    found += [Path(p) for p in sorted(glob.glob(
        str(Path.home() / ".workbuddy/binaries/dsh-host/*/node_modules")
    ), reverse=True)]

    try:
        global_root = subprocess.check_output(
            ["npm", "root", "-g"], text=True, timeout=20
        ).strip()
        found.append(Path(global_root))
    except Exception:
        pass

    found += [Path(p) for p in sorted(glob.glob(
        str(Path.home() / ".npm/_npx/*/node_modules")
    ), reverse=True)]
    return found


def resolve_host(explicit: str) -> Path:
    roots: list[Path] = []
    if explicit:
        roots.append(Path(explicit).expanduser())
    roots += candidates()

    seen: set[Path] = set()
    for root in roots:
        root = root.resolve()
        if root in seen:
            continue
        seen.add(root)
        scope = root / SCOPE if root.name != SCOPE else root
        dsh_pkg = scope / "dsh" / "package.json"
        if dsh_pkg.is_file():
            version = json.loads(dsh_pkg.read_text(encoding="utf-8")).get("version", "?")
            return scope
    print(json.dumps({
        "error": "DshHostNotFound",
        "detail": "未找到带 @deepseek-ai/dsh 的宿主 node_modules，请用 --host 指定。",
        "checked": [str(p) for p in seen],
    }, ensure_ascii=False, indent=2))
    sys.exit(1)


def main() -> None:
    ap = argparse.ArgumentParser(description="链接 dsh 宿主依赖")
    ap.add_argument("--host", default="", help="宿主 node_modules 或 @deepseek-ai 目录")
    args = ap.parse_args()

    host = resolve_host(args.host)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    if TARGET.is_symlink():
        TARGET.unlink()
    elif TARGET.exists():
        shutil.rmtree(TARGET)
    TARGET.symlink_to(host, target_is_directory=True)

    count = len([p for p in host.iterdir() if p.is_dir()])
    print(json.dumps({
        "action": "linked",
        "target": str(TARGET),
        "host": str(host),
        "packages": count,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
