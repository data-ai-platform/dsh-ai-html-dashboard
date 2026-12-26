import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeChallenge, createDomeryOAuth } from '../src/oauth.ts';
import { handleDomeryOAuthApi } from '../src/oauth-api.ts';
import { DomeryApiError } from '../src/api.ts';

function testConfig(dir) {
  return {
    oauthAuthorizeUrl: 'https://auth.test/connect/authorize',
    oauthTokenUrl: 'https://auth.test/oauth/token',
    oauthClientId: 'deepseek-harness',
    oauthScope: 'skills',
    oauthRedirectUri: '',
    tokenFile: join(dir, 'token'),
    requestTimeoutMs: 1000,
  };
}

function fakeResponse() {
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers = {}) {
      this.status = status;
      this.headers = headers;
    },
    end(body = '') {
      this.body = body;
    },
  };
}

test('PKCE S256: RFC 7636 测试向量', () => {
  assert.equal(
    codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('OAuth2: 状态检查在主 token 失效时复用其他插件的有效 token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'domery-oauth-fallback-test-'));
  try {
    const sibling = join(dir, 'sibling-token');
    const config = { ...testConfig(dir), tokenFallbackFiles: [sibling] };
    await writeFile(config.tokenFile, 'expired-token');
    await writeFile(sibling, 'fresh-token');
    const checked = [];
    const oauth = createDomeryOAuth(config, {
      verifyToken: async (token) => {
        checked.push(token);
        if (token === 'expired-token') {
          throw new DomeryApiError('auth', 'code=131202, message=Authentication token is invalid or expired');
        }
      },
    });
    const pageState = await oauth.status();
    assert.equal(pageState.signedIn, true);
    assert.equal(pageState.status, 'signed_in');
    assert.deepEqual(checked, ['expired-token', 'fresh-token']);
    assert.equal((await readFile(config.tokenFile, 'utf8')).trim(), 'fresh-token');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('OAuth2: 授权链接、回调换 token、落盘与等待结果', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'domery-oauth-test-'));
  try {
    const config = testConfig(dir);
    const requests = [];
    const oauth = createDomeryOAuth(config, {
      getOrigin: () => 'http://127.0.0.1:63164',
      fetchImpl: async (url, init) => {
        requests.push({ url, init });
        return new Response(JSON.stringify({
          access_token: 'domery_sk_oauth_test',
          token_type: 'Bearer',
          expires_in: 3600,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
    const start = oauth.startLogin();
    assert.equal(start.status, 'pending');
    assert.equal(start.redirectUri, 'http://127.0.0.1:63164/ai-html-dashboard/oauth/callback');
    const authorizeUrl = new URL(start.authorizeUrl);
    assert.equal(authorizeUrl.origin + authorizeUrl.pathname, 'https://auth.test/connect/authorize');
    assert.equal(authorizeUrl.searchParams.get('client_id'), 'deepseek-harness');
    assert.equal(authorizeUrl.searchParams.get('redirect_uri'), start.redirectUri);
    assert.equal(authorizeUrl.searchParams.get('response_type'), 'code');
    assert.equal(authorizeUrl.searchParams.get('scope'), 'skills');
    assert.equal(authorizeUrl.searchParams.get('code_challenge_method'), 'S256');
    const state = authorizeUrl.searchParams.get('state');
    const challenge = authorizeUrl.searchParams.get('code_challenge');
    assert.ok(state);
    assert.ok(challenge);
    assert.equal(oauth.startLogin().authorizeUrl, start.authorizeUrl);

    const response = fakeResponse();
    await oauth.handleCallback({
      method: 'GET',
      url: `/ai-html-dashboard/oauth/callback?code=code-1&state=${encodeURIComponent(state)}`,
    }, response);
    assert.equal(response.status, 200);
    assert.match(response.body, /授权成功/);
    // 优先唤起桌面客户端，同时保留 Web 兜底链接。
    assert.match(response.body, /href="dsh:\/\/open"/);
    assert.match(response.body, /返回 DSH 客户端/);
    assert.match(response.body, /http:\/\/127\.0\.0\.1:63164/);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://auth.test/oauth/token');
    assert.equal(requests[0].init.method, 'POST');
    assert.equal(requests[0].init.headers['Content-Type'], 'application/x-www-form-urlencoded');
    const form = new URLSearchParams(String(requests[0].init.body));
    assert.equal(form.get('grant_type'), 'authorization_code');
    assert.equal(form.get('code'), 'code-1');
    assert.equal(form.get('redirect_uri'), start.redirectUri);
    assert.equal(form.get('client_id'), 'deepseek-harness');
    assert.equal(codeChallenge(form.get('code_verifier')), challenge);

    assert.equal(await readFile(config.tokenFile, 'utf8'), 'domery_sk_oauth_test');
    assert.equal((await stat(config.tokenFile)).mode & 0o777, 0o600);
    assert.equal((await oauth.waitForLogin(10)).status, 'authorized');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('OAuth2: state 不匹配不触发换 token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'domery-oauth-test-'));
  try {
    const config = testConfig(dir);
    let calls = 0;
    const oauth = createDomeryOAuth(config, {
      getOrigin: () => 'http://127.0.0.1:63164',
      fetchImpl: async () => {
        calls += 1;
        return new Response('{}', { status: 200 });
      },
    });
    const start = oauth.startLogin();
    assert.equal(start.status, 'pending');
    const response = fakeResponse();
    await oauth.handleCallback({
      method: 'GET',
      url: '/ai-html-dashboard/oauth/callback?code=code-1&state=wrong',
    }, response);
    assert.equal(response.status, 400);
    assert.match(response.body, /授权请求已失效/);
    assert.equal(calls, 0);
    assert.equal((await oauth.waitForLogin(0)).status, 'pending');
    await assert.rejects(() => readFile(config.tokenFile, 'utf8'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('OAuth2: token 端点错误返回失败并保留 traceId', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'domery-oauth-test-'));
  try {
    const config = testConfig(dir);
    const oauth = createDomeryOAuth(config, {
      getOrigin: () => 'http://127.0.0.1:63164',
      fetchImpl: async () => new Response(JSON.stringify({
        code: 401,
        message: 'Login credential is missing',
        traceId: 'trace-oauth-1',
      }), { status: 401, headers: { 'content-type': 'application/json' } }),
    });
    const start = oauth.startLogin();
    const state = new URL(start.authorizeUrl).searchParams.get('state');
    const response = fakeResponse();
    await oauth.handleCallback({
      method: 'GET',
      url: `/ai-html-dashboard/oauth/callback?code=code-1&state=${encodeURIComponent(state)}`,
    }, response);
    assert.equal(response.status, 200);
    assert.match(response.body, /Login credential is missing/);
    assert.match(response.body, /trace-oauth-1/);
    const failed = await oauth.waitForLogin(10);
    assert.equal(failed.status, 'failed');
    assert.match(failed.detail ?? '', /Login credential is missing/);
    const pageState = await oauth.status();
    assert.equal(pageState.status, 'failed');
    assert.match(pageState.detail ?? '', /Login credential is missing/);
    await assert.rejects(() => readFile(config.tokenFile, 'utf8'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('OAuth2: 插件页登录接口返回状态与授权链接', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'domery-oauth-page-test-'));
  try {
    const config = testConfig(dir);
    const oauth = createDomeryOAuth(config, {
      getOrigin: () => 'http://127.0.0.1:63164',
      fetchImpl: async () => new Response(JSON.stringify({
        access_token: 'domery_sk_page_test',
        token_type: 'Bearer',
      }), { status: 200, headers: { 'content-type': 'application/json' } }),
    });
    const call = async (action, contentType = 'application/json', extra = {}) => handleDomeryOAuthApi(
      oauth,
      new Request('http://localhost/api/ai-html-dashboard/oauth/login', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: JSON.stringify({ action, ...extra }),
      }),
    );

    const initial = await call('check');
    assert.equal(initial.status, 200);
    assert.deepEqual(await initial.json(), { signedIn: false, status: 'signed_out' });

    const started = await call('start', 'application/json', { locale: 'en' });
    assert.equal(started.status, 200);
    const startedBody = await started.json();
    assert.equal(startedBody.signedIn, false);
    assert.equal(startedBody.status, 'pending');
    assert.ok(startedBody.authorizeUrl);
    assert.equal('redirectUri' in startedBody, false);

    const state = new URL(startedBody.authorizeUrl).searchParams.get('state');
    const callbackResponse = fakeResponse();
    await oauth.handleCallback({
      method: 'GET',
      url: `/ai-html-dashboard/oauth/callback?code=code-page&state=${encodeURIComponent(state)}`,
    }, callbackResponse);
    assert.equal(callbackResponse.status, 200);
    assert.match(callbackResponse.body, /Authorization succeeded/);

    const signedIn = await call('check');
    assert.deepEqual(await signedIn.json(), { signedIn: true, status: 'signed_in' });

    oauth.dispose();
    const persisted = await call('check');
    assert.deepEqual(await persisted.json(), { signedIn: true, status: 'signed_in' });

    const invalidRequest = await call('check', 'text/plain');
    assert.equal(invalidRequest.status, 415);
    assert.equal((await invalidRequest.json()).error, 'invalid_request');
    const invalidAction = await call('unknown');
    assert.equal(invalidAction.status, 400);
    assert.equal((await invalidAction.json()).error, 'invalid_action');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
