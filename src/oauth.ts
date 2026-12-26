/** 数据平台授权（授权码 + PKCE）登录流程。 */
import { createHash, randomBytes } from 'node:crypto';
import { DomeryApiError } from './api.ts';
import type { DomeryConfig } from './config.ts';
import type { DomeryOAuthStatus } from './fragment.ts';
import {
  readTokenCandidates,
  readTokenFile,
  writeTokenFile,
} from './token-store.ts';

const DEFAULT_CALLBACK_PATH = '/ai-html-dashboard/oauth/callback';
const ATTEMPT_TTL_MS = 10 * 60 * 1000;
const LOGIN_WAIT_MS = 5 * 1000;
/** token 服务端校验结果缓存时长：启动一次、插件页打开一次即可，不必每次轮询都打接口。 */
const VERIFY_TTL_MS = 60 * 1000;

type OAuthPageLocale = 'zh' | 'en';

const PAGE_TEXT: Record<OAuthPageLocale, {
  invalidRequestTitle: string;
  invalidRequestMessage: string;
  callbackNotFoundTitle: string;
  callbackNotFoundMessage: string;
  expiredTitle: string;
  expiredMessage: string;
  incompleteTitle: string;
  incompleteMessage: string;
  missingCodeTitle: string;
  missingCodeMessage: string;
  successTitle: string;
  successMessage: string;
  failedTitle: string;
  failedMessage: (reason: string) => string;
  returnLink: string;
  returnWebLink: string;
}> = {
  zh: {
    invalidRequestTitle: '授权请求无效',
    invalidRequestMessage: '请返回 DSH 重新发起授权。',
    callbackNotFoundTitle: '未找到授权回调',
    callbackNotFoundMessage: '请返回 DSH 重新发起授权。',
    expiredTitle: '授权请求已失效',
    expiredMessage: '可能是 DSH 重启过，或已经在 DSH 里重新发起了授权。请返回 DSH 重新点击登录。',
    incompleteTitle: '授权未完成',
    incompleteMessage: '授权被拒绝或失败，请返回 DSH 重新发起授权。',
    missingCodeTitle: '授权请求无效',
    missingCodeMessage: '回调缺少 code，请返回 DSH 重新发起授权。',
    successTitle: '授权成功',
    successMessage: '可以关闭此页面，并返回 DSH 继续使用。',
    failedTitle: '授权失败',
    failedMessage: (reason) => `授权失败，请返回 DSH 重试：${reason}`,
    returnLink: '返回 DSH 客户端',
    returnWebLink: '或在新标签页打开 DSH Web',
  },
  en: {
    invalidRequestTitle: 'Invalid authorization request',
    invalidRequestMessage: 'Return to DSH and start the authorization again.',
    callbackNotFoundTitle: 'Authorization callback not found',
    callbackNotFoundMessage: 'Return to DSH and start the authorization again.',
    expiredTitle: 'Authorization request expired',
    expiredMessage: 'DSH may have restarted, or a newer authorization was started. Return to DSH and start the authorization again.',
    incompleteTitle: 'Authorization not completed',
    incompleteMessage: 'Authorization was denied or failed. Return to DSH and start again.',
    missingCodeTitle: 'Invalid authorization request',
    missingCodeMessage: 'The callback is missing an authorization code. Return to DSH and start again.',
    successTitle: 'Authorization succeeded',
    successMessage: 'You can close this page and return to DSH.',
    failedTitle: 'Authorization failed',
    failedMessage: (reason) => `Authorization failed. Return to DSH and try again: ${reason}`,
    returnLink: 'Return to DSH app',
    returnWebLink: 'or open DSH Web in a new tab',
  },
};

function pageLocale(value: unknown): OAuthPageLocale {
  return typeof value === 'string' && value.toLowerCase().startsWith('en') ? 'en' : 'zh';
}

export interface OAuthCallbackRequest {
  method?: string;
  url?: string;
}

export interface OAuthCallbackResponse {
  writeHead(status: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
}

export interface OAuthLoginResult {
  status: DomeryOAuthStatus;
  authorizeUrl: string;
  redirectUri: string;
  message: string;
  detail?: string;
}

export interface OAuthPageState {
  signedIn: boolean;
  status: 'signed_in' | 'signed_out' | 'pending' | 'failed' | 'expired';
  authorizeUrl?: string;
  message?: string;
  detail?: string;
}

export interface DomeryOAuthOptions {
  getOrigin?: () => string | undefined;
  fetchImpl?: typeof fetch;
  /** 校验 token 是否仍可用；不传时只按 token 文件是否存在判断。 */
  verifyToken?: (token: string) => Promise<void>;
}

export interface DomeryOAuth {
  readonly callbackPath: string;
  startLogin(locale?: string): OAuthLoginResult;
  waitForLogin(timeoutMs?: number): Promise<OAuthLoginResult>;
  status(): Promise<OAuthPageState>;
  handleCallback(request: OAuthCallbackRequest, response: OAuthCallbackResponse): Promise<void>;
  dispose(): void;
}

type AttemptStatus = DomeryOAuthStatus | 'exchanging';

interface OAuthAttempt {
  state: string;
  verifier: string;
  redirectUri: string;
  authorizeUrl: string;
  createdAt: number;
  expiresAt: number;
  status: AttemptStatus;
  message: string;
  detail?: string;
  locale: OAuthPageLocale;
}

export function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function callbackPathOf(redirectUri: string): string {
  if (!redirectUri) return DEFAULT_CALLBACK_PATH;
  try {
    return new URL(redirectUri).pathname || DEFAULT_CALLBACK_PATH;
  } catch {
    return DEFAULT_CALLBACK_PATH;
  }
}

function originOf(getOrigin: (() => string | undefined) | undefined): string | undefined {
  if (!getOrigin) return undefined;
  try {
    const value = getOrigin();
    if (!value) return undefined;
    const url = new URL(value);
    if (!url.hostname || url.username || url.password) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

function buildAuthorizeUrl(
  config: DomeryConfig,
  redirectUri: string,
  state: string,
  challenge: string,
): string {
  const url = new URL(config.oauthAuthorizeUrl);
  url.searchParams.set('client_id', config.oauthClientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', config.oauthScope);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.href;
}

type PageTone = 'success' | 'error';

function htmlPage(
  title: string,
  message: string,
  returnUrl: string | undefined,
  returnLabel: string,
  tone: PageTone = 'error',
  webFallbackLabel?: string,
): string {
  const icon = tone === 'success' ? '✓' : '!';
  const accent = tone === 'success' ? '#16a34a' : '#dc2626';
  const accentSoft = tone === 'success' ? 'rgba(22,163,74,.12)' : 'rgba(220,38,38,.12)';
  // 优先唤起已打开的 DSH 桌面客户端，而不是再开一个 Web 标签页；
  // 浏览器版 DSH 没有注册 dsh scheme，因此保留一个 Web 链接作为兜底。
  const desktopLink = returnUrl
    ? `<a class="button" href="dsh://open">${escapeHtml(returnLabel)}</a>`
    : '';
  const webLink = returnUrl && webFallbackLabel
    ? `<p class="fallback"><a href="${escapeHtml(returnUrl)}">${escapeHtml(webFallbackLabel)}</a></p>`
    : '';
  const autoClose = tone === 'success'
    ? '<script>setTimeout(function(){try{window.close()}catch(e){}},1500)</script>'
    : '';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{
  margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
  padding:24px;background:#f6f7fb;color:#1f2329;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}
.card{
  width:100%;max-width:440px;background:#fff;border:1px solid #e8eaee;border-radius:16px;
  padding:28px 26px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,.06);
}
.badge{
  width:44px;height:44px;margin:0 auto 14px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  font-size:22px;font-weight:700;color:${accent};background:${accentSoft};
}
h1{margin:0 0 8px;font-size:17px;line-height:26px;font-weight:600}
p{margin:0;font-size:13px;line-height:21px;color:#5c6572}
.button{
  display:inline-block;margin-top:18px;padding:7px 16px;border-radius:999px;
  background:#1f2329;color:#fff;font-size:13px;line-height:20px;text-decoration:none;
}
.button:hover{opacity:.9}
.fallback{margin-top:10px}
.fallback a{color:#5c6572;font-size:12px;text-decoration:none;border-bottom:1px dashed currentColor}
.hint{margin-top:14px;font-size:12px;color:#8a929e}
@media (prefers-color-scheme: dark){
  body{background:#17181b;color:#eef0f3}
  .card{background:#1f2126;border-color:#2c2f36;box-shadow:none}
  p{color:#a7aeb9}
  .button{background:#eef0f3;color:#17181b}
  .fallback a{color:#a7aeb9}
  .hint{color:#8a929e}
}
</style>
</head>
<body>
<main class="card">
  <div class="badge" aria-hidden="true">${icon}</div>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(message)}</p>
  ${desktopLink}
  ${webLink}
  <div class="hint">DeepSeek Harness</div>
</main>
${autoClose}
</body>
</html>`;
}

export function createDomeryOAuth(
  config: DomeryConfig,
  options: DomeryOAuthOptions = {},
): DomeryOAuth {
  const fetchImpl = options.fetchImpl ?? fetch;
  const callbackPath = callbackPathOf(config.oauthRedirectUri.trim());
  let active: OAuthAttempt | undefined;
  let verification: {
    token: string;
    at: number;
    verdict: 'valid' | 'invalid' | 'unavailable';
    detail?: string;
  } | undefined;

  /**
   * 服务端校验 token，结果缓存 VERIFY_TTL_MS。
   * 鉴权失败判定为 invalid；网络/超时等判定为 unavailable，不能据此说用户没登录。
   */
  async function inspectToken(token: string): Promise<{
    verdict: 'valid' | 'invalid' | 'unavailable';
    detail?: string;
  }> {
    const verify = options.verifyToken;
    if (!verify) return { verdict: 'valid' };
    if (verification && verification.token === token && Date.now() - verification.at < VERIFY_TTL_MS) {
      return { verdict: verification.verdict, ...(verification.detail ? { detail: verification.detail } : {}) };
    }
    let next: typeof verification;
    try {
      await verify(token);
      next = { token, at: Date.now(), verdict: 'valid' };
    } catch (error) {
      const kind = error instanceof DomeryApiError ? error.kind : undefined;
      const detail = error instanceof DomeryApiError
        ? `${error.kind}: ${error.message}`
        : error instanceof Error ? error.message : String(error);
      next = {
        token,
        at: Date.now(),
        verdict: kind === 'auth' ? 'invalid' : 'unavailable',
        detail,
      };
    }
    verification = next;
    return { verdict: next.verdict, ...(next.detail ? { detail: next.detail } : {}) };
  }

  function resolveRedirectUri(): string {
    const explicit = config.oauthRedirectUri.trim();
    if (explicit) {
      let url: URL;
      try {
        url = new URL(explicit);
      } catch {
        throw new Error('oauthRedirectUri 不是合法的 URL');
      }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('oauthRedirectUri 必须是 http(s) URL，且不能包含用户名或密码');
      }
      const origin = originOf(options.getOrigin);
      if (origin && url.origin !== origin) {
        throw new Error('oauthRedirectUri 必须位于当前 DSH 地址下，回调才能由 DSH 接收');
      }
      return url.href;
    }
    const origin = originOf(options.getOrigin);
    if (!origin) {
      throw new Error('无法确定 DSH 回调地址，请在插件配置中设置 oauthRedirectUri');
    }
    return new URL(DEFAULT_CALLBACK_PATH, origin).href;
  }

  function currentResult(): OAuthLoginResult {
    if (!active) {
      return {
        status: 'none',
        authorizeUrl: '',
        redirectUri: '',
        message: '当前没有进行中的授权，请先调用 html_report_oauth_login。',
      };
    }
    if ((active.status === 'pending' || active.status === 'exchanging') && active.expiresAt <= Date.now()) {
      active.status = 'expired';
      active.message = '授权已过期，请重新调用 html_report_oauth_login。';
    }
    return {
      status: active.status === 'exchanging' ? 'pending' : active.status,
      authorizeUrl: active.authorizeUrl,
      redirectUri: active.redirectUri,
      message: active.message,
      ...(active.detail ? { detail: active.detail } : {}),
    };
  }

  async function exchangeCode(code: string, attempt: OAuthAttempt): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(new Error('request timeout')),
      config.requestTimeoutMs,
    );
    try {
      const form = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: attempt.redirectUri,
        client_id: config.oauthClientId,
        code_verifier: attempt.verifier,
      });
      const response = await fetchImpl(config.oauthTokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: form,
        signal: controller.signal,
      });
      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch {
        bodyText = '';
      }
      let payload: Record<string, unknown> | undefined;
      try {
        const parsed = bodyText ? JSON.parse(bodyText) : undefined;
        payload = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? parsed as Record<string, unknown>
          : undefined;
      } catch {
        payload = undefined;
      }
      const accessToken = typeof payload?.access_token === 'string' ? payload.access_token : '';
      if (!response.ok || !accessToken) {
        const details = [
          typeof payload?.error === 'string' ? payload.error : '',
          typeof payload?.error_description === 'string' ? payload.error_description : '',
          typeof payload?.message === 'string' ? payload.message : '',
          typeof payload?.traceId === 'string' ? `traceId=${payload.traceId}` : '',
        ].filter(Boolean).join(': ');
        throw new Error(details || `HTTP ${response.status}${bodyText ? ` ${bodyText.slice(0, 200)}` : ''}`);
      }
      return accessToken;
    } finally {
      clearTimeout(timeout);
    }
  }

  function sendHtml(
    response: OAuthCallbackResponse,
    status: number,
    title: string,
    message: string,
    returnUrl: string | undefined,
    returnLabel: string,
    tone: PageTone = 'error',
  ): void {
    response.writeHead(status, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    });
    response.end(htmlPage(
      title,
      message,
      returnUrl,
      returnLabel,
      tone,
      PAGE_TEXT[active?.locale ?? 'zh'].returnWebLink,
    ));
  }

  async function handleCallback(
    request: OAuthCallbackRequest,
    response: OAuthCallbackResponse,
  ): Promise<void> {
    const returnUrl = originOf(options.getOrigin);
    const text = PAGE_TEXT[active?.locale ?? 'zh'];
    if (request.method !== 'GET') {
      response.writeHead(405, {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      });
      response.end('Method Not Allowed');
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      sendHtml(response, 400, text.invalidRequestTitle, text.invalidRequestMessage, returnUrl, text.returnLink);
      return;
    }
    if (parsed.pathname !== callbackPath) {
      sendHtml(response, 404, text.callbackNotFoundTitle, text.callbackNotFoundMessage, returnUrl, text.returnLink);
      return;
    }
    const state = parsed.searchParams.get('state') ?? '';
    const code = parsed.searchParams.get('code') ?? '';
    const error = parsed.searchParams.get('error') ?? '';
    const errorDescription = parsed.searchParams.get('error_description') ?? error;
    if (!active || active.status !== 'pending' || state !== active.state || active.expiresAt <= Date.now()) {
      sendHtml(response, 400, text.expiredTitle, text.expiredMessage, returnUrl, text.returnLink);
      return;
    }
    if (error) {
      active.status = 'failed';
      active.detail = errorDescription || error;
      active.message = `授权失败：${active.detail}`;
      sendHtml(response, 200, text.incompleteTitle, text.incompleteMessage, returnUrl, text.returnLink);
      return;
    }
    if (!code) {
      active.status = 'failed';
      active.detail = 'missing authorization code';
      active.message = '授权失败：回调缺少 code';
      sendHtml(response, 400, text.missingCodeTitle, text.missingCodeMessage, returnUrl, text.returnLink);
      return;
    }
    active.status = 'exchanging';
    try {
      const accessToken = await exchangeCode(code, active);
      await writeTokenFile(config.tokenFile, accessToken);
      active.status = 'authorized';
      active.message = '授权成功，token 已保存。';
      sendHtml(response, 200, text.successTitle, text.successMessage, returnUrl, text.returnLink, 'success');
    } catch (errorValue) {
      const reason = errorValue instanceof Error ? errorValue.message : String(errorValue);
      active.status = 'failed';
      active.detail = reason;
      active.message = `授权失败：${reason}`;
      sendHtml(response, 200, text.failedTitle, text.failedMessage(reason), returnUrl, text.returnLink);
    }
  }

  return {
    callbackPath,
    startLogin(locale?: string): OAuthLoginResult {
      const redirectUri = resolveRedirectUri();
      const now = Date.now();
      const attemptLocale = pageLocale(locale);
      if (
        active
        && (active.status === 'pending' || active.status === 'exchanging')
        && active.expiresAt > now
        && active.redirectUri === redirectUri
      ) {
        active.locale = attemptLocale;
        return {
          status: 'pending',
          authorizeUrl: active.authorizeUrl,
          redirectUri: active.redirectUri,
          message: active.message,
        };
      }
      const verifier = randomBytes(64).toString('base64url');
      const state = randomBytes(24).toString('base64url');
      const authorizeUrl = buildAuthorizeUrl(
        config,
        redirectUri,
        state,
        codeChallenge(verifier),
      );
      active = {
        state,
        verifier,
        redirectUri,
        authorizeUrl,
        createdAt: now,
        expiresAt: now + ATTEMPT_TTL_MS,
        status: 'pending',
        message: '请在浏览器打开授权页面完成授权，然后返回 DSH。',
        locale: attemptLocale,
      };
      return {
        status: 'pending',
        authorizeUrl,
        redirectUri,
        message: active.message,
      };
    },
    async waitForLogin(timeoutMs = LOGIN_WAIT_MS): Promise<OAuthLoginResult> {
      const deadline = Date.now() + Math.max(0, timeoutMs);
      for (;;) {
        const result = currentResult();
        if (result.status !== 'pending') return result;
        const remaining = deadline - Date.now();
        if (remaining <= 0) return result;
        await new Promise<void>((done) => setTimeout(done, Math.min(250, remaining)));
      }
    },
    async status(): Promise<OAuthPageState> {
      const current = currentResult();
      const token = await readTokenFile(config.tokenFile);
      // token 文件是唯一事实来源：删掉/换掉 token 后即使本次进程里刚授权成功，也应视为未登录。
      const signedIn = token.length > 0;
      if (current.status === 'pending') {
        return {
          signedIn,
          status: 'pending',
          authorizeUrl: current.authorizeUrl,
          message: current.message,
          ...(current.detail ? { detail: current.detail } : {}),
        };
      }
      if (signedIn) {
        // 启动/打开插件页时校验一次 token 是否真的还能用；失效则按“需重新登录”返回。
        const verdict = await inspectToken(token);
        if (verdict.verdict === 'invalid') {
          // 其他同平台插件里可能有刚重新登录得到的新 token，优先复用它。
          const fallback = (await readTokenCandidates(config))
            .filter((candidate) => !candidate.primary);
          for (const candidate of fallback) {
            const fallbackVerdict = await inspectToken(candidate.token);
            if (fallbackVerdict.verdict === 'valid') {
              await writeTokenFile(config.tokenFile, candidate.token).catch(() => undefined);
              return { signedIn: true, status: 'signed_in' };
            }
          }
          return {
            signedIn: false,
            status: 'expired',
            message: '登录已失效，请重新登录。',
            ...(verdict.detail ? { detail: verdict.detail } : {}),
          };
        }
        return { signedIn: true, status: 'signed_in' };
      }
      for (const candidate of await readTokenCandidates(config)) {
        const verdict = await inspectToken(candidate.token);
        if (verdict.verdict === 'valid') {
          await writeTokenFile(config.tokenFile, candidate.token).catch(() => undefined);
          return { signedIn: true, status: 'signed_in' };
        }
      }
      if (current.status === 'failed' || current.status === 'expired') {
        return {
          signedIn: false,
          status: current.status,
          message: current.message,
          ...(current.detail ? { detail: current.detail } : {}),
        };
      }
      return { signedIn: false, status: 'signed_out' };
    },
    handleCallback,
    dispose(): void {
      active = undefined;
    },
  };
}
