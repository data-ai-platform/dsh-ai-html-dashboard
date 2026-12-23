#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" -lt 22 ]; then
  echo "dsh 插件需要 Node 22+，当前 $(node -v)" >&2
  exit 1
fi

# npm install 会清理宿主依赖链接，先撤掉上一次构建的符号链接。
if [ -L node_modules/@deepseek-ai ]; then
  rm node_modules/@deepseek-ai
fi
rm -f node_modules/.bin/dsh

npm install --legacy-peer-deps --no-audit --no-fund

if [ -n "${DSH_HOST_MODULES:-}" ]; then
  python3 scripts/link_deps.py --host "$DSH_HOST_MODULES"
else
  python3 scripts/link_deps.py
fi

# DSH Desktop: 宿主包在 app.asar 里，link_deps.py 看不到；用运行中的 Electron 可执行文件
# 抽出插件运行时需要的那几个 @deepseek-ai/* 包再链上，避免 ERR_MODULE_NOT_FOUND。
desktop_app="/Applications/DeepSeek Harness.app"
dsh_host="${DSH_NODE_EXECUTABLE:-$desktop_app/Contents/MacOS/DeepSeek Harness}"
if [ -x "$dsh_host" ] && [ -f "$desktop_app/Contents/Resources/app.asar" ]; then
  ELECTRON_RUN_AS_NODE=1 "$dsh_host" scripts/extract_desktop_host.cjs
  rm -f node_modules/@deepseek-ai
  ln -s "$PWD/.host-deps/node_modules/@deepseek-ai" node_modules/@deepseek-ai
fi

rm -rf lib
mkdir -p lib
npx tsdown
python3 scripts/check_client.py
