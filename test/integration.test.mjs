import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, name, inject, Config } from '../lib/index.js';

const config = {
  apiUrl: 'https://example.test/api',
  oauthAuthorizeUrl: 'https://example.test/connect/authorize',
  oauthTokenUrl: 'https://example.test/oauth/token',
  oauthClientId: 'deepseek-harness',
  oauthScope: 'skills',
  oauthRedirectUri: 'http://127.0.0.1:63164/ai-html-dashboard/oauth/callback',
  tokenPageUrl: 'https://domery.ai/skills-token',
  platformUrlPrefix: 'https://domery.ai/ai-chat?conversation=',
  tokenFile: '/tmp/domery-integration/token',
  pollIntervalMs: 5,
  maxWaitMs: 500,
  requestTimeoutMs: 1000,
};

function fakeContext() {
  const state = { tools: [], providers: [], sections: [] };
  const ctx = {
    effect: (fn) => fn(),
    tools: {
      register: (def) => {
        state.tools.push(def);
        return () => undefined;
      },
    },
    skills: {
      registerProvider: (factory) => {
        state.providers.push(factory());
        return () => undefined;
      },
    },
    systemPrompt: {
      section: (section) => {
        state.sections.push(section);
        return () => undefined;
      },
    },
  };
  return { ctx, state };
}

test('Config schema 解析默认值，只保留 HTML 生成流程需要的配置', () => {
  const parsed = Config({});
  assert.equal(parsed.apiUrl, 'https://domery.ai/external/abi_shakespeare/openapi/open/skills');
  assert.equal(parsed.tokenFile, '~/.dsh/ai-html-dashboard/token');
  assert.equal(parsed.pollIntervalMs, 5000);
  assert.equal(parsed.maxWaitMs, 1800000);
  assert.equal(parsed.requestTimeoutMs, 30000);
  assert.equal(parsed.oauthAuthorizeUrl, 'https://domery.ai/connect/authorize');
  assert.equal(
    parsed.oauthTokenUrl,
    'https://domery.ai/external/abi_shakespeare/oauth/token',
  );
  assert.equal(parsed.oauthClientId, 'deepseek-harness');
  assert.equal(parsed.oauthScope, 'skills');
  assert.equal(parsed.oauthRedirectUri, '');
  for (const removed of [
    'fileUploadUrl',
    'fileUploadTimeoutMs',
    'knowledgeUrl',
    'repoPreviewLimit',
    'workspaceFilePreviewLimit',
    'datasourceRegisterTimeoutMs',
  ]) {
    assert.equal(removed in parsed, false, `${removed} 不应再出现在配置里`);
  }
});

test('apply: 6 工具 + 1 SkillProvider + 1 系统提示段落，全部围绕 HTML 生成', async () => {
  assert.equal(name, 'ai-html-dashboard');
  assert.deepEqual(inject, ['tools', 'skills', 'systemPrompt']);
  const { ctx, state } = fakeContext();
  apply(ctx, config);

  assert.deepEqual(state.tools.map((t) => t.name).sort(), [
    'html_dashboard_fetch_artifact', 'html_dashboard_generate', 'html_dashboard_oauth_login', 'html_dashboard_oauth_login_wait', 'html_dashboard_poll', 'html_dashboard_set_token',
  ]);
  for (const tool of state.tools) {
    assert.equal(typeof tool.execute, 'function');
    assert.equal(typeof tool.output.presentationMeta, 'function');
    assert.equal(tool.output.schema.properties.text.type, 'string');
  }

  assert.equal(state.sections.length, 1);
  assert.equal(state.sections[0].name, 'tool:domery-html');
  assert.equal(state.sections[0].order, 117);
  const prompt = state.sections[0].text;
  assert.match(prompt, /^## HTML 看板\n/);
  assert.doesNotMatch(prompt, /HTML 看板（数据平台）/);
  assert.match(prompt, /html_dashboard_generate/);
  assert.match(prompt, /html_dashboard_poll/);
  assert.match(prompt, /html_dashboard_fetch_artifact/);
  assert.match(prompt, /artifact_type="html"/);
  assert.match(prompt, /html_dashboard_oauth_login/);
  assert.match(prompt, /data-report-html/);
  for (const removed of [
    'list_repos', 'make_ppt', 'make_illustration_report', 'workspace_files', 'US Equity', 'data-analysis',
  ]) {
    assert.doesNotMatch(prompt, new RegExp(removed), `提示词不应再包含 ${removed}`);
  }

  assert.equal(state.providers.length, 1);
  const provider = state.providers[0];
  assert.equal(provider.name, 'ai-html-dashboard');
  const candidates = await provider.list({});
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].name, 'data-report-html');
  assert.equal(candidates[0].source, 'bundled');
  const skill = await provider.get(candidates[0], {});
  assert.match(skill.content, /html_dashboard_set_token/);
  assert.match(skill.content, /html_dashboard_poll/);
  assert.match(skill.content, /html_dashboard_oauth_login/);
  assert.match(skill.content, /html_dashboard_generate/);
  assert.match(skill.content, /html_dashboard_fetch_artifact/);
  assert.match(skill.content, /skills-token/);
  for (const removed of [
    'list_repos', 'make_ppt', 'make_illustration_report', 'workspace_files',
  ]) {
    assert.doesNotMatch(skill.content, new RegExp(removed), `技能说明不应再指导 ${removed}`);
  }
});

function fakeContextWithWebServices() {
  const state = {
    tools: [],
    providers: [],
    sections: [],
    requestListeners: [],
    routes: [],
    fetchRoutes: [],
  };
  const webServer = {
    register: (route) => {
      state.routes.push(route);
      return () => undefined;
    },
    getOrigin: () => 'http://127.0.0.1:63164',
  };
  const webContext = {
    effect: (fn) => { fn(); },
    on: (_event, listener) => {
      state.requestListeners.push(listener);
      return () => undefined;
    },
    webServer,
  };
  const connectionContext = {
    effect: (fn) => { fn(); },
    connection: {
      fetch: {
        register: (route) => {
          state.fetchRoutes.push(route);
          return async () => undefined;
        },
      },
    },
  };
  const ctx = {
    effect: (fn) => { fn(); },
    get: (name) => {
      if (name === 'webApp') return { getAdvertisedUrl: () => 'http://127.0.0.1:63164' };
      if (name === 'webServer') return webServer;
      return undefined;
    },
    inject: (deps, callback) => {
      if (deps.includes('webServer')) callback(webContext);
      if (deps.includes('connection')) callback(connectionContext);
    },
    tools: {
      register: (def) => {
        state.tools.push(def);
        return () => undefined;
      },
    },
    skills: {
      registerProvider: (factory) => {
        state.providers.push(factory());
        return () => undefined;
      },
    },
    systemPrompt: {
      section: (section) => {
        state.sections.push(section);
        return () => undefined;
      },
    },
  };
  return { ctx, state };
}

test('OAuth 回调在 WebServer 路由认证前被拦截，允许跨站跳转；只注册 HTML 预览路由', async () => {
  const { ctx, state } = fakeContextWithWebServices();
  apply(ctx, config);

  assert.ok(state.routes.some((route) => route.path === '/ai-html-dashboard/oauth/callback'));
  const callbackRoute = state.routes.find((route) => route.path === '/ai-html-dashboard/oauth/callback');
  assert.equal(callbackRoute.auth, 'anonymous');
  assert.ok(state.fetchRoutes.some((route) => route.path === '/api/ai-html-dashboard/oauth/login'));
  assert.ok(state.fetchRoutes.some((route) => route.path === '/api/ai-html-dashboard/locale'));
  assert.ok(state.fetchRoutes.some((route) => route.path === '/api/ai-html-dashboard/artifact/html'));
  assert.ok(state.fetchRoutes.some((route) => route.path === '/api/ai-html-dashboard/artifacts'));
  assert.equal(
    state.fetchRoutes.some((route) => route.path === '/api/ai-html-dashboard/artifact/preview'),
    false,
    'PPT 预览接口不应再注册',
  );
  assert.equal(state.requestListeners.length > 0, true);
  const listener = state.requestListeners[0];

  const response = {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(status, headers = {}) {
      this.statusCode = status;
      this.headers = headers;
    },
    end(body = '') {
      this.body = body;
    },
  };
  let nextCalled = false;
  await listener({
    headers: { host: '127.0.0.1:63164', 'sec-fetch-site': 'cross-site' },
    url: '/ai-html-dashboard/oauth/callback?code=probe&state=probe',
    method: 'GET',
  }, response, async () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 400);
  assert.match(response.body, /授权请求已失效/);

  nextCalled = false;
  await listener({
    headers: { host: '127.0.0.1:63164', 'sec-fetch-site': 'cross-site' },
    url: '/other/path',
    method: 'GET',
  }, {
    writeHead() {},
    end() {},
  }, async () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  nextCalled = false;
  await listener({
    headers: { host: 'evil.test' },
    url: '/ai-html-dashboard/oauth/callback?code=probe&state=probe',
    method: 'GET',
  }, {
    writeHead() {},
    end() {},
  }, async () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('风格路由：POST /api/ai-html-dashboard/style 校验并保存当前报告风格', async () => {
  const { ctx, state } = fakeContextWithWebServices();
  apply(ctx, config);
  const styleRoute = state.fetchRoutes.find((route) => route.path === '/api/ai-html-dashboard/style');
  assert.ok(styleRoute);
  assert.deepEqual(styleRoute.methods, ['POST']);

  const post = (body) => styleRoute.fetch(new Request('http://127.0.0.1:63164/api/ai-html-dashboard/style', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

  const ok = await post({ style: 'styleCyberpunk' });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { style: 'styleCyberpunk' });

  const cleared = await post({ style: '' });
  assert.deepEqual(await cleared.json(), { style: '' });

  const invalid = await post({ style: 'style-unknown' });
  assert.deepEqual(await invalid.json(), { style: '' });
});
