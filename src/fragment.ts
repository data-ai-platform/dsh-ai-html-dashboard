/// <reference types="node" />

/**
 * 数据平台插件的共享契约层：Node 端、浏览器端、测试三方共用的纯函数。
 * 本插件只负责把数据报告结论生成 HTML。
 * 这里不 import 任何 Node 内置模块，保证浏览器沙箱可直接打包。
 */

/**
 * 环境域名：默认生产域名 https://domery.ai，构建时可通过 DOMERY_BASE_URL 注入（tsdown define）。
 */
export const DOMERY_BASE_URL = (process.env.DOMERY_BASE_URL || 'https://domery.ai')
  .replace(/\/+$/, '');
export const TOKEN_PAGE_URL = `${DOMERY_BASE_URL}/skills-token`;
export const PLATFORM_URL_PREFIX = `${DOMERY_BASE_URL}/ai-chat?conversation=`;

export type DomeryWorkspaceFile = {
  path: string;
  name: string;
  fileUrl: string;
};
/** 本插件只生成 HTML 产物。 */
export type DomeryArtifactType = 'html';
export type DomeryOAuthStatus = 'pending' | 'authorized' | 'failed' | 'expired' | 'none';

export type DomeryMeta =
  | { kind: 'domery-token'; tokenFile: string; hasToken: boolean }
  | {
      kind: 'domery-oauth';
      status: DomeryOAuthStatus;
      authorizeUrl: string;
      message: string;
      detail: string;
      /** 产出这条 meta 的插件 id；用于多插件共存时只展示自己插件产生的卡片。 */
      source?: string;
    }
  | {
      kind: 'domery-artifact-request';
      artifactType: DomeryArtifactType;
      conversationId: string;
      messageId: string;
      platformUrl: string;
      followup: boolean;
    }
  | {
      kind: 'domery-artifact';
      artifactType: DomeryArtifactType;
      fileName: string;
      sourcePath: string;
      conversationId: string;
      platformUrl: string;
      message: string;
      source?: string;
    }
  | {
      kind: 'domery-poll';
      conversationId: string;
      platformUrl: string;
      status: 'complete' | 'pending' | 'timeout' | 'error';
      content: string;
      attempts: number;
      waitedMs: number;
      message: string;
    }
  | {
      kind: 'domery-error';
      tool: string;
      message: string;
      errorKind: ApiErrorKind;
      tokenPageUrl: string;
    };

export type ApiErrorKind = 'auth' | 'auth-service' | 'business' | 'network' | 'ssl' | 'timeout';

const AUTH_KEYWORDS = [
  'unauthorized', 'unauthenticated', 'forbidden', 'token', 'expired',
  'access_token', '未授权', '未登录', '鉴权', '登录已过期', '无权限', '权限不足',
];
const AUTH_SERVICE_DOWN_KEYWORDS = [
  '鉴权服务', '鉴权不可用', 'auth service', 'auth_service',
  '暂时不可用', '服务不可用', 'unavailable', 'try again later',
];
const SSL_KEYWORDS = [
  'ssl', 'certificate', 'cert_', 'tls', 'self signed', 'self-signed',
  'unable to get local issuer', '证书', 'ssl_verify',
];

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function firstString(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = asString(obj[key]);
    if (value) return value;
  }
  return '';
}

function firstArray(obj: Record<string, unknown>, keys: readonly string[]): unknown[] {
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

export function normalizeWorkspaceFiles(raw: unknown): DomeryWorkspaceFile[] {
  const root = asRecord(raw);
  const data = root.data ?? root;
  const files: DomeryWorkspaceFile[] = [];
  const walk = (entries: unknown[], prefix: string): void => {
    for (const entry of entries) {
      const node = asRecord(entry);
      const name = firstString(node, ['name', 'fileName', 'filename', 'title']);
      const children = firstArray(node, ['children', 'files', 'nodes', 'items']);
      const type = asString(node.type).toLowerCase();
      const path = prefix && name ? `${prefix}/${name}` : name;
      const isFolder = type === 'folder' || type === 'directory' || (children.length > 0 && type !== 'file');
      if (isFolder) {
        walk(children, path);
        continue;
      }
      const fileUrl = firstString(node, ['fileUrl', 'file_url', 'url', 'downloadUrl', 'download_url']);
      if (name || fileUrl) {
        files.push({ path: path || name, name: name || '未命名文件', fileUrl });
      }
    }
  };
  if (Array.isArray(data)) walk(data, '');
  else walk(firstArray(asRecord(data), ['files', 'tree', 'children', 'list']), '');
  return files;
}

export function conversationIdFrom(result: unknown): string {
  const root = asRecord(result);
  const data = asRecord(root.data ?? root);
  const conversation = asRecord(data.conversation ?? root.conversation);
  return firstString(root, ['conversation_id', 'conversationId', 'id'])
    || firstString(data, ['conversation_id', 'conversationId', 'id', 'conversation_uuid'])
    || firstString(conversation, ['conversation_id', 'conversationId', 'id']);
}

export function messageIdFrom(result: unknown): string {
  const root = asRecord(result);
  const data = asRecord(root.data ?? root);
  return firstString(root, ['message_id', 'messageId'])
    || firstString(data, ['message_id', 'messageId']);
}

function messageTypeOf(root: Record<string, unknown>): string {
  return asString(root.message_type ?? root.messageType ?? root.role).toLowerCase();
}

function messageIdOf(root: Record<string, unknown>): string {
  return firstString(root, ['message_id', 'messageId', 'id']);
}

/** 只把 system/assistant 消息当作回答；优先等待最后一条用户消息之后的那条回答。 */
export function lastCompletedMessage(
  result: unknown,
  expectedMessageId?: string,
): { content: string; messageId: string } | undefined {
  const data = asRecord(asRecord(result).data);
  const messages = asArray(data.messages ?? asRecord(result).data).map(asRecord);
  const completed = (message: Record<string, unknown>) => {
    if (asString(message.status) !== '0' && message.status !== 0) return undefined;
    return {
      content: firstString(message, ['content', 'text', 'answer', 'summary']),
      messageId: messageIdOf(message),
    };
  };

  if (expectedMessageId) {
    const target = messages.find((message) => messageIdOf(message) === expectedMessageId);
    return target ? completed(target) : undefined;
  }

  const typed = messages.some((message) => messageTypeOf(message) !== '');
  if (!typed) {
    const last = messages.at(-1);
    return last ? completed(last) : undefined;
  }

  let lastUser = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messageTypeOf(messages[index]) === 'user') {
      lastUser = index;
      break;
    }
  }
  let targetIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const type = messageTypeOf(messages[index]);
    if (type !== 'system' && type !== 'assistant') continue;
    if (lastUser >= 0 && index < lastUser) break;
    targetIndex = index;
    break;
  }
  if (targetIndex < 0) {
    if (lastUser >= 0) return undefined;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const type = messageTypeOf(messages[index]);
      if (type === 'system' || type === 'assistant') {
        targetIndex = index;
        break;
      }
    }
  }
  return targetIndex < 0 ? undefined : completed(messages[targetIndex]);
}

export function basenameOfPath(path: string): string {
  const cleaned = path.trim().replace(/[?#].*$/u, '');
  const segments = cleaned.split(/[\\/]/u);
  return segments[segments.length - 1] ?? '';
}

const HTML_EXTENSIONS = ['.html', '.htm'];

function artifactExtensionOf(name: string): string {
  const base = basenameOfPath(name).toLowerCase();
  const index = base.lastIndexOf('.');
  return index < 0 ? '' : base.slice(index);
}

function fileHasHtmlExtension(file: DomeryWorkspaceFile): boolean {
  return [file.name, file.path].some((name) => {
    const extension = artifactExtensionOf(name);
    return extension !== '' && HTML_EXTENSIONS.includes(extension);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 在会话产物里找 HTML：优先选文件名出现在结论里的那个，
 * 多个候选时取结论里最后出现的文件；只有一个候选时直接使用。
 */
export function selectArtifactFile(
  files: DomeryWorkspaceFile[],
  conclusion: string,
): { file: DomeryWorkspaceFile; matchedInConclusion: boolean } | undefined {
  const haystack = conclusion.toLowerCase();
  const candidates = files.filter(fileHasHtmlExtension);
  if (candidates.length === 0) return undefined;

  const namedCandidates = candidates.flatMap((file, index) => {
    const names = new Set(
      [file.name, basenameOfPath(file.path)]
        .filter((name) => name !== '')
        .map((name) => name.toLowerCase()),
    );
    return [...names].map((name) => ({ name, file, index }));
  });
  if (namedCandidates.length > 0) {
    // 长文件名优先匹配，避免 `report.html` 命中 `illustrated_report.html` 的子串。
    namedCandidates.sort((a, b) => b.name.length - a.name.length || a.index - b.index);
    const uniqueNames = [...new Map(namedCandidates.map((entry) => [entry.name, entry])).values()];
    const pattern = uniqueNames.map((entry) => escapeRegExp(entry.name)).join('|');
    const regex = new RegExp(pattern, 'g');
    let match: RegExpExecArray | null;
    let found: { file: DomeryWorkspaceFile; index: number; foundAt: number } | undefined;
    while ((match = regex.exec(haystack)) !== null) {
      const entry = uniqueNames.find((candidate) => candidate.name === match?.[0]);
      if (entry && (!found || match.index >= found.foundAt)) {
        found = { file: entry.file, index: entry.index, foundAt: match.index };
      }
    }
    if (found) return { file: found.file, matchedInConclusion: true };
  }
  if (candidates.length === 1) {
    return { file: candidates[0], matchedInConclusion: false };
  }
  return undefined;
}

export function classifyMessage(message: string): ApiErrorKind {
  const lower = message.toLowerCase();
  if (AUTH_SERVICE_DOWN_KEYWORDS.some((k) => lower.includes(k))) return 'auth-service';
  if (AUTH_KEYWORDS.some((k) => lower.includes(k))) return 'auth';
  return 'business';
}

export function sslFromReason(reason: string): boolean {
  const lower = reason.toLowerCase();
  return SSL_KEYWORDS.some((k) => lower.includes(k));
}

export function platformUrl(prefix: string, conversationId: string): string {
  return conversationId ? `${prefix}${encodeURIComponent(conversationId)}` : prefix;
}

function isHtmlArtifactType(value: unknown): value is DomeryArtifactType {
  return value === 'html';
}

export function domeryMetaFrom(meta: unknown): DomeryMeta | undefined {
  const root = asRecord(meta);
  const kind = asString(root.kind);
  if (kind === 'domery-token') {
    return {
      kind,
      tokenFile: asString(root.tokenFile),
      hasToken: root.hasToken === true,
    };
  }
  if (kind === 'domery-oauth') {
    return {
      kind,
      status: (['pending', 'authorized', 'failed', 'expired', 'none'] as const).includes(root.status as never)
        ? root.status as DomeryOAuthStatus
        : 'none',
      authorizeUrl: asString(root.authorizeUrl),
      message: asString(root.message),
      detail: asString(root.detail),
      source: asString(root.source),
    };
  }
  if (kind === 'domery-artifact-request') {
    if (!isHtmlArtifactType(root.artifactType)) return undefined;
    return {
      kind,
      artifactType: 'html',
      conversationId: asString(root.conversationId),
      messageId: asString(root.messageId),
      platformUrl: asString(root.platformUrl),
      followup: root.followup === true,
    };
  }
  if (kind === 'domery-artifact') {
    if (!isHtmlArtifactType(root.artifactType)) return undefined;
    return {
      kind,
      artifactType: 'html',
      fileName: asString(root.fileName),
      sourcePath: asString(root.sourcePath),
      conversationId: asString(root.conversationId),
      platformUrl: asString(root.platformUrl),
      message: asString(root.message),
      source: asString(root.source),
    };
  }
  if (kind === 'domery-poll') {
    return {
      kind,
      conversationId: asString(root.conversationId),
      platformUrl: asString(root.platformUrl),
      status: (['complete', 'pending', 'timeout', 'error'] as const).includes(root.status as never)
        ? root.status as 'complete' | 'pending' | 'timeout' | 'error'
        : 'error',
      content: asString(root.content),
      attempts: typeof root.attempts === 'number' ? root.attempts : 0,
      waitedMs: typeof root.waitedMs === 'number' ? root.waitedMs : 0,
      message: asString(root.message),
    };
  }
  if (kind === 'domery-error') {
    return {
      kind,
      tool: asString(root.tool),
      message: asString(root.message),
      errorKind: asString(root.errorKind) as ApiErrorKind,
      tokenPageUrl: asString(root.tokenPageUrl),
    };
  }
  return undefined;
}
