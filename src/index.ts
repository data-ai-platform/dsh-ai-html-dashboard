import type { Context } from '@deepseek-ai/cordis';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Config, type DomeryConfig } from './config.ts';
import { createDomeryTokenVerifier } from './account.ts';
import { createDomeryOAuth } from './oauth.ts';
import { handleDomeryOAuthApi } from './oauth-api.ts';
import { handleDomeryArtifactsApi } from './artifacts-store.ts';
import {
  handleDomeryArtifactHtml,
} from './artifact-preview.ts';
import { domerySkillProvider } from './skill.ts';
import { domeryTools, normalizeToolLocale, type ToolLocale } from './tools.ts';
import { normalizeReportStyle } from './styles.ts';

export { Config };
export const name = 'ai-html-dashboard';
export const inject = ['tools', 'skills', 'systemPrompt'];


const PROMPT = `## HTML 看板
本插件只负责把数据报告 / 分析结论生成 HTML 页面（看板）。不负责查数据、做分析、选知识库，也不生成 PPT、插画报告或提供会话文件下载。
当用户要求把数据报告 / 分析结论生成 HTML 看板、HTML 页面或网页时：调用 html_dashboard_generate，传入 conclusion（结论正文，保留原意、关键数字与口径，不要自行改写或编造结论中的数据；如有原分析会话可同时传入 conversation_id）；然后调用 html_dashboard_poll（传入返回的 conversation_id 和 message_id）等待完成，返回 pending 或 timeout 时继续调用；完成后调用 html_dashboard_fetch_artifact，传入 conversation_id、artifact_type="html" 和 html_dashboard_poll 返回的结论，定位 HTML 产物并取得数据平台查看链接；最后把用户引导到数据平台查看/编辑产物（产物卡片上的「预览」也可以在 DSH 侧边栏打开 HTML）。不要在插件里下载文件，不要调用 present，也不要提供 fileUrl 或下载链接。HTML 生成可能需要几分钟。
如果用户只给了问题而没有给出结论文本，不要自行查数或编造结论；请用户提供数据报告结论，或先使用可用的数据分析工具得出结论文本，再调用 html_dashboard_generate。按 data-report-html 技能执行。
聊天输入框里的「报告风格」选择器由插件自动把选中的风格（如 Tech Blue、Academic Report Style 等）拼进 html_dashboard_generate 的请求，无需在 conclusion 里重复风格，也不要改写用户选定的风格。
没有登录或鉴权失败时，调用 html_dashboard_oauth_login 发起 OAuth2 授权，授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并在本轮结束；用户完成授权后调用 html_dashboard_oauth_login_wait 检查结果。用户直接给出 token 时调用 html_dashboard_set_token 保存。`;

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
  // 聊天框风格选择器上报的当前报告风格；空串表示默认风格。
  let activeStyle = '';
  let toolDisposers: (() => void)[] = [];
  const registerTools = (): void => {
    for (const dispose of toolDisposers) dispose();
    toolDisposers = domeryTools(config, oauth, {
      getLocale: () => activeLocale,
      getStyle: () => activeStyle,
    })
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
    () => ctx.systemPrompt.section({ name: 'tool:domery-html', order: 117, text: PROMPT }),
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
          path: '/api/ai-html-dashboard/style',
          methods: ['POST'],
          requestBody: 'buffered',
          // 聊天框风格选择器上报当前报告风格，下一次 html_dashboard_generate 会把它拼进请求。
          fetch: async (request) => {
            const body = await request.json().catch(() => null) as { style?: unknown } | null;
            activeStyle = normalizeReportStyle(body?.style);
            return new Response(JSON.stringify({ style: activeStyle }), {
              status: 200,
              headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
            });
          },
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.style-api');

     scoped.effect(() => {
        const dispose = scoped.connection.fetch.register({
          path: '/api/ai-html-dashboard/artifact/html',
          methods: ['GET'],
          requestBody: 'buffered',
          fetch: (request) => handleDomeryArtifactHtml(config, request),
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.artifact-html');

      scoped.effect(() => {
        const dispose = scoped.connection.fetch.register({
          path: '/api/ai-html-dashboard/artifacts',
          methods: ['GET', 'DELETE'],
          requestBody: 'buffered',
          // 左侧「HTML 看板」面板读取/移除已生成的产物记录。
          fetch: (request) => handleDomeryArtifactsApi(config.tokenFile, request),
        });
        return () => { void dispose(); };
      }, 'ai-html-dashboard.artifacts-api');
    });
  }
}
