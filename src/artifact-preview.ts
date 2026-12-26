import { DomeryApiError, makeDomeryApi } from './api.ts';
import type { DomeryConfig } from './config.ts';
import { TokenMissingError, withTokenFallback } from './token-store.ts';
import {
  basenameOfPath,
  normalizeWorkspaceFiles,
  type DomeryWorkspaceFile,
} from './fragment.ts';

/** 只预览 HTML 产物：从数据平台取回 HTML 原文，由同源 iframe 加载。 */
const PREVIEW_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_ARTIFACT_BYTES = 40 * 1024 * 1024;

type Cached<T> = { expires: number; value: T };
const htmlCache = new Map<string, Cached<string>>();

function cacheGet<T>(cache: Map<string, Cached<T>>, key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expires <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function cacheSet<T>(cache: Map<string, Cached<T>>, key: string, value: T): void {
  if (cache.size > 32) cache.clear();
  cache.set(key, { expires: Date.now() + PREVIEW_CACHE_TTL_MS, value });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function isHtmlFileName(name: string): boolean {
  const base = basenameOfPath(name).toLowerCase();
  return base.endsWith('.html') || base.endsWith('.htm');
}

function pickFile(
  files: DomeryWorkspaceFile[],
  fileName: string,
): DomeryWorkspaceFile | undefined {
  const wanted = fileName.trim();
  const byName = files.find((file) => file.name === wanted || basenameOfPath(file.path) === wanted);
  if (byName) return byName;
  const lowered = wanted.toLowerCase();
  return files.find((file) => (file.name || file.path).toLowerCase() === lowered);
}

async function loadHtmlBytes(
  config: DomeryConfig,
  conversationId: string,
  fileName: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  // 主 token 失效时，尝试同账号其他 DSH 插件保存的同平台 token 并回写主 token。
  const listed = await withTokenFallback(config, (token) => makeDomeryApi({
    apiUrl: config.apiUrl,
    token,
    timeoutMs: config.requestTimeoutMs,
  }, fetch, signal).workspaceFiles(conversationId));
  const files = normalizeWorkspaceFiles(listed);
  const file = pickFile(files, fileName);
  if (!file) throw new Error(`会话里没有找到 HTML 产物「${fileName}」。`);
  if (!isHtmlFileName(file.name) && !isHtmlFileName(file.path)) {
    throw new Error(`「${fileName}」不是 HTML 产物，无法预览。`);
  }
  if (!file.fileUrl) throw new Error(`产物「${fileName}」没有可用的预览链接。`);
  const response = await fetch(file.fileUrl, { signal });
  if (!response.ok) throw new Error(`读取产物失败：HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_ARTIFACT_BYTES) throw new Error('产物过大，请在数据平台中查看。');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error('产物内容为空。');
  if (bytes.byteLength > MAX_ARTIFACT_BYTES) throw new Error('产物过大，请在数据平台中查看。');
  return bytes;
}

/** GET /api/ai-html-dashboard/artifact/html：返回 HTML 产物原文，供同源 iframe 加载。 */
export async function handleDomeryArtifactHtml(
  config: DomeryConfig,
  request: Request,
): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const conversationId = (query.get('conversationId') ?? '').trim();
  const fileName = (query.get('fileName') ?? '').trim();
  const probe = query.get('probe') === '1';
  if (!conversationId || !fileName) {
    return jsonResponse(400, { error: 'invalid_request', message: '缺少产物会话或文件名。' });
  }
  if (!isHtmlFileName(fileName)) {
    return jsonResponse(400, { error: 'invalid_request', message: '只能预览 HTML 产物。' });
  }
  try {
    const key = `${conversationId}:${fileName}`;
    const cached = cacheGet(htmlCache, key);
    const html = cached ?? (await (async () => {
      const bytes = await loadHtmlBytes(config, conversationId, fileName, request.signal);
      const text = new TextDecoder('utf-8').decode(bytes);
      cacheSet(htmlCache, key, text);
      return text;
    })());
    // 前端先用 probe 确认登录与产物可用，再由同源 iframe 加载；iframe 命中上面的缓存。
    if (probe) return jsonResponse(200, { ok: true });
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'private, max-age=300',
        // 产物页面由数据平台生成，允许其内联脚本与外部 CDN 资源在预览 iframe 内运行。
        'content-security-policy': "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
      },
    });
  } catch (error) {
    if (error instanceof TokenMissingError || (error instanceof DomeryApiError && error.kind === 'auth')) {
      // 浏览器侧据此展示“重新登录”而不是把平台错误文案直接塞进 iframe。
      return jsonResponse(401, {
        error: error instanceof TokenMissingError ? 'auth_required' : 'auth_expired',
        message: '数据平台登录已失效，请重新登录后重试。',
      });
    }
    return new Response(error instanceof Error ? error.message : String(error), {
      status: 502,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}
