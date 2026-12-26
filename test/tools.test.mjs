import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { domeryTools } from '../src/tools.ts';
import { artifactsFileFor, readStoredArtifacts } from '../src/artifacts-store.ts';

const dir = await mkdtemp(join(tmpdir(), 'domery-dsh-test-'));
const tokenFile = join(dir, 'token');
const config = {
  apiUrl: 'https://example.test/api',
  oauthAuthorizeUrl: 'https://example.test/connect/authorize',
  oauthTokenUrl: 'https://example.test/oauth/token',
  oauthClientId: 'deepseek-harness',
  oauthScope: 'skills',
  oauthRedirectUri: 'http://127.0.0.1:63164/ai-html-dashboard/oauth/callback',
  tokenPageUrl: 'https://domery.ai/skills-token',
  platformUrlPrefix: 'https://domery.ai/ai-chat?conversation=',
  tokenFile,
  pollIntervalMs: 5,
  maxWaitMs: 500,
  requestTimeoutMs: 1000,
};

const tools = Object.fromEntries(domeryTools(config).map((tool) => [tool.name, tool]));
const exec = () => ({ signal: new AbortController().signal });

let fakeFetch;
globalThis.fetch = (...args) => fakeFetch(...args);
function respond(body, status = 200) {
  return async (_url, init) => {
    globalThis.__lastRequest = init?.body ? JSON.parse(init.body) : undefined;
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
}
function metaOf(tool, args, value) {
  return tool.output.presentationMeta(args, value);
}

after(async () => { await rm(dir, { recursive: true, force: true }); });

test('工具清单、输出契约与 pending 卡片：只保留 HTML 生成相关工具', () => {
  assert.deepEqual(Object.keys(tools).sort(), [
    'html_report_fetch_artifact', 'html_report_generate', 'html_report_oauth_login', 'html_report_oauth_login_wait', 'html_report_poll', 'html_report_set_token',
  ]);
  for (const removed of [
    'ask', 'list_repos', 'make_ppt', 'make_illustration_report', 'workspace_files',
  ]) {
    assert.equal(tools[removed], undefined, `${removed} 不应再注册`);
  }
  const sampleArgs = {
    html_report_set_token: { token: 't' },
    html_report_oauth_login: {},
    html_report_oauth_login_wait: {},
    html_report_generate: { conclusion: 'x' },
    html_report_poll: { conversation_id: 'c' },
    html_report_fetch_artifact: { conversation_id: 'c', conclusion: 'x', artifact_type: 'html' },
  };
  for (const tool of Object.values(tools)) {
    assert.equal(tool.output.schema.type, 'object');
    assert.equal(tool.output.schema.additionalProperties, false);
    assert.ok(tool.output.schema.properties.text);
    assert.ok(tool.output.schema.properties.payload);
    assert.equal(tool.presentCall(sampleArgs[tool.name]).card, 'generic');
  }
  assert.deepEqual(tools.html_report_fetch_artifact.parameters.properties.artifact_type.enum, ['html']);
  assert.equal('repo_ids' in tools.html_report_generate.parameters.properties, false);
  assert.equal('item_ids' in tools.html_report_generate.parameters.properties, false);
  assert.equal(tools.html_report_set_token.presentCall(sampleArgs.html_report_set_token).title, '保存 Token');
  assert.equal(tools.html_report_oauth_login.presentCall(sampleArgs.html_report_oauth_login).title, '授权登录');
  assert.equal(tools.html_report_generate.presentCall(sampleArgs.html_report_generate).title, '发起 HTML 生成');
  assert.equal(tools.html_report_poll.presentCall(sampleArgs.html_report_poll).title, '等待 HTML 生成结果');
  assert.equal(tools.html_report_fetch_artifact.presentCall(sampleArgs.html_report_fetch_artifact).title, '获取 HTML 产物');
});

test('无 token 时给出取 token 引导', async () => {
  fakeFetch = respond({ code: 0, data: {} });
  const args = { conclusion: '结论' };
  const value = await tools.html_report_generate.execute(args, exec());
  assert.match(value.text, /skills-token/);
  const meta = metaOf(tools.html_report_generate, args, value);
  assert.equal(meta.kind, 'domery-token');
  assert.equal(meta.hasToken, false);
  assert.equal(tools.html_report_generate.output.render(args, value)[0].text, value.text);
});

test('html_report_set_token 落盘、权限 600、不回显 token，并提示下一步用 html_report_generate', async () => {
  const args = { token: 'SECRET-TOKEN-abcdef' };
  const value = await tools.html_report_set_token.execute(args, exec());
  assert.equal((await readFile(tokenFile, 'utf8')).trim(), 'SECRET-TOKEN-abcdef');
  assert.equal((await stat(tokenFile)).mode & 0o777, 0o600);
  assert.ok(!value.text.includes('SECRET-TOKEN'));
  assert.match(value.text, /html_report_generate/);
  assert.equal(metaOf(tools.html_report_set_token, args, value).hasToken, true);
});

test('html_report_oauth_login：未开始时 wait 返回 none，login 返回授权链接', async () => {
  const waitNone = await tools.html_report_oauth_login_wait.execute({}, exec());
  const waitNoneMeta = metaOf(tools.html_report_oauth_login_wait, {}, waitNone);
  assert.equal(waitNoneMeta.kind, 'domery-oauth');
  assert.equal(waitNoneMeta.status, 'none');

  const login = await tools.html_report_oauth_login.execute({}, exec());
  const loginMeta = metaOf(tools.html_report_oauth_login, {}, login);
  assert.equal(loginMeta.kind, 'domery-oauth');
  assert.equal(loginMeta.source, 'ai-html-dashboard');
  assert.equal(loginMeta.status, 'pending');
  const url = new URL(loginMeta.authorizeUrl);
  assert.equal(url.origin + url.pathname, 'https://example.test/connect/authorize');
  assert.equal(url.searchParams.get('client_id'), 'deepseek-harness');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:63164/ai-html-dashboard/oauth/callback');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'skills');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('state'));
  assert.ok(url.searchParams.get('code_challenge'));
  assert.match(login.text, /html_report_oauth_login_wait/);
  assert.equal(
    login.text,
    '已生成授权链接。请在下方卡片中点击「打开授权页面」完成授权，完成后调用 html_report_oauth_login_wait 检查登录结果。',
  );
  assert.doesNotMatch(login.text, /redirect_uri|127\.0\.0\.1:63164/);
  assert.equal('redirectUri' in loginMeta, false);
});

test('html_report_generate：追加 HTML 指令，支持在原分析会话继续，不再传知识库上下文', async () => {
  await writeFile(tokenFile, 'test-token');
  let request;
  fakeFetch = async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-html', message_id: 'msg-html' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const args = {
    conclusion: '2025 年销售增长 12%',
    conversation_id: 'conv-src',
    repo_ids: ['repo-1'],
    item_ids: ['item-1'],
  };
  const value = await tools.html_report_generate.execute(args, exec());
  assert.equal(request.action, 'new');
  assert.equal(request.params.model_id, '20210');
  assert.equal(request.params.thinking_enabled, false);
  assert.equal(request.params.conversation_id, 'conv-src');
  assert.equal('repo_info' in request.params, false);
  assert.equal(
    request.params.content,
    '2025 年销售增长 12%\n\n请使用这个结论生成html，并将产物的详细路径写到结论中',
  );
  const meta = metaOf(tools.html_report_generate, args, value);
  assert.equal(meta.kind, 'domery-artifact-request');
  assert.equal(meta.artifactType, 'html');
  assert.equal(meta.conversationId, 'conv-html');
  assert.equal(meta.messageId, 'msg-html');
  assert.equal(meta.followup, true);
  assert.match(value.text, /message_id=msg-html/);
  assert.match(value.text, /html_report_poll/);
  assert.match(value.text, /html_report_fetch_artifact/);
  assert.match(value.text, /artifact_type="html"/);
});

test('html_report_generate：不传会话也能发起，重复调用不重复追加指令', async () => {
  await writeFile(tokenFile, 'test-token');
  let request;
  fakeFetch = async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-new', message_id: 'msg-new' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const args = { conclusion: '结论' };
  const value = await tools.html_report_generate.execute(args, exec());
  assert.equal(request.params.conversation_id, undefined);
  assert.equal('repo_info' in request.params, false);
  assert.equal(
    request.params.content,
    '结论\n\n请使用这个结论生成html，并将产物的详细路径写到结论中',
  );
  const meta = metaOf(tools.html_report_generate, args, value);
  assert.equal(meta.kind, 'domery-artifact-request');
  assert.equal(meta.artifactType, 'html');
  assert.equal(meta.followup, false);

  const instructed = '已有结论\n\n请使用这个结论生成html，并将产物的详细路径写到结论中';
  await tools.html_report_generate.execute({ conclusion: instructed }, exec());
  assert.equal(request.params.content, instructed);
});

test('html_report_generate：主 token 失效时复用同账号其他插件的有效 token，并回写主 token', async () => {
  const primary = join(dir, 'tools-expired-token');
  const sibling = join(dir, 'tools-fresh-token');
  await writeFile(primary, 'expired-tool-token');
  await writeFile(sibling, 'fresh-tool-token');
  const fallbackTools = Object.fromEntries(
    domeryTools({
      ...config,
      tokenFile: primary,
      tokenFallbackFiles: [sibling],
    }).map((tool) => [tool.name, tool]),
  );
  const seen = [];
  fakeFetch = async (_url, init) => {
    const auth = String(init?.headers?.Authorization ?? '');
    seen.push(auth);
    if (auth === 'Bearer expired-tool-token') {
      return new Response(JSON.stringify({
        code: 131202,
        message: 'Authentication token is invalid or expired',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    assert.equal(auth, 'Bearer fresh-tool-token');
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-fallback', message_id: 'msg-fallback' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const value = await fallbackTools.html_report_generate.execute({ conclusion: '结论' }, exec());
  assert.match(value.text, /conversation_id=conv-fallback/);
  assert.deepEqual(seen, ['Bearer expired-tool-token', 'Bearer fresh-tool-token']);
  assert.equal((await readFile(primary, 'utf8')).trim(), 'fresh-tool-token');
});

test('html_report_generate：英文界面下使用英文指令、描述与提示', async () => {
  await writeFile(tokenFile, 'test-token');
  let locale = 'en';
  const enTools = Object.fromEntries(
    domeryTools(config, undefined, { getLocale: () => locale }).map((tool) => [tool.name, tool]),
  );
  let request;
  fakeFetch = async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-en', message_id: 'msg-en' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const value = await enTools.html_report_generate.execute({ conclusion: 'Growth 28%' }, exec());
  assert.equal(request.params.model_id, '20210');
  assert.equal(request.params.thinking_enabled, false);
  assert.equal(
    request.params.content,
    'Growth 28%\n\nPlease generate an HTML page from this conclusion and write the artifact path into the conclusion.',
  );
  assert.match(enTools.html_report_generate.description, /Start HTML generation/);
  assert.match(value.text, /Call html_report_poll/);
  assert.doesNotMatch(value.text, /请调用 html_report_poll/);
});

test('html_report_poll：等待 HTML 生成完成并返回 Markdown 结论', async () => {
  await writeFile(tokenFile, 'test-token');
  let pollCount = 0;
  fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.action, 'list');
    assert.deepEqual(body.params, { conversation_id: 'conv-1', only_summary: true });
    pollCount += 1;
    const data = pollCount < 2
      ? [{ status: 1, content: '生成中' }]
      : [{ status: 0, content: '#数据看板结论\n| GMV | ¥1,000 |' }];
    return new Response(JSON.stringify({ code: 0, data }), { headers: { 'content-type': 'application/json' } });
  };
  const pollArgs = { conversation_id: 'conv-1' };
  const polled = await tools.html_report_poll.execute(pollArgs, exec());
  assert.match(polled.text, /#数据看板结论/);
  assert.match(polled.text, /ai-chat\?conversation=conv-1/);
  const meta = metaOf(tools.html_report_poll, pollArgs, polled);
  assert.equal(meta.kind, 'domery-poll');
  assert.equal(meta.status, 'complete');
  assert.equal(meta.attempts, 2);
  assert.equal(meta.content, '#数据看板结论\n| GMV | ¥1,000 |');
  await assert.rejects(() => tools.html_report_poll.execute({ conversation_id: '  ' }, exec()), /conversation_id 是必填参数/);
});

test('html_report_fetch_artifact：只按结论定位 HTML 产物，返回数据平台查看链接且不下载', async () => {
  await writeFile(tokenFile, 'test-token');
  const files = [
    { name: '旧报告.pptx', type: 'file', isLeaf: true, fileUrl: 'https://files.test/old.pptx' },
    { name: 'report.html', type: 'file', isLeaf: true, fileUrl: 'https://files.test/report.html' },
    { name: 'illustrated_report.html', type: 'file', isLeaf: true, fileUrl: 'https://files.test/illustrated.html' },
    { name: 'screenshot.png', type: 'file', isLeaf: true, fileUrl: 'https://files.test/screenshot.png' },
  ];
  for (const [conclusion, expected] of [
    ['**产物路径**：`/mnt/workspace/report.html`', 'report.html'],
    ['主产物：`/mnt/workspace/illustrated_report.html`\n截图：`/mnt/workspace/screenshot.png`', 'illustrated_report.html'],
  ]) {
    const calls = [];
    fakeFetch = async (url, init) => {
      const target = String(url);
      const action = init?.body ? JSON.parse(init.body).action : '';
      if (action) calls.push({ url: target, action });
      if (target.endsWith('.html')) {
        return new Response(
          `<!doctype html><html><head><title>${expected === 'report.html' ? '季度经营分析看板' : '插画报告'}</title></head><body>ok</body></html>`,
          { status: 200, headers: { 'content-type': 'text/html' } },
        );
      }
      return new Response(JSON.stringify({ code: 0, data: files }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const args = {
      conversation_id: 'conv-artifact',
      conclusion,
      artifact_type: 'html',
    };
    const value = await tools.html_report_fetch_artifact.execute(args, exec());
    const meta = metaOf(tools.html_report_fetch_artifact, args, value);
    assert.equal(meta.kind, 'domery-artifact');
    assert.equal(meta.source, 'ai-html-dashboard');
    assert.equal(meta.artifactType, 'html');
    assert.equal(meta.fileName, expected);
    assert.equal(meta.platformUrl, 'https://domery.ai/ai-chat?conversation=conv-artifact');
    assert.equal('fileUrl' in meta, false);
    assert.equal('localPath' in meta, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'workspace_files');
    assert.doesNotMatch(value.text, /files\.test/);
    assert.doesNotMatch(value.text, /请调用 present/);
    assert.match(value.text, /数据平台/);
  }
  // 成功定位的产物会登记到左侧「数据看板」面板的数据源里。
  const stored = await readStoredArtifacts(artifactsFileFor(tokenFile));
  assert.ok(stored.some((item) => item.conversationId === 'conv-artifact' && item.fileName === 'report.html'));
  assert.equal(
    stored.find((item) => item.fileName === 'report.html' && item.conversationId === 'conv-artifact').title,
    '季度经营分析看板',
    '报告名应取 HTML 的 <title>',
  );
  assert.equal(
    stored.find((item) => item.fileName === 'illustrated_report.html').title,
    '插画报告',
  );
});

test('html_report_fetch_artifact：未找到 HTML 或传入非 html 类型时返回错误', async () => {
  await writeFile(tokenFile, 'test-token');
  fakeFetch = respond({
    code: 0,
    data: [{ name: 'screenshot.png', type: 'file', isLeaf: true, fileUrl: 'https://files.test/screenshot.png' }],
  });
  const args = {
    conversation_id: 'conv-artifact',
    conclusion: '产物：`/mnt/workspace/screenshot.png`',
    artifact_type: 'html',
  };
  const value = await tools.html_report_fetch_artifact.execute(args, exec());
  const meta = metaOf(tools.html_report_fetch_artifact, args, value);
  assert.equal(meta.kind, 'domery-error');
  assert.match(value.text, /无法在会话产物中定位 HTML 产物/);

  await assert.rejects(
    () => tools.html_report_fetch_artifact.execute({ ...args, artifact_type: 'ppt' }, exec()),
    /artifact_type.*html/,
  );
  await assert.rejects(
    () => tools.html_report_fetch_artifact.execute({ ...args, conclusion: '  ' }, exec()),
    /conclusion 是必填参数/,
  );
});

test('401 返回结构化鉴权错误；参数错误抛异常', async () => {
  await writeFile(tokenFile, 'test-token');
  fakeFetch = respond({ message: 'unauthorized' }, 401);
  const args = { conclusion: '结论' };
  const value = await tools.html_report_generate.execute(args, exec());
  assert.match(value.text, /skills-token/);
  const meta = metaOf(tools.html_report_generate, args, value);
  assert.equal(meta.kind, 'domery-error');
  assert.equal(meta.errorKind, 'auth');
  await assert.rejects(() => tools.html_report_generate.execute({ conclusion: '  ' }, exec()), /conclusion 是必填参数/);
});

test('报告风格：styles 列表与 normalizeReportStyle', async () => {
  const { REPORT_STYLES, normalizeReportStyle, reportStyleLabel } = await import('../src/styles.ts');
  assert.deepEqual(REPORT_STYLES.map((s) => s.id), [
    'styleTechBlue', 'styleAcademicReport', 'styleBlackGoldBusiness', 'styleDataDashboard',
    'styleComic', 'styleIvoryBusiness', 'styleCyberpunk',
  ]);
  assert.deepEqual(REPORT_STYLES.map((s) => s.label), [
    'Tech Blue', 'Academic Report', 'Black Gold Business', 'Data Dashboard',
    'Comic', 'Ivory Business', 'Cyberpunk',
  ]);
  assert.equal(normalizeReportStyle('styleTechBlue'), 'styleTechBlue');
  assert.equal(normalizeReportStyle('styleCyberpunk'), 'styleCyberpunk');
  assert.equal(normalizeReportStyle('unknown'), '');
  assert.equal(normalizeReportStyle(''), '');
  assert.equal(normalizeReportStyle(undefined), '');
  assert.equal(reportStyleLabel('styleTechBlue'), 'Tech Blue');
  assert.equal(reportStyleLabel('styleTechBlue', 'zh'), '科技蓝风');
  assert.equal(reportStyleLabel('styleCyberpunk', 'zh'), '赛博朋克风');
  assert.equal(reportStyleLabel('styleDataDashboard', 'en'), 'Data Dashboard');
  assert.deepEqual(REPORT_STYLES.map((s) => s.labelZh), [
    '科技蓝风', '学术报告风', '黑金商务风', '数据看板风',
    '漫画风', '象牙白商务风', '赛博朋克风',
  ]);
});

test('html_report_generate：把选中的报告风格拼进指令，默认不拼', async () => {
  await writeFile(tokenFile, 'test-token');
  let style = '';
  const styled = Object.fromEntries(
    domeryTools(config, undefined, { getLocale: () => 'zh', getStyle: () => style }).map((tool) => [tool.name, tool]),
  );
  let request;
  fakeFetch = async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-style', message_id: 'msg-style' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  // 默认风格：不追加风格指令
  await styled.html_report_generate.execute({ conclusion: '结论' }, exec());
  assert.equal(
    request.params.content,
    '结论\n\n请使用这个结论生成html，并将产物的详细路径写到结论中',
  );

  style = 'styleTechBlue';
  const value = await styled.html_report_generate.execute({ conclusion: '结论' }, exec());
  assert.equal(
    request.params.content,
    '结论\n\n请使用这个结论生成html，并将产物的详细路径写到结论中\n\n请使用「科技蓝风」生成数据看板。',
  );
  assert.match(value.text, /报告样式：科技蓝风。/);
  assert.doesNotMatch(value.text, /styleTechBlue/);

  style = 'styleCyberpunk';
  await styled.html_report_generate.execute({ conclusion: '结论\n\n请使用这个结论生成html，并将产物的详细路径写到结论中' }, exec());
  assert.equal(
    request.params.content,
    '结论\n\n请使用这个结论生成html，并将产物的详细路径写到结论中\n\n请使用「赛博朋克风」生成数据看板。',
  );

  // 英文界面：风格指令为英文
  const enTools = Object.fromEntries(
    domeryTools(config, undefined, { getLocale: () => 'en', getStyle: () => 'styleDataDashboard' }).map((tool) => [tool.name, tool]),
  );
  const enValue = await enTools.html_report_generate.execute({ conclusion: 'Growth 28%' }, exec());
  assert.equal(
    request.params.content,
    'Growth 28%\n\nPlease generate an HTML page from this conclusion and write the artifact path into the conclusion.\n\nPlease use the "Data Dashboard" style for the HTML dashboard.',
  );
  assert.match(enValue.text, /Report style: Data Dashboard\./);
});
