import type { Context } from '@deepseek-ai/cordis';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Config, type DomeryConfig } from './config.ts';
import { createDomeryTokenVerifier } from './account.ts';
import { createDomeryOAuth } from './oauth.ts';
import { handleDomeryOAuthApi } from './oauth-api.ts';
import {
  handleDomeryArtifactHtml,
  handleDomeryArtifactPreviewApi,
  type OfficeKitLike,
} from './artifact-preview.ts';
import { domerySkillProvider } from './skill.ts';
import { domeryTools, normalizeToolLocale, type ToolLocale } from './tools.ts';

export { Config };
export const name = 'ai-html-dashboard';
export const inject = ['tools', 'skills', 'systemPrompt'];


const PROMPT = `## 数据分析（数据平台）
用户询问业务数据、指标（DAU/MAU/留存/转化/GMV）、趋势、归因、数据洞察、知识库或提到数据平台、查数据、跑数时：
先调用 list_repos 选知识库，再 ask 发起分析，最后 poll 取回 Markdown 结论，按 data-analysis 技能的规范组织回答并附平台链接。
用户要分析美股 / 股票行情 / 交易数据时，优先使用默认安装的美股知识库「US Equity Daily Trading Data」（知识项「US Equities Adjusted Daily Quotes (EOD)」，广场分组）：先调用 list_repos 找到它（可传 keyword "US Equity"），推荐后直接用 ask 发起分析，不要因为用户没有自建知识库就拒绝或让用户先建库。
用户要非生成类的分析产物（图表、Excel 等）时，调用 workspace_files 获取最新下载链接；PPT、HTML、插画报告等生成产物不要下载，统一引导到数据平台查看。
用户要把分析结论做成 PPT / HTML / 插画报告时：按类型调用 make_ppt / make_html / make_illustration_report，传入 conclusion（如有原分析会话可同时传入 conversation_id）；然后调用 poll（传入返回的 conversation_id 和 message_id）等待完成；完成后调用 fetch_artifact，传入 conversation_id、artifact_type 和 poll 返回的结论，定位产物并取得数据平台查看链接；最后把用户引导到数据平台查看/编辑产物。不要在插件里下载文件，不要调用 present，也不要提供 fileUrl 或下载链接。HTML / 插画报告生成可能需要几分钟，poll 返回 pending 或 timeout 时继续调用。插画报告会在结论后追加「请使用这个结论生成插画报告（使用画图工具），并将产物的详细路径写到结论中」；界面语言为英文时，追加的指令和工具描述自动切换为英文。
没有登录或鉴权失败时，调用 oauth_login 发起 OAuth2 授权，授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并在本轮结束；用户完成授权后调用 oauth_login_wait 检查结果。用户直接给出 token 时调用 set_token 保存。`;

type GetService = (name: string) => unknown;

interface WebAppLike {
  getAdvertisedUrl?: () => string | undefined;
}

interface WebServerLike {
  getOrigin?: () => string | undefined;
  register(route: {
    kind: string;
    path: string;
    auth?: 'anonymous' | 'required' | 'deny';
    handler: (request: unknown, response: unknown) => void | Promise<void>;
  }): () => void;
}

interface ConnectionLike {
  fetch: {
    register(route: {
      path: string;
      methods: string[];
      requestBody: 'buffered';
      fetch: (request: Request) => Promise<Response>;
    }): () => Promise<void> | void;
  };
}

export function apply(ctx: Context, config: DomeryConfig): void {
  const getService = (
    typeof (ctx as unknown as { get?: GetService }).get === 'function'
      ? (ctx as unknown as { get: GetService }).get.bind(ctx)
      : () => undefined
  );
  const getOrigin = (): string | undefined => {
    try {
      const webApp = getService('webApp') as WebAppLike | undefined;
      const advertised = webApp?.getAdvertisedUrl?.();
      if (advertised) return advertised;
      const webServer = getService('webServer') as WebServerLike | undefined;
      return webServer?.getOrigin?.();
    } catch {
      return undefined;
    }
  };
  const oauth = createDomeryOAuth(config, {
    getOrigin,
    verifyToken: createDomeryTokenVerifier(config),
  });
  // 启动就校验一次数据平台登录状态（60 秒内复用结果）；插件页的账号区读同一份状态。
  void oauth.status().catch(() => undefined);
  // 工具描述与插入的指令跟随 DSH 界面语言；客户端把当前语言上报后按需重建工具。
  let activeLocale: ToolLocale = 'zh';
  let toolDisposers: (() => void)[] = [];
  const registerTools = (): void => {
    for (const dispose of toolDisposers) dispose();
    toolDisposers = domeryTools(config, oauth, { getLocale: () => activeLocale })
      .map((tool) => ctx.tools.register(tool));
  };
  const setLocale = (value: unknown): ToolLocale => {
    const next = normalizeToolLocale(value);
    if (next !== activeLocale) {
      activeLocale = next;
      registerTools();
    }
    return activeLocale;
  };
  const getOfficeKit = (): OfficeKitLike | undefined => {
    try {
      return getService('officeKit') as OfficeKitLike | undefined;
    } catch {
      return undefined;
    }
  };

  ctx.effect(() => () => oauth.dispose(), 'ai-html-dashboard.oauth');
  ctx.effect(() => {
    registerTools();
    return () => {
      for (const dispose of toolDisposers) dispose();
      toolDisposers = [];
    };
  }, 'ai-html-dashboard.tools');

  ctx.effect(
    () => ctx.skills.registerProvider(() => domerySkillProvider),
    'ai-html-dashboard.skill',
  );

  ctx.effect(
    () => ctx.systemPrompt.section({ name: 'tool:domery', order: 117, text: PROMPT }),
    'ai-html-dashboard.prompt',
  );

  const inject = (ctx as unknown as {
    inject?: (deps: string[], callback: (webCtx: unknown) => void) => void;
  }).inject;
  if (typeof inject === 'function') {
    inject.call(ctx, ['webServer'], (webCtx) => {
      const scoped = webCtx as {
        effect: (fn: () => (() => void) | void, name?: string) => void;
        on(
          event: 'webserver/request',
          listener: (
            request: IncomingMessage,
            response: ServerResponse,
            next: () => Promise<void>,
          ) => void | Promise<void>,
        ): () => void;
        webServer: WebServerLike;
      };

      // OAuth 回调来自跨站浏览器跳转；WebServer 的常规路由会先做认证与
      // Source 校验（Sec-Fetch-Site: cross-site 会得到 403）。与 Cheso 一样，
      // 在路由匹配前拦截回调，状态与 PKCE 由 OAuth manager 校验。
      scoped.effect(() => scoped.on('webserver/request', async (request, response, next) => {
        const host = request.headers.host?.toLowerCase();
        const base = config.oauthRedirectUri.trim() || getOrigin();
        let expectedHost: string | undefined;
        try {
          expectedHost = base ? new URL(base).host.toLowerCase() : undefined;
        } catch {
          expectedHost = undefined;
        }
        if (
          !host
          || !expectedHost
          || host !== expectedHost
          || request.url?.split('?', 1)[0] !== oauth.callbackPath
        ) {
          await next();
          return;
        }
        await oauth.handleCallback(request, response);
      }), 'ai-html-dashboard.oauth-callback-request');

      scoped.effect(() => scoped.webServer.register({
        kind: 'exact',
        path: oauth.callbackPath,
        // 回调来自数据平台的跨站跳转，必须匿名可访问；state + PKCE 在 handler 内校验。
        auth: 'anonymous',
        handler: (request, response) => oauth.handleCallback(request as never, response as never),
      }), 'ai-html-dashboard.oauth-callback');
    });

    inject.call(ctx, ['connection'], (connectionCtx) => {
      const scoped = connectionCtx as {
        effect: (fn: () => (() => void) | void, name?: string) => void;
        connection: ConnectionLike;
      };
      scoped.effect(() => {
        const dispose = scoped.connection.fetch.register({
          path: '/api/ai-html-dashboard/locale',
          methods: ['POST'],
          requestBody: 'buffered',
          // 客户端上报当前界面语言，Host 据此切换工具描述与追加的指令语言。
          fetch: async (request) => {
            const body = await request.json().catch(() => null) as { locale?: unknown } | null;
            const locale = setLocale(body?.locale);
            return new Response(JSON.stringify({ locale }), {
              status: 200,
              headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
            });
          },
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.locale-api');

      scoped.effect(() => {
        const dispose = scoped.connection.fetch.register({
          path: '/api/ai-html-dashboard/oauth/login',
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: (request) => handleDomeryOAuthApi(oauth, request),
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.oauth-api');

      scoped.effect(() => {
        const dispose = scoped.connection.fetch.register({
          path: '/api/ai-html-dashboard/artifact/preview',
          methods: ['POST'],
          requestBody: 'buffered',
          // DSH 在执行处理器前验证所有者身份；这里再按会话取最新产物链接。
          fetch: (request) => handleDomeryArtifactPreviewApi(config, getOfficeKit, request),
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.artifact-preview-api');

      scoped.effect(() => {
        const dispose = scoped.connection.fetch.register({
          path: '/api/ai-html-dashboard/artifact/html',
          methods: ['GET'],
          requestBody: 'buffered',
          fetch: (request) => handleDomeryArtifactHtml(config, request),
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.artifact-html');
    });
  }
}
