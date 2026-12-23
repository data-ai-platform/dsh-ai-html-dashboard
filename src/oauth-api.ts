import type { DomeryOAuth } from './oauth.ts';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/** 插件首页调用：发起授权或查询当前登录状态。 */
export async function handleDomeryOAuthApi(
  oauth: DomeryOAuth,
  request: Request,
): Promise<Response> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return jsonResponse(415, {
      error: 'invalid_request',
      message: '请从 DSH 插件页发起登录。',
    });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }
  const action = body !== null && typeof body === 'object'
    ? (body as { action?: unknown }).action
    : undefined;
  const locale = body !== null && typeof body === 'object'
    ? (body as { locale?: unknown }).locale
    : undefined;
  if (action !== 'start' && action !== 'check') {
    return jsonResponse(400, {
      error: 'invalid_action',
      message: '无效的登录操作。',
    });
  }
  try {
    if (action === 'start') oauth.startLogin(typeof locale === 'string' ? locale : undefined);
    return jsonResponse(200, await oauth.status());
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return jsonResponse(502, {
      error: 'start_failed',
      message: '无法发起登录，请稍后重试。',
      detail,
    });
  }
}
