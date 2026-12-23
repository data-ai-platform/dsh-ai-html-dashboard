/// <reference types="node" />

/**
 * 数据平台插件的共享契约层：Node 端、浏览器端、测试三方共用的纯函数。
 * 这里不 import 任何 Node 内置模块，保证浏览器沙箱可直接打包。
 */

/**
 * 环境域名：默认生产域名 https://domery.ai，构建时可通过 DOMERY_BASE_URL 注入（tsdown define）。
 */
export const DOMERY_BASE_URL = (process.env.DOMERY_BASE_URL || 'https://domery.ai')
  .replace(/\/+$/, '');
export const TOKEN_PAGE_URL = `${DOMERY_BASE_URL}/skills-token`;
export const KNOWLEDGE_PAGE_URL = `${DOMERY_BASE_URL}/knowledge`;
export const PLATFORM_URL_PREFIX = `${DOMERY_BASE_URL}/ai-chat?conversation=`;

export type DomeryItem = { id: string; name: string };
export type DomeryRepoGroup = 'user' | 'shared' | 'market';
export type DomeryRepo = {
  id: string;
  name: string;
  description: string;
  group: DomeryRepoGroup;
  items: DomeryItem[];
};
export type DomeryWorkspaceFile = {
  path: string;
  name: string;
  fileUrl: string;
};
export type DomeryArtifactType = 'ppt' | 'html' | 'illustration';
export type DomeryDatasourceSuccess = {
  tableId: string;
  itemId: string;
};
export type DomeryDatasourceFailure = {
  tableId: string;
  errorMsg: string;
};
export type DomeryUploadedFile = {
  itemId: string;
  repoId: string;
  name: string;
  description: string;
  sourceType: string;
  sourceUrl: string;
};
export type DomeryOAuthStatus = 'pending' | 'authorized' | 'failed' | 'expired' | 'none';

export const GROUP_LABEL: Record<DomeryRepoGroup, string> = {
  user: '自有',
  shared: '共享',
  market: '广场',
};

export type DomeryMeta =
  | { kind: 'domery-token'; tokenFile: string; hasToken: boolean }
  | {
      kind: 'domery-oauth';
      status: DomeryOAuthStatus;
      authorizeUrl: string;
      message: string;
      detail: string;
    }
  | {
      kind: 'domery-repos';
      repos: DomeryRepo[];
      total: number;
      userCount: number;
      sharedCount: number;
      marketCount: number;
      truncated: boolean;
      keyword: string;
    }
  | {
      kind: 'domery-ask';
      question: string;
      conversationId: string;
      messageId: string;
      platformUrl: string;
      repoIds: string[];
      itemIds: string[];
      followup: boolean;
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
    }
  | {
      kind: 'domery-files';
      conversationId: string;
      platformUrl: string;
      files: DomeryWorkspaceFile[];
      total: number;
      truncated: boolean;
    }
  | {
      kind: 'domery-upload';
      fileName: string;
      itemId: string;
      repoId: string;
      name: string;
      description: string;
      sourceType: string;
      sourceUrl: string;
      targetRepoSpecified: boolean;
    }
  | {
      kind: 'domery-datasource';
      repoId: string;
      successList: DomeryDatasourceSuccess[];
      failList: DomeryDatasourceFailure[];
      successCount: number;
      failCount: number;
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

export function normalizeItems(raw: unknown): DomeryItem[] {
  return asArray(raw).map((entry) => {
    const item = asRecord(entry);
    return {
      id: firstString(item, ['item_id', 'itemId', 'knowledge_id', 'id', 'uuid', 'value']),
      name: firstString(item, ['item_name', 'name', 'title', 'label', 'knowledge_name']) || '未命名知识项',
    };
  }).filter((item) => item.id !== '');
}

function repoFrom(entry: unknown, group: DomeryRepoGroup): DomeryRepo | undefined {
  const repo = asRecord(entry);
  const id = firstString(repo, ['repo_id', 'repoId', 'id', 'uuid', 'value']);
  if (!id) return undefined;
  return {
    id,
    name: firstString(repo, ['repo_name', 'name', 'title', 'label']) || '未命名知识库',
    description: firstString(repo, ['description', 'desc', 'repo_desc', 'remark']),
    group,
    items: normalizeItems(firstArray(repo, ['items', 'item_list', 'knowledge_list', 'knowledge', 'children'])),
  };
}

export function normalizeRepos(raw: unknown): DomeryRepo[] {
  const root = asRecord(raw);
  const data = asRecord(root.data ?? root);
  const groups: { group: DomeryRepoGroup; value: unknown }[] = [
    { group: 'user', value: data.user ?? data.own ?? data.self },
    { group: 'shared', value: data.shared ?? data.share },
    { group: 'market', value: data.market },
  ];
  const repos: DomeryRepo[] = [];
  for (const { group, value } of groups) {
    for (const entry of asArray(value)) {
      const repo = repoFrom(entry, group);
      if (repo) repos.push(repo);
    }
  }
  if (repos.length === 0 && Array.isArray(root.data)) {
    for (const entry of root.data as unknown[]) {
      const repo = repoFrom(entry, 'user');
      if (repo) repos.push(repo);
    }
  }
  return repos;
}

export function filterRepos(repos: DomeryRepo[], keyword: string): DomeryRepo[] {
  const needle = keyword.trim().toLowerCase();
  if (!needle) return repos;
  return repos.filter((repo) =>
    `${repo.name} ${repo.description} ${repo.id} ${repo.items.map((i) => `${i.name} ${i.id}`).join(' ')}`
      .toLowerCase().includes(needle),
  );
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

export function workspaceFilesDigest(
  files: DomeryWorkspaceFile[],
  total: number,
  conversationId: string,
  limit: number,
): string {
  if (total === 0) return `会话 ${conversationId} 没有产物文件。`;
  const lines = files.slice(0, limit)
    .map((file) => `- ${file.path}${file.fileUrl ? `：${file.fileUrl}` : '（无下载链接）'}`);
  const tail = files.length > limit
    ? `已列出前 ${limit} 个；更多文件请按需再次调用 workspace_files。`
    : '以上为全部文件。';
  return `会话 ${conversationId} 共有 ${total} 个产物文件：\n${lines.join('\n')}\n${tail}\n链接是预签名地址，默认 20 分钟内有效；使用前请重新调用 workspace_files 获取最新链接。`;
}

export function normalizeUploadedFile(raw: unknown): DomeryUploadedFile {
  const root = asRecord(raw);
  const data = asRecord(root.data ?? root);
  return {
    itemId: firstString(data, ['itemId', 'item_id', 'id']),
    repoId: firstString(data, ['repoId', 'repo_id']),
    name: firstString(data, ['name', 'itemName', 'title']),
    description: firstString(data, ['description', 'desc']),
    sourceType: firstString(data, ['sourceType', 'source_type']),
    sourceUrl: firstString(data, ['sourceUrl', 'source_url', 'url']),
  };
}

export function uploadDigest(meta: Extract<DomeryMeta, { kind: 'domery-upload' }>): string {
  const target = meta.targetRepoSpecified ? '指定知识库' : 'skills 容器库';
  const repo = meta.repoId ? `（repo_id=${meta.repoId}）` : '';
  const name = meta.name || meta.fileName;
  const item = meta.itemId ? `，知识项 item_id=${meta.itemId}` : '';
  const desc = meta.description ? `\n描述：${meta.description}` : '';
  return `已上传文件「${meta.fileName}」到${target}${repo}，知识项「${name}」${item}。${desc}`;
}

export function normalizeDatasourceRegister(raw: unknown): {
  successList: DomeryDatasourceSuccess[];
  failList: DomeryDatasourceFailure[];
  successCount: number;
  failCount: number;
} {
  const root = asRecord(raw);
  const data = asRecord(root.data ?? root);
  const successList = firstArray(data, ['success_list', 'successList']).map((entry) => {
    const item = asRecord(entry);
    return {
      tableId: firstString(item, ['tableId', 'table_id']),
      itemId: firstString(item, ['itemId', 'item_id']),
    };
  }).filter((item) => item.tableId !== '' || item.itemId !== '');
  const failList = firstArray(data, ['fail_list', 'failList']).map((entry) => {
    const item = asRecord(entry);
    return {
      tableId: firstString(item, ['tableId', 'table_id']),
      errorMsg: firstString(item, ['errorMsg', 'error_msg', 'message', 'error']),
    };
  }).filter((item) => item.tableId !== '' || item.errorMsg !== '');
  const successCount = typeof data.success_count === 'number'
    ? data.success_count
    : typeof data.successCount === 'number' ? data.successCount : successList.length;
  const failCount = typeof data.fail_count === 'number'
    ? data.fail_count
    : typeof data.failCount === 'number' ? data.failCount : failList.length;
  return { successList, failList, successCount, failCount };
}

export function datasourceRegisterDigest(
  repoId: string,
  successList: DomeryDatasourceSuccess[],
  failList: DomeryDatasourceFailure[],
  successCount: number,
  failCount: number,
): string {
  if (successCount === 0 && failCount === 0) {
    return `数据源注册请求已完成，但没有返回任何表的结果（repo_id=${repoId}）。请到知识库确认是否已引入。`;
  }
  const lines = [`数据源注册完成（repo_id=${repoId}）：成功 ${successCount} 张表，失败 ${failCount} 张表。`];
  if (successList.length > 0) {
    lines.push('成功：');
    for (const item of successList) {
      lines.push(`- ${item.tableId || '未知表'} → 知识项 ${item.itemId || '未知 item_id'}`);
    }
  }
  if (failList.length > 0) {
    lines.push('失败：');
    for (const item of failList) {
      lines.push(`- ${item.tableId || '未知表'}：${item.errorMsg || '未知错误'}`);
    }
  }
  if (failCount > 0) {
    lines.push('失败项请核对表名或连接信息；datasource_register 非幂等，不要直接重复提交。');
  }
  if (successList.length > 0) {
    lines.push('成功的 item_id 可传给 ask 精确检索单表。');
  }
  return lines.join('\n');
}

export function groupSummary(repos: DomeryRepo[]): string {
  return (['user', 'shared', 'market'] as const)
    .map((group) => ({ group, count: repos.filter((r) => r.group === group).length }))
    .filter(({ count }) => count > 0)
    .map(({ group, count }) => `${GROUP_LABEL[group]} ${count}`)
    .join(' / ');
}

export function repoDigest(repos: DomeryRepo[], total: number, keyword: string, limit: number): string {
  if (total === 0) {
    return `知识库列表为空。可打开 ${KNOWLEDGE_PAGE_URL} 创建知识库。`;
  }
  const lines = repos.slice(0, limit).map((repo) => {
    const items = repo.items.map((item) => `${item.id}:${item.name}`).join('、') || '无知识项';
    const desc = repo.description ? `（${repo.description}）` : '';
    return `[${repo.id}] ${repo.name}${desc} [${GROUP_LABEL[repo.group]}] | 知识项：${items}`;
  });
  const summary = groupSummary(repos);
  const counts = summary ? `（${summary}）` : '';
  const head = keyword
    ? `按关键词「${keyword}」命中 ${repos.length}/${total} 个知识库${counts}。`
    : `共 ${total} 个知识库${counts}。`;
  const tail = repos.length > limit
    ? `已列出前 ${limit} 个，继续用 keyword 缩小范围。`
    : '完整列表已渲染在卡片中。';
  return `${head}\n${lines.join('\n')}\n${tail}`;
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

const ARTIFACT_EXTENSIONS: Record<DomeryArtifactType, string[][]> = {
  ppt: [['.pptx', '.ppt']],
  html: [['.html', '.htm']],
  illustration: [['.html', '.htm'], ['.png', '.jpg', '.jpeg', '.webp', '.svg']],
};

function artifactExtensionOf(name: string): string {
  const base = basenameOfPath(name).toLowerCase();
  const index = base.lastIndexOf('.');
  return index < 0 ? '' : base.slice(index);
}

function fileHasArtifactExtension(file: DomeryWorkspaceFile, extensions: string[]): boolean {
  return [file.name, file.path].some((name) => {
    const extension = artifactExtensionOf(name);
    return extension !== '' && extensions.includes(extension);
  });
}

const VIEW_ONLY_ARTIFACT_EXTENSIONS = new Set(['.ppt', '.pptx', '.html', '.htm']);

/** 生成类视觉产物（PPT / HTML）不在插件里提供下载，统一引导到数据平台查看。 */
export function isViewOnlyArtifactName(name: string): boolean {
  return VIEW_ONLY_ARTIFACT_EXTENSIONS.has(artifactExtensionOf(name));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 在 workspace_files 结果里按产物类型找文件：优先选文件名出现在结论里的那个，
 * 多个候选时取结论里最后出现的文件；只有一个候选时直接使用。
 * 插画报告以 HTML 报告为主产物，只有没有 HTML 时才回退到图片。
 */
export function selectArtifactFile(
  files: DomeryWorkspaceFile[],
  conclusion: string,
  artifactType: DomeryArtifactType,
): { file: DomeryWorkspaceFile; matchedInConclusion: boolean } | undefined {
  const haystack = conclusion.toLowerCase();
  for (const extensions of ARTIFACT_EXTENSIONS[artifactType]) {
    const candidates = files.filter((file) => fileHasArtifactExtension(file, extensions));
    if (candidates.length === 0) continue;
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

function artifactTypeFrom(value: unknown): DomeryArtifactType | undefined {
  return value === 'ppt' || value === 'html' || value === 'illustration' ? value : undefined;
}

export function domeryMetaFrom(meta: unknown): DomeryMeta | undefined {
  const root = asRecord(meta);
  const rawKind = asString(root.kind);
  const legacyArtifact = rawKind === 'domery-ppt-request' || rawKind === 'domery-ppt';
  const kind = rawKind === 'domery-ppt-request'
    ? 'domery-artifact-request'
    : rawKind === 'domery-ppt'
      ? 'domery-artifact'
      : rawKind;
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
    };
  }
  if (kind === 'domery-repos') {
    return {
      kind,
      repos: normalizeReposFromMeta(root.repos),
      total: typeof root.total === 'number' ? root.total : 0,
      userCount: typeof root.userCount === 'number' ? root.userCount : 0,
      sharedCount: typeof root.sharedCount === 'number' ? root.sharedCount : 0,
      marketCount: typeof root.marketCount === 'number' ? root.marketCount : 0,
      truncated: root.truncated === true,
      keyword: asString(root.keyword),
    };
  }
  if (kind === 'domery-ask') {
    return {
      kind,
      question: asString(root.question),
      conversationId: asString(root.conversationId),
      messageId: asString(root.messageId),
      platformUrl: asString(root.platformUrl),
      repoIds: asArray(root.repoIds).map(asString).filter(Boolean),
      itemIds: asArray(root.itemIds).map(asString).filter(Boolean),
      followup: root.followup === true,
    };
  }
  if (kind === 'domery-artifact-request') {
    const artifactType = legacyArtifact ? 'ppt' : artifactTypeFrom(root.artifactType);
    if (!artifactType) return undefined;
    return {
      kind,
      artifactType,
      conversationId: asString(root.conversationId),
      messageId: asString(root.messageId),
      platformUrl: asString(root.platformUrl),
      followup: root.followup === true,
    };
  }
  if (kind === 'domery-artifact') {
    const artifactType = legacyArtifact ? 'ppt' : artifactTypeFrom(root.artifactType);
    if (!artifactType) return undefined;
    return {
      kind,
      artifactType,
      fileName: asString(root.fileName),
      sourcePath: asString(root.sourcePath),
      conversationId: asString(root.conversationId),
      platformUrl: asString(root.platformUrl),
      message: asString(root.message),
    };
  }
  if (kind === 'domery-files') {
    return {
      kind,
      conversationId: asString(root.conversationId),
      platformUrl: asString(root.platformUrl),
      files: asArray(root.files).map((entry) => {
        const file = asRecord(entry);
        return {
          path: asString(file.path),
          name: asString(file.name) || '未命名文件',
          fileUrl: asString(file.fileUrl),
        };
      }).filter((file) => file.path !== '' || file.fileUrl !== ''),
      total: typeof root.total === 'number' ? root.total : 0,
      truncated: root.truncated === true,
    };
  }
  if (kind === 'domery-upload') {
    return {
      kind,
      fileName: asString(root.fileName),
      itemId: asString(root.itemId),
      repoId: asString(root.repoId),
      name: asString(root.name) || '未命名知识项',
      description: asString(root.description),
      sourceType: asString(root.sourceType),
      sourceUrl: asString(root.sourceUrl),
      targetRepoSpecified: root.targetRepoSpecified === true,
    };
  }
  if (kind === 'domery-datasource') {
    return {
      kind,
      repoId: asString(root.repoId),
      successList: asArray(root.successList).map((entry) => {
        const item = asRecord(entry);
        return {
          tableId: asString(item.tableId),
          itemId: asString(item.itemId),
        };
      }).filter((item) => item.tableId !== '' || item.itemId !== ''),
      failList: asArray(root.failList).map((entry) => {
        const item = asRecord(entry);
        return {
          tableId: asString(item.tableId),
          errorMsg: asString(item.errorMsg),
        };
      }).filter((item) => item.tableId !== '' || item.errorMsg !== ''),
      successCount: typeof root.successCount === 'number' ? root.successCount : 0,
      failCount: typeof root.failCount === 'number' ? root.failCount : 0,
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

function normalizeReposFromMeta(raw: unknown): DomeryRepo[] {
  return asArray(raw).map((entry) => {
    const repo = asRecord(entry);
    return {
      id: asString(repo.id),
      name: asString(repo.name) || '未命名知识库',
      description: asString(repo.description),
      group: repo.group === 'shared' || repo.group === 'market' ? repo.group : 'user',
      items: asArray(repo.items).map((i) => {
        const item = asRecord(i);
        return { id: asString(item.id), name: asString(item.name) || '未命名知识项' };
      }),
    };
  });
}
