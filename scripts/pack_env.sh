#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

env_name="${1:-test}"
case "$env_name" in
  test)
    base_url="https://testdomery.woa.com"
    version_suffix="-test.1"
    ;;
  prod)
    base_url="https://domery.ai"
    version_suffix=""
    ;;
  *)
    echo "用法: $0 [test|prod]" >&2
    exit 1
    ;;
esac

root="$PWD"
base_url="${base_url%/}"
echo "打包环境：${env_name}（${base_url}）" >&2

# 域名通过 tsdown define 在构建期注入，产物内不保留其他环境的默认 URL。
DOMERY_BASE_URL="$base_url" bash scripts/build.sh

mkdir -p "$root/dist"
stage="$(mktemp -d "${TMPDIR:-/tmp}/ai-html-dashboard-pack.XXXXXX")"
cleanup() {
  rm -rf "$stage"
}
trap cleanup EXIT

cp -R lib package.json README.md cordis.patch.yml "$stage"/
for dir in locale docs; do
  if [ -d "$dir" ]; then
    cp -R "$dir" "$stage"/
  fi
done
python3 - "$stage/package.json" "$version_suffix" <<'PY'
import json
import sys
from pathlib import Path

manifest = Path(sys.argv[1])
suffix = sys.argv[2]
data = json.loads(manifest.read_text(encoding="utf-8"))
data["version"] = f'{data["version"]}{suffix}'
manifest.write_text(f'{json.dumps(data, ensure_ascii=False, indent=2)}\n', encoding="utf-8")
PY

(
  cd "$stage"
  npm_config_cache="$stage/.npm-cache" npm pack --pack-destination "$root/dist" --silent
)

# 测试包打包后恢复工作区的生产构建，避免误装/误测时使用测试域名。
if [[ "$env_name" == "test" ]]; then
  DOMERY_BASE_URL="https://domery.ai" bash scripts/build.sh >/dev/null
fi
