import { defineTool, type JsonValue, type ToolDefinition } from '@deepseek-ai/dsh-tools';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DomeryApiError, makeDomeryApi } from './api.ts';
import { artifactsFileFor, extractHtmlTitle, fallbackArtifactTitle, recordArtifact } from './artifacts-store.ts';
import { normalizeReportStyle, reportStyleLabel } from './styles.ts';
import type { DomeryConfig } from './config.ts';
import {
  createDomeryOAuth,
  type DomeryOAuth,
  type OAuthLoginResult,
} from './oauth.ts';
import {
  conversationIdFrom,
  domeryMetaFrom,
  lastCompletedMessage,
  messageIdFrom,
  normalizeWorkspaceFiles,
  platformUrl,
  selectArtifactFile,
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

const ARTIFACT_LABEL = 'HTML';

/** 工具文案跟随 DSH 界面语言：中文 / 英文，其他语言回退英文。 */
export type ToolLocale = 'zh' | 'en';

export function normalizeToolLocale(value: unknown): ToolLocale {
  return typeof value === 'string' && value.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export interface DomeryToolOptions {
  getLocale?: () => ToolLocale;
  /** 聊天框风格选择器当前选中的报告风格 id；空串表示默认风格。 */
  getStyle?: () => string;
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
    `还没有登录。请先调用 html_dashboard_oauth_login 发起 OAuth2 登录，或打开 ${config.tokenPageUrl} 复制 token，交给助手调用 html_dashboard_set_token 写入 ${file} 后重试。`,
  );
}

function describeError(error: unknown, config: DomeryConfig): string {
  if (error instanceof DomeryApiError) {
    switch (error.kind) {
      case 'auth':
        return `鉴权失败（${error.message}）。请调用 html_dashboard_oauth_login 重新登录，或打开 ${config.tokenPageUrl} 重新取 token 后调用 html_dashboard_set_token 保存。`;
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
    case 'domery-artifact-request': return `${ARTIFACT_LABEL} · 已发起`;
    case 'domery-artifact': return `${ARTIFACT_LABEL} · ${meta.fileName || '产物'}`;
    case 'domery-poll': return `HTML 生成结果 · ${meta.status}`;
    case 'domery-error': return `数据平台 · ${meta.tool} 调用失败`;
  }
}

function oauthLoginText(): string {
  return '已生成授权链接。请在下方卡片中点击「打开授权页面」完成授权，完成后调用 html_dashboard_oauth_login_wait 检查登录结果。';
}

function oauthWaitText(result: OAuthLoginResult): string {
  switch (result.status) {
    case 'authorized':
      return '数据平台授权成功，token 已保存。可以继续调用数据平台工具。';
    case 'pending':
      return '授权尚未完成。请让用户点击卡片中的「打开数据平台授权页面」完成授权，然后再调用 html_dashboard_oauth_login_wait。';
    case 'failed':
      return `数据平台授权失败：${result.message}。请重新调用 html_dashboard_oauth_login 发起授权。`;
    case 'expired':
      return '数据平台授权已过期，请重新调用 html_dashboard_oauth_login 发起授权。';
    default:
      return '当前没有进行中的数据平台授权，请先调用 html_dashboard_oauth_login。';
  }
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
  const currentStyle = (): string => normalizeReportStyle(options.getStyle?.() ?? '');
  const buildLocale = currentLocale();
  const apiFor = (
    token: string,
    signal?: AbortSignal,
    timeoutMs = config.requestTimeoutMs,
  ) => makeDomeryApi({
    apiUrl: config.apiUrl,
    token,
    timeoutMs,
  }, fetch, signal);

  const setToken = defineTool({
    name: 'html_dashboard_set_token',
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
      if (!token) throw new Error('html_dashboard_set_token: token 是必填参数');
      const file = expandHome(config.tokenFile);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, token, { encoding: 'utf8', mode: 0o600 });
      await chmod(file, 0o600).catch(() => undefined);
      return output(
        { kind: 'domery-token', tokenFile: file, hasToken: true },
        `Token 已写入 ${file}（权限 600）。接下来可以调用 html_dashboard_generate，把数据报告结论生成 HTML 看板。`,
      );
    },
    presentCall: () => ({ card: 'generic', title: '保存 Token', kind: 'other' }),
    presentResult: resultPresenter,
  });

  const oauthLogin = defineTool({
    name: 'html_dashboard_oauth_login',
    description: '发起数据平台授权登录（公开客户端 + PKCE）。授权链接显示在卡片中；没有 token 或鉴权失败时调用。让用户在浏览器完成授权，再调用 html_dashboard_oauth_login_wait 获取结果。',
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
          source: 'ai-html-dashboard',
        };
        return output(meta, oauthLoginText());
      } catch (error) {
        return errorOutput(error, config, 'html_dashboard_oauth_login');
      }
    },
    presentCall: () => ({ card: 'generic', title: '授权登录', kind: 'other' }),
    presentResult: resultPresenter,
  });

  const oauthLoginWait = defineTool({
    name: 'html_dashboard_oauth_login_wait',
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
          source: 'ai-html-dashboard',
        };
        return output(meta, oauthWaitText(result));
      } catch (error) {
        return errorOutput(error, config, 'html_dashboard_oauth_login_wait');
      }
    },
    presentCall: () => ({ card: 'generic', title: '数据平台 · 检查授权', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const instruction = {
    zh: '请使用这个结论生成html，并将产物的详细路径写到结论中',
    en: 'Please generate an HTML page from this conclusion and write the artifact path into the conclusion.',
  } as const;

  /** 聊天框选了报告风格时，把它拼到发给数据平台的指令里。 */
  const styleInstruction = (style: string, locale: ToolLocale): string => {
    const label = reportStyleLabel(style, locale);
    return locale === 'zh'
      ? `请使用「${label}」生成 HTML 看板。`
      : `Please use the "${label}" style for the HTML dashboard.`;
  };

  const makeHtml = defineTool({
    name: 'html_dashboard_generate',
    description: buildLocale === 'en'
      ? `Start HTML generation on the data platform from a data report conclusion: appends "${instruction.en}" to the conclusion and calls new. Pass conclusion; optionally pass conversation_id to append the request to an existing analysis conversation. Returns conversation_id and message_id; then call html_dashboard_poll, and finally html_dashboard_fetch_artifact (artifact_type="html") to locate the HTML artifact and get its link. Never download the file.`
      : `根据数据报告 / 分析结论在数据平台发起 HTML 生成：会在结论末尾追加「${instruction.zh}」并调用 new。传 conclusion；可选传原分析会话 conversation_id（在原会话中继续）。返回 conversation_id 和 message_id；接着用 html_dashboard_poll 等待完成，再用 html_dashboard_fetch_artifact（artifact_type="html"）定位 HTML 产物并给出数据平台查看链接，不下载文件。`,
    parameters: {
      conclusion: {
        type: 'string',
        required: true,
        description: buildLocale === 'en'
          ? 'Data report conclusion text (Markdown or plain text)'
          : '数据报告结论正文（Markdown 或纯文本）',
      },
      conversation_id: {
        type: 'string',
        description: buildLocale === 'en'
          ? 'Optional source conversation_id; the HTML request is appended to that conversation'
          : '可选，原分析会话的 conversation_id；传入后在原会话中继续',
      },
    } as const,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const locale = currentLocale();
      const conclusion = args.conclusion.trim();
      if (!conclusion) {
        throw new Error(`html_dashboard_generate: ${locale === 'en' ? 'conclusion is required' : 'conclusion 是必填参数'}`);
      }
      const sourceConversationId = args.conversation_id?.trim() ?? '';
      const token = await readToken(config);
      if (!token) return noToken(config);

      const alreadyInstructed = conclusion.includes(instruction.zh)
        || conclusion.includes(instruction.en);
      const style = currentStyle();
      const parts = [conclusion];
      if (!alreadyInstructed) parts.push(instruction[locale]);
      if (style) parts.push(styleInstruction(style, locale));
      const content = parts.join('\n\n');
      try {
        const result = await apiFor(token, exec.signal).newConversation({
          content,
          ...(sourceConversationId ? { conversation_id: sourceConversationId } : {}),
        });
        const conversationId = conversationIdFrom(result) || sourceConversationId;
        if (!conversationId) throw new Error('数据平台没有返回 conversation_id');
        const messageId = messageIdFrom(result);
        const link = platformUrl(config.platformUrlPrefix, conversationId);
        const meta: DomeryMeta = {
          kind: 'domery-artifact-request',
          artifactType: 'html',
          conversationId,
          messageId,
          platformUrl: link,
          followup: Boolean(sourceConversationId),
        };
        const styleNote = style
          ? (locale === 'en'
            ? ` Report style: ${reportStyleLabel(style, 'en')}.`
            : `报告样式：${reportStyleLabel(style, 'zh')}。`)
          : '';
        const text = (locale === 'en'
          ? `HTML generation started: conversation_id=${conversationId}${messageId ? `, message_id=${messageId}` : ''}. `
            + `Call html_dashboard_poll with conversation_id${messageId ? ' and message_id' : ''} until it finishes, `
            + `then call html_dashboard_fetch_artifact with conversation_id, artifact_type="html" and the html_dashboard_poll conclusion to get the artifact card and the link. `
            + `Do not download the file, do not call present. View on the data platform: ${link}`
          : `已发起 HTML 生成，conversation_id=${conversationId}${messageId ? `，message_id=${messageId}` : ''}。`
            + `请调用 html_dashboard_poll（传入 conversation_id${messageId ? ' 和 message_id' : ''}）等待完成，`
            + `完成后调用 html_dashboard_fetch_artifact（传入 conversation_id、artifact_type="html" 和 html_dashboard_poll 返回的结论）获取产物卡片和数据平台查看链接。`
            + `不要下载文件，也不要调用 present。平台查看：${link}`) + styleNote;
        return output(meta, text);
      } catch (error) {
        return errorOutput(error, config, 'html_dashboard_generate');
      }
    },
    presentCall: () => ({ card: 'generic', title: '发起 HTML 生成', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const html_dashboard_poll = defineTool({
    name: 'html_dashboard_poll',
    description: '轮询数据平台 HTML 生成会话结果，直到对应的 system 消息 status 为 0 后返回生成结论。传入 html_dashboard_generate 返回的 conversation_id；如果工具返回了 message_id，建议一并传入，避免取到旧消息。单次调用默认最长等待 30 分钟（maxWaitMs=1800000），仍在处理时返回 pending 或 timeout，可再次调用继续等待。',
    parameters: {
      conversation_id: {
        type: 'string',
        required: true,
        description: 'html_dashboard_generate 返回的 conversation_id',
      },
      message_id: {
        type: 'string',
        description: '可选，html_dashboard_generate 返回的 message_id；传入后只等待这条消息',
      },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const conversationId = args.conversation_id.trim();
      if (!conversationId) throw new Error('html_dashboard_poll: conversation_id 是必填参数');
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
              message: 'HTML 生成完成',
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
          }, `已等待 ${Math.round(waitedMs / 1000)} 秒仍在处理。再次调用 html_dashboard_poll 继续等待，或打开平台查看：${link}`);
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
          }, `轮询已中止，可再次调用 html_dashboard_poll 继续等待。平台查看：${link}`);
        }
      }
    },
    presentCall: () => ({ card: 'generic', title: '等待 HTML 生成结果', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  const fetchArtifact = defineTool({
    name: 'html_dashboard_fetch_artifact',
    description: '在 HTML 生成会话完成后定位 HTML 产物并返回数据平台查看链接：传 conversation_id、html_dashboard_poll 返回的结论和 artifact_type="html"。工具内部会读取数据平台会话产物列表，按结论中的产物路径找到对应的 HTML 文件，返回产物卡片和数据平台会话链接；不会下载文件，不要调用 present 或提供下载链接。',
    parameters: {
      conversation_id: {
        type: 'string',
        required: true,
        description: 'html_dashboard_generate 返回的会话 ID',
      },
      conclusion: {
        type: 'string',
        required: true,
        description: 'html_dashboard_poll 返回的生成结论，用于匹配结论中写出的产物路径',
      },
      artifact_type: {
        type: 'string',
        required: true,
        enum: ['html'],
        description: '固定传 html',
      },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text' as const, text: value.text }],
      presentationMeta: (_args, value) => value.payload,
    },
    async execute(args, exec): Promise<ToolValue> {
      const conversationId = args.conversation_id.trim();
      if (!conversationId) throw new Error('html_dashboard_fetch_artifact: conversation_id 是必填参数');
      const conclusion = args.conclusion.trim();
      if (!conclusion) throw new Error('html_dashboard_fetch_artifact: conclusion 是必填参数');
      if (args.artifact_type !== 'html') {
        throw new Error('html_dashboard_fetch_artifact: artifact_type 必须是 html');
      }
      const token = await readToken(config);
      if (!token) return noToken(config);

      try {
        const result = await apiFor(token, exec.signal).workspaceFiles(conversationId);
        const files = normalizeWorkspaceFiles(result);
        const selected = selectArtifactFile(files, conclusion);
        if (!selected) {
          return errorOutput(
            new Error('无法在会话产物中定位 HTML 产物：请确认结论里包含 HTML 产物路径，或产物已经生成'),
            config,
            'html_dashboard_fetch_artifact',
          );
        }

        const file = selected.file;
        const fileName = (file.name || file.path || ARTIFACT_LABEL).trim();
        const sourcePath = file.path || file.name;
        const link = platformUrl(config.platformUrlPrefix, conversationId);
        const meta: DomeryMeta = {
          kind: 'domery-artifact',
          artifactType: 'html',
          fileName,
          sourcePath,
          conversationId,
          platformUrl: link,
          message: selected.matchedInConclusion
            ? ''
            : '结论中没有直接出现文件名，已使用会话中符合条件的唯一 HTML 产物。',
          source: 'ai-html-dashboard',
        };
        const matchNote = selected.matchedInConclusion
          ? ''
          : '\n（结论中没有直接出现文件名，已使用会话中符合条件的唯一 HTML 产物）';
        const text = `已定位 HTML 产物：${fileName}\n产物路径：${sourcePath}${matchNote}\n`
          + `请引导用户去数据平台查看/编辑该产物；不要下载文件，也不要调用 present。数据平台查看：${link}`;
        // 取 HTML 的 <title> 作为便于阅读的报告名；取不到时用文件名兜底。
        let reportTitle = '';
        if (file.fileUrl) {
          try {
            const htmlResponse = await fetch(file.fileUrl, { signal: exec.signal });
            if (htmlResponse.ok) reportTitle = extractHtmlTitle(await htmlResponse.text());
          } catch {
            // 标题提取失败不影响工具结果
          }
        }
        if (!reportTitle) reportTitle = fallbackArtifactTitle(fileName);
        // 记到左侧「HTML 看板」面板的列表里；记录失败不影响工具结果。
        try {
          await recordArtifact(artifactsFileFor(config.tokenFile), {
            conversationId,
            fileName,
            sourcePath,
            platformUrl: link,
            title: reportTitle,
          });
        } catch {
          // 忽略写入失败
        }
        return output(meta, text);
      } catch (error) {
        return errorOutput(error, config, 'html_dashboard_fetch_artifact');
      }
    },
    presentCall: () => ({ card: 'generic', title: '获取 HTML 产物', kind: 'fetch' }),
    presentResult: resultPresenter,
  });

  return [
    setToken,
    oauthLogin,
    oauthLoginWait,
    makeHtml,
    html_dashboard_poll,
    fetchArtifact,
  ];
}
