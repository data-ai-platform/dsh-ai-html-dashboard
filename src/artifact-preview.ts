import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { makeDomeryApi } from './api.ts';
import type { DomeryConfig } from './config.ts';
import {
  basenameOfPath,
  normalizeWorkspaceFiles,
  type DomeryArtifactType,
  type DomeryWorkspaceFile,
} from './fragment.ts';

/** 生成类产物预览：HTML 直接转发页面，PPT 用 Host 的 officeKit 渲染成图片。 */
export interface OfficeKitLike {
  renderImages(request: {
    extension: 'pptx' | 'ppt';
    source: {
      key: string;
      version: string;
      bytes?: number;
      read(signal: AbortSignal, maxBytes: number): Promise<{ bytes: Uint8Array; version: string }>;
    };
    pages?: readonly number[];
    dpi?: number;
    maxImages: number;
    maxPixels: number;
    maxDimension: number;
    maxBytes: number;
  }, signal?: AbortSignal): Promise<{
    images: readonly { png: Uint8Array; width: number; height: number; page?: number }[];
    pageCount: number;
    dpi: number;
    renderer?: string;
  }>;
}

const PREVIEW_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_ARTIFACT_BYTES = 40 * 1024 * 1024;
/** Host officeKit 的 maxPixels 上限是 16,777,216；超了会直接报错。 */
const OFFICE_KIT_MAX_PIXELS = 16_777_216;
const OFFICE_KIT_MAX_DIMENSION = 2048;
/** 依次尝试：先高清少页，再降 DPI 多页；都放不下时提示去数据平台查看。 */
const SLIDE_ATTEMPTS = [
  { dpi: 96, maxImages: 16 },
  { dpi: 72, maxImages: 24 },
  { dpi: 56, maxImages: 40 },
] as const;

type Cached<T> = { expires: number; value: T };
const htmlCache = new Map<string, Cached<string>>();
const slideCache = new Map<string, Cached<string[]>>();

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

function expandHome(path: string): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return resolve(path);
}

async function readToken(config: DomeryConfig): Promise<string> {
  try {
    return (await readFile(expandHome(config.tokenFile), 'utf8')).trim();
  } catch {
    return '';
  }
}

function isArtifactType(value: unknown): value is DomeryArtifactType {
  return value === 'ppt' || value === 'html' || value === 'illustration';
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

async function loadArtifactBytes(
  config: DomeryConfig,
  conversationId: string,
  fileName: string,
  signal: AbortSignal,
): Promise<{ file: DomeryWorkspaceFile; bytes: Uint8Array; version: string }> {
  const token = await readToken(config);
  if (!token) throw new Error('还没有登录，请先登录后重试。');
  const api = makeDomeryApi({
    apiUrl: config.apiUrl,
    fileUploadUrl: config.fileUploadUrl,
    token,
    timeoutMs: config.requestTimeoutMs,
    fileUploadTimeoutMs: config.fileUploadTimeoutMs,
  }, fetch, signal);
  const listed = await api.workspaceFiles(conversationId);
  const files = normalizeWorkspaceFiles(listed);
  const file = pickFile(files, fileName);
  if (!file) throw new Error(`会话里没有找到产物「${fileName}」。`);
  if (!file.fileUrl) throw new Error(`产物「${fileName}」没有可用的预览链接。`);
  const response = await fetch(file.fileUrl, { signal });
  if (!response.ok) throw new Error(`读取产物失败：HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_ARTIFACT_BYTES) throw new Error('产物过大，请在数据平台中查看。');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error('产物内容为空。');
  if (bytes.byteLength > MAX_ARTIFACT_BYTES) throw new Error('产物过大，请在数据平台中查看。');
  return { file, bytes, version: file.fileUrl };
}

function dataUrl(png: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
}

/** 生成 PPT 每页的 PNG data URL；Host 没有 officeKit 时返回 undefined。 */
async function renderSlides(
  config: DomeryConfig,
  getOfficeKit: () => OfficeKitLike | undefined,
  conversationId: string,
  fileName: string,
  signal: AbortSignal,
): Promise<{ slides: string[]; pageCount: number } | 'unavailable'> {
  const officeKit = getOfficeKit();
  if (!officeKit) return 'unavailable';
  const { bytes, version } = await loadArtifactBytes(config, conversationId, fileName, signal);
  const extension = fileName.toLowerCase().endsWith('.ppt') ? 'ppt' : 'pptx';
  let lastError: unknown;
  for (const attempt of SLIDE_ATTEMPTS) {
    try {
      const result = await officeKit.renderImages({
        extension,
        source: {
          key: `${conversationId}:${fileName}`,
          version,
          bytes: bytes.byteLength,
          read: async () => ({ bytes, version }),
        },
        dpi: attempt.dpi,
        maxImages: attempt.maxImages,
        maxPixels: OFFICE_KIT_MAX_PIXELS,
        maxDimension: OFFICE_KIT_MAX_DIMENSION,
        maxBytes: 6 * 1024 * 1024,
      }, signal);
      return {
        slides: result.images.map((image) => dataUrl(image.png)),
        pageCount: result.pageCount,
      };
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      // 只对「太大」类错误降级重试，其他错误直接抛出。
      if (!/too-large|too large|maxPixels|maxImages|exceed/i.test(message)) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * POST /api/ai-html-dashboard/artifact/preview
 * 返回 { mode: 'html' } 或 { mode: 'slides', slides, pageCount }；
 * HTML 由 GET /api/ai-html-dashboard/artifact/html 提供，避免把产物链接暴露给浏览器。
 */
export async function handleDomeryArtifactPreviewApi(
  config: DomeryConfig,
  getOfficeKit: () => OfficeKitLike | undefined,
  request: Request,
): Promise<Response> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return jsonResponse(415, { error: 'invalid_request', message: '请通过 DSH 产物卡片打开预览。' });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }
  const record = body !== null && typeof body === 'object' ? body as Record<string, unknown> : {};
  const conversationId = typeof record.conversationId === 'string' ? record.conversationId.trim() : '';
  const fileName = typeof record.fileName === 'string' ? record.fileName.trim() : '';
  const artifactType = record.artifactType;
  if (!conversationId || !fileName || !isArtifactType(artifactType)) {
    return jsonResponse(400, { error: 'invalid_request', message: '缺少产物会话、文件名或类型。' });
  }
  try {
    if (artifactType === 'html' || artifactType === 'illustration') {
      return jsonResponse(200, { mode: 'html' });
    }
    const key = `${conversationId}:${fileName}`;
    const cached = cacheGet(slideCache, key);
    if (cached) return jsonResponse(200, { mode: 'slides', slides: cached, pageCount: cached.length, cached: true });
    const rendered = await renderSlides(config, getOfficeKit, conversationId, fileName, request.signal);
    if (rendered === 'unavailable') {
      return jsonResponse(200, { mode: 'unavailable' });
    }
    cacheSet(slideCache, key, rendered.slides);
    return jsonResponse(200, {
      mode: 'slides',
      slides: rendered.slides,
      pageCount: rendered.pageCount,
    });
  } catch (error) {
    return jsonResponse(502, {
      error: 'preview_failed',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/** GET /api/ai-html-dashboard/artifact/html：返回产物 HTML 原文，供同源 iframe 加载。 */
export async function handleDomeryArtifactHtml(
  config: DomeryConfig,
  request: Request,
): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const conversationId = (query.get('conversationId') ?? '').trim();
  const fileName = (query.get('fileName') ?? '').trim();
  if (!conversationId || !fileName) {
    return jsonResponse(400, { error: 'invalid_request', message: '缺少产物会话或文件名。' });
  }
  try {
    const key = `${conversationId}:${fileName}`;
    const cached = cacheGet(htmlCache, key);
    const html = cached ?? (await (async () => {
      const { bytes } = await loadArtifactBytes(config, conversationId, fileName, request.signal);
      const text = new TextDecoder('utf-8').decode(bytes);
      cacheSet(htmlCache, key, text);
      return text;
    })());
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
    return new Response(error instanceof Error ? error.message : String(error), {
      status: 502,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}
