import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleDomeryArtifactHtml } from '../src/artifact-preview.ts';

const dir = await mkdtemp(join(tmpdir(), 'domery-preview-test-'));
const tokenFile = join(dir, 'token');
await writeFile(tokenFile, 'test-token');

const config = {
  apiUrl: 'https://example.test/api',
  oauthAuthorizeUrl: 'https://example.test/connect/authorize',
  oauthTokenUrl: 'https://example.test/oauth/token',
  oauthClientId: 'deepseek-harness',
  oauthScope: 'skills',
  oauthRedirectUri: '',
  tokenPageUrl: 'https://domery.ai/skills-token',
  platformUrlPrefix: 'https://domery.ai/ai-chat?conversation=',
  tokenFile,
  tokenFallbackFiles: [],
  pollIntervalMs: 5,
  maxWaitMs: 500,
  requestTimeoutMs: 1000,
};

const FILES = [
  { name: 'report.html', type: 'file', isLeaf: true, fileUrl: 'https://files.test/report.html' },
  { name: 'deck.pptx', type: 'file', isLeaf: true, fileUrl: 'https://files.test/deck.pptx' },
];

function fakeServer(bodies = {}, files = FILES) {
  return async (url) => {
    const target = String(url);
    if (target === 'https://example.test/api') {
      return new Response(JSON.stringify({ code: 0, data: files }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (bodies[target]) {
      return new Response(bodies[target].body, {
        status: 200,
        headers: { 'content-type': bodies[target].type },
      });
    }
    throw new Error(`unexpected fetch: ${target}`);
  };
}

function htmlRequest(conversationId = 'conv-1', fileName = 'report.html') {
  return new Request(
    `http://127.0.0.1:63164/api/ai-html-dashboard/artifact/html?conversationId=${encodeURIComponent(conversationId)}&fileName=${encodeURIComponent(fileName)}`,
  );
}

let fileFetches = 0;
test.beforeEach(() => {
  fileFetches = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://files.test/report.html') fileFetches += 1;
    return fakeServer({
      'https://files.test/report.html': { body: '<html><body>报告</body></html>', type: 'text/html' },
      'https://files.test/deck.pptx': { body: new Uint8Array([80, 75, 3, 4]), type: 'application/octet-stream' },
    })(url, init);
  };
});

test.after(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('HTML 预览：从数据平台取回 HTML 原文，按同源路由返回并缓存', async () => {
  const first = await handleDomeryArtifactHtml(config, htmlRequest());
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(await first.text(), /报告/);
  assert.equal(fileFetches, 1);

  const second = await handleDomeryArtifactHtml(config, htmlRequest());
  assert.equal(second.status, 200);
  assert.match(await second.text(), /报告/);
  assert.equal(fileFetches, 1, '同一会话和文件应命中缓存');
});

test('HTML 预览：probe 先确认登录与产物可用，随后的 iframe 请求直接命中缓存', async () => {
  const probe = await handleDomeryArtifactHtml(config, new Request(
    'http://127.0.0.1:63164/api/ai-html-dashboard/artifact/html'
      + '?conversationId=conv-probe&fileName=report.html&probe=1',
  ));
  assert.equal(probe.status, 200);
  assert.deepEqual(await probe.json(), { ok: true });
  assert.equal(fileFetches, 1);

  const frame = await handleDomeryArtifactHtml(config, htmlRequest('conv-probe', 'report.html'));
  assert.equal(frame.status, 200);
  assert.match(await frame.text(), /报告/);
  assert.equal(fileFetches, 1, 'iframe 应直接命中 probe 预热的缓存');
});

test('HTML 预览：只接受 HTML 文件，缺参数返回 400', async () => {
  const ppt = await handleDomeryArtifactHtml(config, htmlRequest('conv-2', 'deck.pptx'));
  assert.equal(ppt.status, 400);
  assert.match(await ppt.text(), /只能预览 HTML 产物/);

  const missing = await handleDomeryArtifactHtml(config, new Request(
    'http://127.0.0.1:63164/api/ai-html-dashboard/artifact/html',
  ));
  assert.equal(missing.status, 400);

  const nonexistent = await handleDomeryArtifactHtml(config, htmlRequest('conv-3', 'missing.html'));
  assert.equal(nonexistent.status, 502);
  assert.match(await nonexistent.text(), /没有找到 HTML 产物/);
});

test('HTML 预览：没有登录时返回 401 鉴权错误，供前端展示登录入口', async () => {
  const missingToken = join(dir, 'missing-token');
  const response = await handleDomeryArtifactHtml(
    { ...config, tokenFile: missingToken },
    htmlRequest('conv-4', 'report.html'),
  );
  assert.equal(response.status, 401);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  const body = await response.json();
  assert.equal(body.error, 'auth_required');
  assert.match(body.message, /重新登录/);
});

test('HTML 预览：数据平台或文件请求失败时返回可读错误', async () => {
  globalThis.fetch = async () => new Response('bad gateway', { status: 502 });
  const response = await handleDomeryArtifactHtml(config, htmlRequest('conv-5', 'report.html'));
  assert.equal(response.status, 502);
  assert.match(await response.text(), /HTTP 502/);
});

test('HTML 预览：主 token 过期时复用同账号其他插件的有效 token，并回写主 token', async () => {
  const primary = join(dir, 'primary-expired-token');
  const sibling = join(dir, 'sibling-fresh-token');
  await writeFile(primary, 'expired-token');
  await writeFile(sibling, 'fresh-token');
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target === 'https://example.test/api') {
      const auth = String(init?.headers?.Authorization ?? '');
      seen.push(auth);
      if (auth === 'Bearer expired-token') {
        return new Response(JSON.stringify({
          code: 131202,
          message: 'Authentication token is invalid or expired',
          traceId: 'trace-preview',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      assert.equal(auth, 'Bearer fresh-token');
      return new Response(JSON.stringify({ code: 0, data: FILES }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (target === 'https://files.test/report.html') {
      return new Response('<html><body>报告</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }
    throw new Error(`unexpected fetch: ${target}`);
  };

  const response = await handleDomeryArtifactHtml(
    { ...config, tokenFile: primary, tokenFallbackFiles: [sibling] },
    htmlRequest('conv-6', 'report.html'),
  );
  assert.equal(response.status, 200);
  assert.match(await response.text(), /报告/);
  assert.deepEqual(seen, ['Bearer expired-token', 'Bearer fresh-token']);
  assert.equal((await readFile(primary, 'utf8')).trim(), 'fresh-token');
});

test('HTML 预览：所有 token 都过期时返回 401 auth_expired', async () => {
  const primary = join(dir, 'all-expired-primary');
  const sibling = join(dir, 'all-expired-sibling');
  await writeFile(primary, 'expired-one');
  await writeFile(sibling, 'expired-two');
  globalThis.fetch = async () => new Response(JSON.stringify({
    code: 131202,
    message: 'Authentication token is invalid or expired',
  }), { status: 200, headers: { 'content-type': 'application/json' } });

  const response = await handleDomeryArtifactHtml(
    { ...config, tokenFile: primary, tokenFallbackFiles: [sibling] },
    htmlRequest('conv-7', 'report.html'),
  );
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.equal(body.error, 'auth_expired');
});
