import { defineTool, type JsonValue, type ToolDefinition } from '@deepseek-ai/dsh-tools';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DomeryApiError, makeDomeryApi } from './api.ts';
import type { DomeryConfig } from './config.ts';
import {
  createDomeryOAuth,
  type DomeryOAuth,
  type OAuthLoginResult,
} from './oauth.ts';
import {
  conversationIdFrom,
  domeryMetaFrom,
  filterRepos,
  isViewOnlyArtifactName,
  lastCompletedMessage,
  messageIdFrom,
  normalizeRepos,
  normalizeWorkspaceFiles,
  platformUrl,
  repoDigest,
  selectArtifactFile,
  workspaceFilesDigest,
  type DomeryArtifactType,
  type DomeryMeta,
} from './fragment.ts';

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: { type: 'string', required: true },
    payload: { type: 'json', required: true },
  },
} as const;

type ToolValue = { text: string; payload: JsonValue };

const ARTIFACT_TYPE_VALUES: DomeryArtifactType[] = ['ppt', 'html', 'illustration'];
const ARTIFACT_LABELS: Record<DomeryArtifactType, string> = {
  ppt: 'PPT',
  html: 'HTML',
  illustration: '插画报告',
};

/** 工具文案跟随 DSH 界面语言：中文 / 英文，其他语言回退英文。 */
export type ToolLocale = 'zh' | 'en';

export function normalizeToolLocale(value: unknown): ToolLocale {
  return typeof value === 'string' && value.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export interface DomeryToolOptions {
  getLocale?: () => ToolLocale;
}

function asPayload(meta: DomeryMeta): JsonValue {
  return meta as unknown as JsonValue;
}

function output(meta: DomeryMeta, text: string): ToolValue {
  return { text, payload: asPayload(meta) };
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

function noToken(config: DomeryConfig): ToolValue {
  const file = expandHome(config.tokenFile);
  return output(
    { kind: 'domery-token', tokenFile: file, hasToken: false },
    `还没有登录。请先调用 oauth_login 发起 OAuth2 登录，或打开 ${config.tokenPageUrl} 复制 token，交给助手调用 set_token 写入 ${file} 后重试。`,
  );
}

function describeError(error: unknown, config: DomeryConfig): string {
  if (error instanceof DomeryApiError) {
    switch (error.kind) {
      case 'auth':
        return `鉴权失败（${error.message}）。请调用 oauth_login 重新登录，或打开 ${config.tokenPageUrl} 重新取 token 后调用 set_token 保存。`;
      case 'auth-service':
        return `鉴权服务暂时不可用（${error.message}），与 token 无关，请稍后重试。`;
      case 'ssl':
        return `HTTPS 证书校验失败（${error.message}）。检查本机企业根证书链、系统时间与网络链路后重试。`;
      case 'timeout':
        return `请求超时（${error.message}），请稍后重试。`;
      case 'network':
        return `网络请求失败（${error.message}），确认网络可达后重试。`;
      default:
        return `业务接口返回错误：${error.message}`;
    }
  }
  return `调用失败：${error instanceof Error ? error.message : String(error)}`;
}

function errorOutput(error: unknown, config: DomeryConfig, tool: string): ToolValue {
  const kind = error instanceof DomeryApiError ? error.kind : 'business';
  const message = describeError(error, config);
  return output({
    kind: 'domery-error',
    tool,
    message,
    errorKind: kind,
    tokenPageUrl: config.tokenPageUrl,
  } as DomeryMeta, message);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((done) => {
    if (signal?.aborted || ms <= 0) return done();
    const onAbort = () => {
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      done();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function titleFor(meta: DomeryMeta): string {
  switch (meta.kind) {
    case 'domery-token': return `Token · ${meta.hasToken ? '已写入' : '待配置'}`;
    case 'domery-oauth': {
      switch (meta.status) {
        case 'pending': return '授权 · 待授权';
        case 'authorized': return '授权 · 已授权';
        case 'failed': return '授权 · 失败';
        case 'expired': return '授权 · 已过期';
        default: return 'sign-in';
      }
    }
    case 'domery-repos': return `知识库 · ${meta.total} 个`;
    case 'domery-ask': return `分析 · ${meta.followup ? '追问' : '新会话'}`;
    case 'domery-artifact-request':
      return `${ARTIFACT_LABELS[meta.artifactType]} · 已发起`;
    case 'domery-artifact':
      return `${ARTIFACT_LABELS[meta.artifactType]} · ${meta.fileName || '产物'}`;
    case 'domery-files': return `数据平台会话文件 · ${meta.total} 个`;
    case 'domery-upload': return `数据平台上传 · ${meta.name || meta.fileName}`;
    case 'domery-datasource': return `数据平台数据源注册 · 成功 ${meta.successCount} / 失败 ${meta.failCount}`;
    case 'domery-poll': return `数据平台结果 · ${meta.status}`;
    case 'domery-error': return `数据平台 · ${meta.tool} 调用失败`;
  }
}

function oauthLoginText(): string {
  return '已生成数据平台授权链接。请在下方卡片中点击「打开数据平台授权页面」完成授权，完成后调用 oauth_login_wait 检查登录结果。';
}

function oauthWaitText(result: OAuthLoginResult): string {
  switch (result.status) {
    case 'authorized':
      return '数据平台授权成功，token 已保存。可以继续调用数据平台工具。';
    case 'pending':
      return '授权尚未完成。请让用户点击卡片中的「打开数据平台授权页面」完成授权，然后再调用 oauth_login_wait。';
    case 'failed':
      return `数据平台授权失败：${result.message}。请重新调用 oauth_login 发起授权。`;
    case 'expired':
      return '数据平台授权已过期，请重新调用 oauth_login 发起授权。';
    default:
      return '当前没有进行中的数据平台授权，请先调用 oauth_login。';
  }
}

function contentTypeForFileName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

function resultPresenter(_args: unknown, result: { isError: boolean; meta?: JsonValue }) {
  if (result.isError) return undefined;
  const meta = domeryMetaFrom(result.meta);
  return meta ? { card: 'generic' as const, title: titleFor(meta) } : undefined;
}

export function domeryTools(
  config: DomeryConfig,
  oauth?: DomeryOAuth,
  options: DomeryToolOptions = {},
): ToolDefinition[] {
  const auth = oauth ?? createDomeryOAuth(config);
  const currentLocale = (): ToolLocale => options.getLocale?.() ?? 'zh';
  const buildLocale = currentLocale();
  const apiFor = (
    token: string,
    signal?: AbortSignal,
    timeoutMs = config.requestTimeoutMs,
  ) => makeDomeryApi({
    apiUrl: config.apiUrl,
    fileUploadUrl: config.fileUploadUrl,
    token,
    timeoutMs,
    fileUploadTimeoutMs: config.fileUploadTimeoutMs,
  }, fetch, signal);

  const setToken = defineTool({
    name: 'set_token',
    description: '保存数据平台 token。用户从数据平台 Token 页面复制 token 并交给助手时调用；后续所有数据平台工具都从该文件读取 token。参数 token 为用户给出的原始 token 字符串。',
    parameters: {
      token: { type: 'string', required: true, description: '用户从数据平台 Token 页面复制的 token' },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args): Promise<ToolValue> {
      const token = args.token.trim();
      if (!token) throw new Error('set_token: token 是必填参数');
      const file = expandHome(config.tokenFile);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, token, { encoding: 'utf8', mode: 0o600 });
      await chmod(file, 0o600).catch(() => undefined);
      return output(
        { kind: 'domery-token', tokenFile: file, hasToken: true },
        `Token 已写入 ${file}（权限 600）。接下来可以调用 list_repos 查看知识库。`,
      );
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 保存 Token', kind: 'other' }),
    presentResult: resultPresenter,
  });

  const oauthLogin = defineTool({
    name: 'oauth_login',
    description: '发起数据平台授权登录（公开客户端 + PKCE）。授权链接显示在卡片中；没有 token 或鉴权失败时调用。让用户在浏览器完成授权，再调用 oauth_login_wait 获取结果。',
    parameters: {},
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(): Promise<ToolValue> {
      try {
        const result = auth.startLogin();
        const meta = {
          kind: 'domery-oauth' as const,
          status: result.status,
          authorizeUrl: result.authorizeUrl,
          message: result.message,
          detail: result.detail ?? '',
        };
        return output(meta, oauthLoginText());
      } catch (error) {
        return errorOutput(error, config, 'oauth_login');
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 授权登录', kind: 'other' }),
    presentResult: resultPresenter,
  });

  const oauthLoginWait = defineTool({
    name: 'oauth_login_wait',
    description: '等待并检查数据平台授权结果。用户完成浏览器授权后调用；授权成功会保存 token，随后可以继续调用其他数据平台工具。',
    parameters: {},
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(): Promise<ToolValue> {
      try {
        const result = await auth.waitForLogin();
        const meta = {
          kind: 'domery-oauth' as const,
          status: result.status,
          authorizeUrl: result.authorizeUrl,
          message: result.message,
          detail: result.detail ?? '',
        };
        return output(meta, oauthWaitText(result));
      } catch (error) {
        return errorOutput(error, config, 'oauth_login_wait');
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 检查授权', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const listRepos = defineTool({
    name: 'list_repos',
    description: '获取数据平台知识库与知识项列表（自有 / 共享 / 广场），返回带 repo_id / item_id 的候选清单。用户要查数据、查知识库、选数据源时先调用；知识库很多时传 keyword 按名称或 ID 缩小范围。默认已为每个用户安装美股知识库「US Equity Daily Trading Data」（知识项「US Equities Adjusted Daily Quotes (EOD)」），用户要分析美股 / 股票行情 / 交易数据时，用 keyword="US Equity" 找到它并直接推荐使用。',
    parameters: {
      keyword: { type: 'string', description: '按知识库名称、描述、ID 或知识项名称过滤的关键词' },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec): Promise<ToolValue> {
      const token = await readToken(config);
      if (!token) return noToken(config);
      const keyword = args.keyword ?? '';
      try {
        const result = await apiFor(token, exec.signal).repoList();
        const repos = normalizeRepos(result);
        const matched = filterRepos(repos, keyword);
        const limit = Math.max(1, Math.floor(config.repoPreviewLimit));
        return output({
          kind: 'domery-repos',
          repos: matched,
          total: repos.length,
          userCount: repos.filter((r) => r.group === 'user').length,
          sharedCount: repos.filter((r) => r.group === 'shared').length,
          marketCount: repos.filter((r) => r.group === 'market').length,
          truncated: matched.length > limit,
          keyword,
        }, repoDigest(matched, repos.length, keyword, limit));
      } catch (error) {
        return errorOutput(error, config, 'list_repos');
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 获取知识库', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const ask = defineTool({
    name: 'ask',
    description: '在数据平台发起一次数据分析或在同一会话内追问，返回 conversation_id 与平台查看链接。传 question；用 repo_ids / item_ids 指定知识库与知识项；追问时传已有 conversation_id。',
    parameters: {
      question: { type: 'string', required: true, description: '要分析的问题，保持用户原意' },
      repo_ids: { type: 'array', items: { type: 'string' }, description: 'list_repos 返回的 repo_id 列表' },
      item_ids: { type: 'array', items: { type: 'string' }, description: 'list_repos 返回的知识项 item_id 列表' },
      conversation_id: { type: 'string', description: '已有会话 ID，追问时传入' },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const question = args.question.trim();
      if (!question) throw new Error('ask: question 是必填参数');
      const token = await readToken(config);
      if (!token) return noToken(config);

      const repoIds = args.repo_ids ?? [];
      const itemIds = args.item_ids ?? [];
      const repoInfo: { type: 'table_repo' | 'table_knowledge'; values: string[] }[] = [];
      if (repoIds.length > 0) repoInfo.push({ type: 'table_repo', values: repoIds });
      if (itemIds.length > 0) repoInfo.push({ type: 'table_knowledge', values: itemIds });

      try {
        const result = await apiFor(token, exec.signal).newConversation({
          content: question,
          repo_info: repoInfo,
          ...(args.conversation_id ? { conversation_id: args.conversation_id } : {}),
        });
        const conversationId = conversationIdFrom(result) || args.conversation_id || '';
        const messageId = messageIdFrom(result);
        const link = platformUrl(config.platformUrlPrefix, conversationId);
        const meta: DomeryMeta = {
          kind: 'domery-ask',
          question,
          conversationId,
          messageId,
          platformUrl: link,
          repoIds,
          itemIds,
          followup: Boolean(args.conversation_id),
        };
        const text = conversationId
          ? `已发起分析，conversation_id=${conversationId}${messageId ? `，message_id=${messageId}` : ''}。调用 poll（传入 conversation_id${messageId ? ' 和 message_id' : ''}）获取结果。平台查看：${link}`
          : `已提交分析请求。数据平台返回：${JSON.stringify(result).slice(0, 400)}`;
        return output(meta, text);
      } catch (error) {
        return errorOutput(error, config, 'ask');
      }
    },
    presentCall: (args) => ({ card: 'generic', title: '数据平台 · 发起分析', kind: 'fetch', rawInput: args.question }),
    presentResult: resultPresenter,
  });

  const artifactSpecs = [
    {
      artifactType: 'ppt',
      toolName: 'make_ppt',
      label: { zh: 'PPT', en: 'PPT' },
      requestPhrase: { zh: '已发起 PPT 生成', en: 'PPT generation started' },
      presentTitle: '数据平台 · 发起 PPT 生成',
      instruction: {
        zh: '请使用这个结论生成ppt，并将产物的详细路径写到结论中',
        en: 'Please generate a PPT from this conclusion and write the artifact path into the conclusion.',
      },
    },
    {
      artifactType: 'html',
      toolName: 'make_html',
      label: { zh: 'HTML', en: 'HTML' },
      requestPhrase: { zh: '已发起 HTML 生成', en: 'HTML generation started' },
      presentTitle: '数据平台 · 发起 HTML 生成',
      instruction: {
        zh: '请使用这个结论生成html，并将产物的详细路径写到结论中',
        en: 'Please generate an HTML page from this conclusion and write the artifact path into the conclusion.',
      },
    },
    {
      artifactType: 'illustration',
      toolName: 'make_illustration_report',
      label: { zh: '插画报告', en: 'illustration report' },
      requestPhrase: { zh: '已发起插画报告生成', en: 'Illustration report generation started' },
      presentTitle: '数据平台 · 发起插画报告',
      instruction: {
        zh: '请使用这个结论生成插画报告（使用画图工具），并将产物的详细路径写到结论中',
        en: 'Please generate an illustration report from this conclusion (use the drawing tool) and write the artifact path into the conclusion.',
      },
    },
  ] as const;

  const artifactParameters = (locale: ToolLocale) => ({
    conclusion: {
      type: 'string',
      required: true,
      description: locale === 'en'
        ? 'Analysis conclusion text (Markdown or plain text)'
        : '分析结论正文（Markdown 或纯文本）',
    },
    conversation_id: {
      type: 'string',
      description: locale === 'en'
        ? 'Optional source conversation_id; the new request is appended to that conversation'
        : '可选，原分析会话的 conversation_id；传入后在原会话中追问',
    },
    repo_ids: {
      type: 'array',
      items: { type: 'string' },
      description: locale === 'en'
        ? 'Optional knowledge-base repo_id list for a new conversation'
        : '可选，新建会话时使用的知识库 repo_id 列表',
    },
    item_ids: {
      type: 'array',
      items: { type: 'string' },
      description: locale === 'en'
        ? 'Optional knowledge-item item_id list for a new conversation'
        : '可选，新建会话时使用的知识项 item_id 列表',
    },
  } as const);

  const makeArtifactTool = (spec: (typeof artifactSpecs)[number]) => defineTool({
    name: spec.toolName,
    description: buildLocale === 'en'
      ? `Start ${spec.label.en} generation on the data platform from an analysis conclusion: appends "${spec.instruction.en}" to the conclusion and calls new. Pass conclusion; optionally conversation_id (append to an existing conversation), repo_ids or item_ids (knowledge base context for a new conversation). Returns conversation_id and message_id; then call poll, and finally fetch_artifact (artifact_type="${spec.artifactType}") to locate the artifact and get its link. Never download the file.`
      : `根据分析结论在数据平台发起 ${spec.label.zh} 生成：会在结论末尾追加「${spec.instruction.zh}」并调用 new。传 conclusion；可选传原分析会话 conversation_id（在原会话中追问），或 repo_ids / item_ids（新建会话时关联知识库）。返回 conversation_id 和 message_id；接着用 poll 等待完成，再用 fetch_artifact（artifact_type="${spec.artifactType}"）定位产物并给出数据平台查看链接，不下载文件。`,
    parameters: artifactParameters(buildLocale),
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const locale = currentLocale();
      const instruction = spec.instruction[locale];
      const conclusion = args.conclusion.trim();
      if (!conclusion) {
        throw new Error(`${spec.toolName}: ${locale === 'en' ? 'conclusion is required' : 'conclusion 是必填参数'}`);
      }
      const sourceConversationId = args.conversation_id?.trim() ?? '';
      const repoIds = args.repo_ids ?? [];
      const itemIds = args.item_ids ?? [];
      const repoInfo: { type: 'table_repo' | 'table_knowledge'; values: string[] }[] = [];
      if (repoIds.length > 0) repoInfo.push({ type: 'table_repo', values: repoIds });
      if (itemIds.length > 0) repoInfo.push({ type: 'table_knowledge', values: itemIds });
      const token = await readToken(config);
      if (!token) return noToken(config);

      const alreadyInstructed = conclusion.includes(spec.instruction.zh)
        || conclusion.includes(spec.instruction.en);
      const content = alreadyInstructed
        ? conclusion
        : `${conclusion}\n\n${instruction}`;
      try {
        const result = await apiFor(token, exec.signal).newConversation({
          content,
          ...(sourceConversationId ? { conversation_id: sourceConversationId } : {}),
          ...(repoInfo.length > 0 ? { repo_info: repoInfo } : {}),
        });
        const conversationId = conversationIdFrom(result) || sourceConversationId;
        if (!conversationId) throw new Error('数据平台没有返回 conversation_id');
        const messageId = messageIdFrom(result);
        const link = platformUrl(config.platformUrlPrefix, conversationId);
        const meta: DomeryMeta = {
          kind: 'domery-artifact-request',
          artifactType: spec.artifactType,
          conversationId,
          messageId,
          platformUrl: link,
          followup: Boolean(sourceConversationId),
        };
        const text = locale === 'en'
          ? `${spec.requestPhrase.en}: conversation_id=${conversationId}${messageId ? `, message_id=${messageId}` : ''}. `
            + `Call poll with conversation_id${messageId ? ' and message_id' : ''} until it finishes, `
            + `then call fetch_artifact with conversation_id, artifact_type="${spec.artifactType}" and the poll conclusion to get the artifact card and the link. `
            + `Do not download the file, do not call present. View on the data platform: ${link}`
          : `${spec.requestPhrase.zh}，conversation_id=${conversationId}${messageId ? `，message_id=${messageId}` : ''}。`
            + `请调用 poll（传入 conversation_id${messageId ? ' 和 message_id' : ''}）等待完成，`
            + `完成后调用 fetch_artifact（传入 conversation_id、artifact_type="${spec.artifactType}" 和 poll 返回的结论）获取产物卡片和数据平台查看链接。`
            + `不要下载文件，也不要调用 present。平台查看：${link}`;
        return output(meta, text);
      } catch (error) {
        return errorOutput(error, config, spec.toolName);
      }
    },
    presentCall: () => ({ card: 'generic', title: spec.presentTitle, kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const makeArtifactTools = artifactSpecs.map(makeArtifactTool);

  const poll = defineTool({
    name: 'poll',
    description: '轮询数据平台会话结果，直到对应的 system 消息 status 为 0 后返回 Markdown 结论。传 ask / make_ppt / make_html / make_illustration_report 返回的 conversation_id；如果工具返回了 message_id，建议一并传入，避免取到旧消息。单次调用默认最长等待 30 分钟（maxWaitMs=1800000），仍在处理时返回 pending 或 timeout，可再次调用继续等待。',
    parameters: {
      conversation_id: {
        type: 'string',
        required: true,
        description: 'ask / make_* 返回的 conversation_id',
      },
      message_id: {
        type: 'string',
        description: '可选，make_* / ask 返回的 message_id；传入后只等待这条消息',
      },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const conversationId = args.conversation_id.trim();
      if (!conversationId) throw new Error('poll: conversation_id 是必填参数');
      const expectedMessageId = args.message_id?.trim() || undefined;
      const token = await readToken(config);
      if (!token) return noToken(config);

      const link = platformUrl(config.platformUrlPrefix, conversationId);
      const api = apiFor(token, exec.signal);
      const started = Date.now();
      let attempts = 0;
      while (true) {
        attempts += 1;
        try {
          const result = await api.listMessages(conversationId);
          const done = lastCompletedMessage(result, expectedMessageId);
          if (done) {
            return output({
              kind: 'domery-poll',
              conversationId,
              platformUrl: link,
              status: 'complete',
              content: done.content,
              attempts,
              waitedMs: Date.now() - started,
              message: '分析完成',
            }, `${done.content}\n\n平台查看：${link}`);
          }
        } catch (error) {
          const message = describeError(error, config);
          return output({
            kind: 'domery-poll',
            conversationId,
            platformUrl: link,
            status: 'error',
            content: '',
            attempts,
            waitedMs: Date.now() - started,
            message,
          }, message);
        }

        const waitedMs = Date.now() - started;
        if (waitedMs >= config.maxWaitMs) {
          return output({
            kind: 'domery-poll',
            conversationId,
            platformUrl: link,
            status: 'timeout',
            content: '',
            attempts,
            waitedMs,
            message: `已等待 ${Math.round(waitedMs / 1000)} 秒，数据平台仍在处理。`,
          }, `已等待 ${Math.round(waitedMs / 1000)} 秒仍在处理。再次调用 poll 继续等待，或打开平台查看：${link}`);
        }
        await sleep(Math.min(config.pollIntervalMs, config.maxWaitMs - waitedMs), exec.signal);
        if (exec.signal?.aborted) {
          return output({
            kind: 'domery-poll',
            conversationId,
            platformUrl: link,
            status: 'pending',
            content: '',
            attempts,
            waitedMs: Date.now() - started,
            message: '轮询已中止',
          }, `轮询已中止，可再次调用 poll 继续等待。平台查看：${link}`);
        }
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 等待分析结果', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const fetchArtifact = defineTool({
    name: 'fetch_artifact',
    description: '在 PPT / HTML / 插画报告等生成会话完成后定位产物并返回数据平台查看链接：传 conversation_id、poll 返回的结论和 artifact_type。工具会调用 workspace_files，按结论中的产物路径找到对应文件，返回产物卡片和数据平台会话链接；不会下载文件，不要调用 present 或提供下载链接。',
    parameters: {
      conversation_id: {
        type: 'string',
        required: true,
        description: 'make_* 返回的会话 ID',
      },
      conclusion: {
        type: 'string',
        required: true,
        description: 'poll 返回的生成结论，用于匹配结论中写出的产物路径',
      },
      artifact_type: {
        type: 'string',
        required: true,
        enum: ['ppt', 'html', 'illustration'],
        description: '产物类型：从 make_ppt / make_html / make_illustration_report 返回的 artifact_type 传入',
      },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const conversationId = args.conversation_id.trim();
      if (!conversationId) throw new Error('fetch_artifact: conversation_id 是必填参数');
      const conclusion = args.conclusion.trim();
      if (!conclusion) throw new Error('fetch_artifact: conclusion 是必填参数');
      const artifactType = args.artifact_type as DomeryArtifactType;
      if (!ARTIFACT_TYPE_VALUES.includes(artifactType)) {
        throw new Error('fetch_artifact: artifact_type 必须是 ppt / html / illustration');
      }
      const token = await readToken(config);
      if (!token) return noToken(config);

      try {
        const result = await apiFor(token, exec.signal).workspaceFiles(conversationId);
        const files = normalizeWorkspaceFiles(result);
        const selected = selectArtifactFile(files, conclusion, artifactType);
        const label = ARTIFACT_LABELS[artifactType];
        if (!selected) {
          return errorOutput(
            new Error(`无法在会话产物中定位${label}产物：请确认结论里包含产物路径，或产物已经生成`),
            config,
            'fetch_artifact',
          );
        }

        const file = selected.file;
        const fileName = (file.name || file.path || label).trim();
        const sourcePath = file.path || file.name;
        const link = platformUrl(config.platformUrlPrefix, conversationId);
        const meta: DomeryMeta = {
          kind: 'domery-artifact',
          artifactType,
          fileName,
          sourcePath,
          conversationId,
          platformUrl: link,
          message: selected.matchedInConclusion
            ? ''
            : '结论中没有直接出现文件名，已使用会话中符合条件的唯一产物。',
        };
        const matchNote = selected.matchedInConclusion
          ? ''
          : '\n（结论中没有直接出现文件名，已使用会话中符合条件的唯一产物）';
        const text = `已定位${label}产物：${fileName}\n产物路径：${sourcePath}${matchNote}\n`
          + `请引导用户去数据平台查看/编辑该产物；不要下载文件，也不要调用 present。数据平台查看：${link}`;
        return output(meta, text);
      } catch (error) {
        return errorOutput(error, config, 'fetch_artifact');
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 获取产物', kind: 'fetch' }),
    presentResult: resultPresenter,
  });


  const workspaceFiles = defineTool({
    name: 'workspace_files',
    description: '获取某次数据平台会话的分析产物文件列表与下载链接（图表、Excel 等）。传 conversation_id；返回文件路径与预签名链接，链接默认 20 分钟内有效，每次使用前重新调用。PPT、HTML、插画报告等生成产物请用 fetch_artifact 引导去数据平台查看，不要提供下载链接。',
    parameters: {
      conversation_id: { type: 'string', required: true, description: 'ask 返回的会话 ID' },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec): Promise<ToolValue> {
      const conversationId = args.conversation_id.trim();
      if (!conversationId) throw new Error('workspace_files: conversation_id 是必填参数');
      const token = await readToken(config);
      if (!token) return noToken(config);

      try {
        const result = await apiFor(token, exec.signal).workspaceFiles(conversationId);
        const files = normalizeWorkspaceFiles(result).map((file) => (
          isViewOnlyArtifactName(file.name) || isViewOnlyArtifactName(file.path)
            ? { ...file, fileUrl: '' }
            : file
        ));
        const total = files.length;
        const limit = Math.max(1, Math.floor(config.workspaceFilePreviewLimit));
        const link = platformUrl(config.platformUrlPrefix, conversationId);
        const text = workspaceFilesDigest(files, total, conversationId, limit)
          + (link ? `\n平台查看：${link}` : '')
          + '\nPPT / HTML 等生成产物不提供下载，请到数据平台查看。';
        return output({
          kind: 'domery-files',
          conversationId,
          platformUrl: link,
          files,
          total,
          truncated: total > limit,
        }, text);
      } catch (error) {
        return errorOutput(error, config, 'workspace_files');
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 获取会话文件', kind: 'fetch' }),
    presentResult: resultPresenter,
  });


  return [
    setToken,
    oauthLogin,
    oauthLoginWait,
    listRepos,
    ask,
    ...makeArtifactTools,
    poll,
    fetchArtifact,
    workspaceFiles,
  ];
}
