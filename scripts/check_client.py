#!/usr/bin/env python3
"""构建产物自检：双端产物齐全、浏览器端单文件、ModuleLoader 包装、依赖白名单。"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "lib"
PLUGIN_ID = "dsh-ai-html-dashboard"

ALLOWED = (
    "react",
    "react/jsx-runtime",
)


def fail(message: str, **extra) -> None:
    print(json.dumps({"ok": False, "error": message, **extra}, ensure_ascii=False, indent=2))
    sys.exit(1)


def main() -> None:
    index_js = LIB / "index.js"
    client_js = LIB / "client.js"
    if not index_js.is_file():
        fail("missing lib/index.js")
    if not client_js.is_file():
        fail("missing lib/client.js")

    source = client_js.read_text(encoding="utf-8")
    if f'id: "{PLUGIN_ID}"' not in source and f"id: '{PLUGIN_ID}'" not in source:
        fail("client.js missing __ModuleLoader__ banner with plugin id")
    if "return module.exports; } });" not in source:
        fail("client.js missing __ModuleLoader__ footer")
    if "import(" in source:
        fail("client.js contains dynamic import()")
    if re.search(r"^\s*import\s", source, flags=re.M):
        fail("client.js contains ESM import statements")

    requires = set(re.findall(r'require\(["\']([^"\']+)["\']\)', source))
    illegal = sorted(m for m in requires if not (m.startswith("@deepseek-ai/") or m in ALLOWED))
    if illegal:
        fail("client.js requires non-platform modules", illegal=illegal)

    chunks = sorted(p.name for p in LIB.glob("client*.js"))
    if chunks != ["client.js"]:
        fail("client bundle must be a single file", chunks=chunks)

    print(json.dumps({
        "ok": True,
        "index_bytes": index_js.stat().st_size,
        "client_bytes": client_js.stat().st_size,
        "requires": sorted(requires),
        "chunks": chunks,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
