import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDomeryOAuth } from '../src/oauth.ts';
import { createDomeryTokenVerifier } from '../src/account.ts';
import { DomeryApiError } from '../src/api.ts';

const dir = await mkdtemp(join(tmpdir(), 'domery-account-test-'));

function testConfig(name) {
  return {
    apiUrl: 'https://api.test/skills',
    oauthAuthorizeUrl: 'https://auth.test/connect/authorize',
    oauthTokenUrl: 'https://auth.test/oauth/token',
    oauthClientId: 'deepseek-harness',
    oauthScope: 'skills',
    oauthRedirectUri: '',
    tokenFile: join(dir, name),
    requestTimeoutMs: 1000,
  };
}

async function oauthWith(name, content, verifyToken) {
  const config = testConfig(name);
  if (content !== undefined) await writeFile(config.tokenFile, content);
  const oauth = createDomeryOAuth(config, {
    getOrigin: () => 'http://127.0.0.1:63164',
    ...(verifyToken ? { verifyToken } : {}),
  });
  return oauth;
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

test('没有 token 文件时是未登录，且不会调用校验', async () => {
  let calls = 0;
  const oauth = await oauthWith('missing-token', undefined, async () => {
    calls += 1;
  });
  const state = await oauth.status();
  assert.equal(state.status, 'signed_out');
  assert.equal(state.signedIn, false);
  assert.equal(calls, 0);
});

test('token 有效时是已登录', async () => {
  let calls = 0;
  const oauth = await oauthWith('token-valid', 'good-token\n', async (token) => {
    calls += 1;
    assert.equal(token, 'good-token');
  });
  const state = await oauth.status();
  assert.equal(state.status, 'signed_in');
  assert.equal(state.signedIn, true);
  assert.equal(calls, 1);
});

test('token 失效（鉴权失败）时按需重新登录返回，并带原因', async () => {
  const oauth = await oauthWith('token-expired', 'stale-token', async () => {
    throw new DomeryApiError('auth', 'HTTP 401', 401);
  });
  const state = await oauth.status();
  assert.equal(state.signedIn, false);
  assert.equal(state.status, 'expired');
  assert.match(state.detail, /HTTP 401/);
});

test('网络错误不误判成未登录', async () => {
  const oauth = await oauthWith('token-offline', 'token', async () => {
    throw new DomeryApiError('network', 'offline');
  });
  const state = await oauth.status();
  assert.equal(state.status, 'signed_in');
  assert.equal(state.signedIn, true);
});

test('本次进程刚授权成功，但 token 文件被删掉后即为未登录', async () => {
  const config = testConfig('token-authorized');
  const oauth = createDomeryOAuth(config, {
    getOrigin: () => 'http://127.0.0.1:63164',
    fetchImpl: async () => new Response(
      JSON.stringify({ access_token: 'domery_sk_test', token_type: 'Bearer' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ),
  });
  const start = oauth.startLogin();
  const state = new URL(start.authorizeUrl).searchParams.get('state');
  await oauth.handleCallback(
    { method: 'GET', url: `${oauth.callbackPath}?state=${state}&code=abc` },
    fakeResponse(),
  );
  const signed = await oauth.status();
  assert.equal(signed.status, 'signed_in');

  await rm(config.tokenFile);
  const after = await oauth.status();
  assert.equal(after.signedIn, false);
  assert.equal(after.status, 'signed_out');
});

test('业务错误说明鉴权已通过，仍算已登录', async () => {
  const oauth = await oauthWith('token-business', 'token', async () => {
    throw new DomeryApiError('business', 'code=1001');
  });
  const state = await oauth.status();
  assert.equal(state.status, 'signed_in');
});

test('校验结果在缓存窗口内复用，不重复请求', async () => {
  let calls = 0;
  const oauth = await oauthWith('token-cache', 'token', async () => {
    calls += 1;
  });
  await oauth.status();
  await oauth.status();
  await oauth.status();
  assert.equal(calls, 1);
});

test('token 变化后重新校验', async () => {
  let calls = 0;
  const config = testConfig('token-rotate');
  await writeFile(config.tokenFile, 'first');
  const oauth = createDomeryOAuth(config, {
    getOrigin: () => 'http://127.0.0.1:63164',
    verifyToken: async () => {
      calls += 1;
    },
  });
  await oauth.status();
  await writeFile(config.tokenFile, 'second');
  await oauth.status();
  assert.equal(calls, 2);
});

test('默认校验器用轻量只读接口和 Bearer token 校验登录', async () => {
  const config = testConfig('token-verifier');
  const verifier = createDomeryTokenVerifier(config);
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ code: 0, data: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await verifier('secret-token');
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://api.test/skills');
  assert.equal(seen[0].headers.Authorization, 'Bearer secret-token');
  assert.deepEqual(seen[0].body, { action: 'repo_list', params: {} });
});
