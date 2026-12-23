/**
 * 从正在运行的 DSH Desktop (app.asar) 里抽出插件运行时需要的 @deepseek-ai/* 宿主包，
 * 供 npm 目录安装（link）时解析 import 用。
 *
 * 用法：
 *   ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" scripts/extract_desktop_host.cjs
 *   rm -f node_modules/@deepseek-ai
 *   ln -s "$PWD/.host-deps/node_modules/@deepseek-ai" node_modules/@deepseek-ai
 *
 * 什么时候要重跑：npm install 会清掉 node_modules 里的软链，之后重新执行上面的命令即可。
 */
const fs = require('node:fs');
const path = require('node:path');

const hostRoot = path.dirname(path.dirname(process.env.DSH_INSTALL_DIR)); // .../dsh/node_modules
const outRoot = path.join(process.cwd(), '.host-deps', 'node_modules');
const seen = new Set();
const queue = ['@deepseek-ai/schemastery', '@deepseek-ai/dsh-skill', '@deepseek-ai/dsh-tools'];
const IMPORT_RE = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;
const dirs = [];

function pkgDir(name) { return path.join(hostRoot, ...name.split('/')); }
function exists(p) { try { return fs.existsSync(p); } catch { return false; } }

while (queue.length) {
  const name = queue.shift();
  if (seen.has(name)) continue;
  const dir = pkgDir(name);
  if (!exists(path.join(dir, 'package.json'))) { console.log('missing in host:', name); continue; }
  seen.add(name);
  dirs.push([name, dir]);
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') stack.push(p); continue; }
      if (!/\.(c|m)?js$/.test(e.name)) continue;
      let text; try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
      let m;
      IMPORT_RE.lastIndex = 0;
      while ((m = IMPORT_RE.exec(text))) {
        const spec = m[1];
        if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) continue;
        const parts = spec.split('/');
        const dep = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
        if (!seen.has(dep)) queue.push(dep);
      }
    }
  }
}

console.log('packages in closure:', dirs.length);
let bytes = 0;
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) { fs.writeFileSync(d, fs.readFileSync(s)); bytes += fs.statSync(d).size; }
  }
}
for (const [name, dir] of dirs) {
  const dest = path.join(outRoot, ...name.split('/'));
  copyDir(dir, dest);
  console.log('  copied', name);
}
console.log('total MB', (bytes / 1048576).toFixed(1), 'out', outRoot);
