import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  handleDomeryArtifactHtml,
  handleDomeryArtifactPreviewApi,
} from '../src/artifact-preview.ts';

const dir = await mkdtemp(join(tmpdir(), 'domery-preview-test-'));
const tokenFile = join(dir, 'token');
await writeFile(tokenFile, 'test-token');

const config = {
  apiUrl: 'https://example.test/api',
  fileUploadUrl: 'https://example.test/file_upload',
  oauthAuthorizeUrl: 'https://example.test/connect/authorize',
  oauthTokenUrl: 'https://example.test/oauth/token',
  oauthClientId: 'deepseek-harness',
  oauthScope: 'skills',
  oauthRedirectUri: '',
  tokenPageUrl: 'https://domery.ai/skills-token',
  knowledgeUrl: 'https://domery.ai/knowledge',
  platformUrlPrefix: 'https://domery.ai/ai-chat?conversation=',
  tokenFile,
  pollIntervalMs: 5,
  maxWaitMs: 500,
  requestTimeoutMs: 1000,
  fileUploadTimeoutMs: 5000,
  repoPreviewLimit: 20,
  workspaceFilePreviewLimit: 30,
  datasourceRegisterTimeoutMs: 180000,
};

const FILES = [
  { name: 'report.html', type: 'file', isLeaf: true, fileUrl: 'https://files.test/report.html' },
  { name: 'deck.pptx', type: 'file', isLeaf: true, fileUrl: 'https://files.test/deck.pptx' },
];

function fakeServer(bodies = {}) {
  return async (url) => {
    const target = String(url);
    if (target === 'https://example.test/api') {
      return new Response(JSON.stringify({ code: 0, data: FILES }), {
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

function postRequest(body, contentType = 'application/json') {
  return new Request('http://127.0.0.1:63164/api/ai-html-dashboard/artifact/preview', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: JSON.stringify(body),
  });
}

test.beforeEach(() => {
  globalThis.fetch = fakeServer({
    'https://files.test/report.html': { body: '<html><body>报告</body></html>', type: 'text/html' },
    'https://files.test/deck.pptx': { body: new Uint8Array([80, 75, 3, 4]), type: 'application/octet-stream' },
  });
});

test.after(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('artifact preview: HTML 产物返回 html 模式，页面由同源路由提供', async () => {
  const response = await handleDomeryArtifactPreviewApi(
    config,
    () => undefined,
    postRequest({ conversationId: 'conv-1', fileName: 'report.html', artifactType: 'html' }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { mode: 'html' });

  const html = await handleDomeryArtifactHtml(
    config,
    new Request('http://127.0.0.1:63164/api/ai-html-dashboard/artifact/html?conversationId=conv-1&fileName=report.html'),
  );
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(await html.text(), /报告/);
});

test('artifact preview: PPT 用 officeKit 渲染成每页图片并缓存', async () => {
  let rendered = 0;
  const requests = [];
  const officeKit = {
    async renderImages(request) {
      rendered += 1;
      requests.push(request);
      assert.ok(request.maxPixels <= 16777216, 'maxPixels 不能超过 Host 上限');
      assert.ok(request.maxDimension <= 2048, 'maxDimension 不能超过 Host 上限');
      const { bytes } = await request.source.read(new AbortController().signal, 1024);
      assert.equal(bytes.byteLength, 4);
      return {
        images: [{ png: new Uint8Array([137, 80, 78, 71]), width: 1280, height: 720, page: 1 }],
        pageCount: 1,
        dpi: 96,
        renderer: 'libreoffice',
      };
    },
  };
  const args = { conversationId: 'conv-2', fileName: 'deck.pptx', artifactType: 'ppt' };
  const first = await handleDomeryArtifactPreviewApi(config, () => officeKit, postRequest(args));
  const payload = await first.json();
  assert.equal(payload.mode, 'slides');
  assert.equal(payload.pageCount, 1);
  assert.equal(payload.slides.length, 1);
  assert.match(payload.slides[0], /^data:image\/png;base64,/);
  assert.equal(requests[0].maxPixels, 16777216);
  assert.equal(requests[0].dpi, 96);

  const second = await handleDomeryArtifactPreviewApi(config, () => officeKit, postRequest(args));
  const cached = await second.json();
  assert.equal(cached.cached, true);
  assert.equal(rendered, 1);
});

test('artifact preview: 没有 officeKit 时返回 unavailable，参数缺失返回 400', async () => {
  const unavailable = await handleDomeryArtifactPreviewApi(
    config,
    () => undefined,
    postRequest({ conversationId: 'conv-3', fileName: 'deck.pptx', artifactType: 'ppt' }),
  );
  assert.deepEqual(await unavailable.json(), { mode: 'unavailable' });

  const invalid = await handleDomeryArtifactPreviewApi(
    config,
    () => undefined,
    postRequest({ conversationId: '', fileName: '', artifactType: 'ppt' }),
  );
  assert.equal(invalid.status, 400);

  const wrongContentType = await handleDomeryArtifactPreviewApi(
    config,
    () => undefined,
    postRequest({ conversationId: 'c', fileName: 'f', artifactType: 'ppt' }, 'text/plain'),
  );
  assert.equal(wrongContentType.status, 415);
});

test('artifact preview: 页数过多时降级 DPI 重试', async () => {
  const attempts = [];
  const officeKit = {
    async renderImages(request) {
      attempts.push(request.dpi);
      if (attempts.length === 1) throw new Error('Selected pages exceed maxImages');
      return {
        images: [{ png: new Uint8Array([1, 2, 3]), width: 960, height: 540, page: 1 }],
        pageCount: 30,
        dpi: request.dpi,
      };
    },
  };
  const response = await handleDomeryArtifactPreviewApi(
    config,
    () => officeKit,
    postRequest({ conversationId: 'conv-4', fileName: 'deck.pptx', artifactType: 'ppt' }),
  );
  const payload = await response.json();
  assert.equal(payload.mode, 'slides');
  assert.deepEqual(attempts, [96, 72]);
});
