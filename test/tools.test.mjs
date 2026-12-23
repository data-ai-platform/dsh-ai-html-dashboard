import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { domeryTools } from '../src/tools.ts';

const dir = await mkdtemp(join(tmpdir(), 'domery-dsh-test-'));
const tokenFile = join(dir, 'token');
const config = {
  apiUrl: 'https://example.test/api',
  fileUploadUrl: 'https://example.test/file_upload',
  oauthAuthorizeUrl: 'https://example.test/connect/authorize',
  oauthTokenUrl: 'https://example.test/oauth/token',
  oauthClientId: 'deepseek-harness',
  oauthScope: 'skills',
  oauthRedirectUri: 'http://127.0.0.1:63164/domery/oauth/callback',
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

const tools = Object.fromEntries(domeryTools(config).map((tool) => [tool.name, tool]));
const exec = () => ({ signal: new AbortController().signal });
const REPOS = {
  code: 0,
  data: {
    user: [{ repo_id: 'repo-1', name: '销售数据', items: [{ item_id: 'item-1', name: '订单表' }] }],
    shared: [],
    market: [
      { repo_id: 'repo-m1', name: '行业基准', items: [{ item_id: 'item-m1', name: '行业大盘' }] },
      { repo_id: 'repo-m2', name: '宏观指标' },
    ],
  },
};

let fakeFetch;
globalThis.fetch = (...args) => fakeFetch(...args);
function respond(body, status = 200) {
  return async (_url, init) => {
    globalThis.__lastRequest = init ? JSON.parse(init.body) : undefined;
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

test('工具清单、输出契约与 pending 卡片', () => {
  assert.deepEqual(Object.keys(tools).sort(), [
    'ask', 'fetch_artifact', 'list_repos',
    'make_html', 'make_illustration_report', 'make_ppt',
    'oauth_login', 'oauth_login_wait', 'poll', 'set_token', 'workspace_files',
  ]);
  const sampleArgs = {
    set_token: { token: 't' },
    oauth_login: {},
    oauth_login_wait: {},
    list_repos: {},
    ask: { question: 'x' },
    make_ppt: { conclusion: 'x', conversation_id: 'c' },
    make_html: { conclusion: 'x' },
    make_illustration_report: { conclusion: 'x' },
    poll: { conversation_id: 'c' },
    fetch_artifact: { conversation_id: 'c', conclusion: 'x', artifact_type: 'ppt' },
    workspace_files: { conversation_id: 'c' },
  };
  for (const tool of Object.values(tools)) {
    assert.equal(tool.output.schema.type, 'object');
    assert.equal(tool.output.schema.additionalProperties, false);
    assert.ok(tool.output.schema.properties.text);
    assert.ok(tool.output.schema.properties.payload);
    assert.equal(tool.presentCall(sampleArgs[tool.name]).card, 'generic');
  }
});

test('无 token 时给出取 token 引导', async () => {
  fakeFetch = respond(REPOS);
  const args = {};
  const value = await tools.list_repos.execute(args, exec());
  assert.match(value.text, /skills-token/);
  assert.equal(metaOf(tools.list_repos, args, value).kind, 'domery-token');
  assert.equal(metaOf(tools.list_repos, args, value).hasToken, false);
  assert.equal(tools.list_repos.output.render(args, value)[0].text, value.text);
});

test('set_token 落盘、权限 600、不回显 token', async () => {
  const args = { token: 'SECRET-TOKEN-abcdef' };
  const value = await tools.set_token.execute(args, exec());
  assert.equal((await readFile(tokenFile, 'utf8')).trim(), 'SECRET-TOKEN-abcdef');
  assert.equal((await stat(tokenFile)).mode & 0o777, 0o600);
  assert.ok(!value.text.includes('SECRET-TOKEN'));
  assert.equal(metaOf(tools.set_token, args, value).hasToken, true);
});

test('oauth_login：未开始时 wait 返回 none，login 返回授权链接', async () => {
  const waitNone = await tools.oauth_login_wait.execute({}, exec());
  const waitNoneMeta = metaOf(tools.oauth_login_wait, {}, waitNone);
  assert.equal(waitNoneMeta.kind, 'domery-oauth');
  assert.equal(waitNoneMeta.status, 'none');

  const login = await tools.oauth_login.execute({}, exec());
  const loginMeta = metaOf(tools.oauth_login, {}, login);
  assert.equal(loginMeta.kind, 'domery-oauth');
  assert.equal(loginMeta.status, 'pending');
  const url = new URL(loginMeta.authorizeUrl);
  assert.equal(url.origin + url.pathname, 'https://example.test/connect/authorize');
  assert.equal(url.searchParams.get('client_id'), 'deepseek-harness');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:63164/domery/oauth/callback');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'skills');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('state'));
  assert.ok(url.searchParams.get('code_challenge'));
  assert.match(login.text, /oauth_login_wait/);
  assert.doesNotMatch(login.text, /redirect_uri|127\.0\.0\.1:63164/);
  assert.equal('redirectUri' in loginMeta, false);
});

test('list_repos → ask → poll 全链路（假 fetch）', async () => {
  fakeFetch = respond(REPOS);
  const listArgs = { keyword: '销售' };
  const list = await tools.list_repos.execute(listArgs, exec());
  assert.match(list.text, /\[repo-1\] 销售数据/);
  assert.match(list.text, /item-1:订单表/);
  assert.equal(metaOf(tools.list_repos, listArgs, list).kind, 'domery-repos');
  assert.equal(globalThis.__lastRequest.action, 'repo_list');

  fakeFetch = respond({ code: 0, data: { conversation_id: 'conv-1' } });
  const askArgs = {
    question: '上个月 GMV 是多少',
    repo_ids: ['repo-1'],
    item_ids: ['item-1'],
  };
  const asked = await tools.ask.execute(askArgs, exec());
  assert.match(asked.text, /conv-1/);
  assert.match(asked.text, /ai-chat\?conversation=conv-1/);
  assert.equal(metaOf(tools.ask, askArgs, asked).kind, 'domery-ask');
  assert.equal(globalThis.__lastRequest.action, 'new');
  assert.deepEqual(globalThis.__lastRequest.params.repo_info, [
    { type: 'table_repo', values: ['repo-1'] },
    { type: 'table_knowledge', values: ['item-1'] },
  ]);

  let pollCount = 0;
  fakeFetch = async () => {
    pollCount += 1;
    const data = pollCount < 2
      ? [{ status: 1, content: '分析中' }]
      : [{ status: 0, content: '# 结论\n| GMV | ¥1,000 |' }];
    return new Response(JSON.stringify({ code: 0, data }), { headers: { 'content-type': 'application/json' } });
  };
  const pollArgs = { conversation_id: 'conv-1' };
  const polled = await tools.poll.execute(pollArgs, exec());
  assert.match(polled.text, /# 结论/);
  const meta = metaOf(tools.poll, pollArgs, polled);
  assert.equal(meta.kind, 'domery-poll');
  assert.equal(meta.status, 'complete');
  assert.equal(meta.attempts, 2);
  assert.equal(meta.content, '# 结论\n| GMV | ¥1,000 |');
});

test('make_ppt: 在原分析会话追问，追加固定指令并返回 message_id', async () => {
  await writeFile(tokenFile, 'test-token');
  let request;
  fakeFetch = async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-ppt', message_id: 'msg-ppt' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const args = { conclusion: '2025 年销售增长 12%', conversation_id: 'conv-src' };
  const value = await tools.make_ppt.execute(args, exec());
  assert.equal(request.action, 'new');
  assert.equal(request.params.conversation_id, 'conv-src');
  assert.equal('repo_info' in request.params, false);
  assert.equal(
    request.params.content,
    '2025 年销售增长 12%\n\n请使用这个结论生成ppt，并将产物的详细路径写到结论中',
  );
  const meta = metaOf(tools.make_ppt, args, value);
  assert.equal(meta.kind, 'domery-artifact-request');
  assert.equal(meta.artifactType, 'ppt');
  assert.equal(meta.conversationId, 'conv-ppt');
  assert.equal(meta.messageId, 'msg-ppt');
  assert.equal(meta.followup, true);
  assert.match(value.text, /message_id=msg-ppt/);
  assert.match(value.text, /poll/);
  assert.match(value.text, /fetch_artifact/);
  assert.match(value.text, /artifact_type="ppt"/);
});

test('make_ppt: 不传上下文也能发起；传 repo_ids 时带 repo_info', async () => {
  await writeFile(tokenFile, 'test-token');
  let request;
  fakeFetch = async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-new', message_id: 'msg-new' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const args = { conclusion: '结论', repo_ids: ['repo-1'], item_ids: ['item-1'] };
  const value = await tools.make_ppt.execute(args, exec());
  assert.equal(request.params.conversation_id, undefined);
  assert.deepEqual(request.params.repo_info, [
    { type: 'table_repo', values: ['repo-1'] },
    { type: 'table_knowledge', values: ['item-1'] },
  ]);
  const meta = metaOf(tools.make_ppt, args, value);
  assert.equal(meta.kind, 'domery-artifact-request');
  assert.equal(meta.artifactType, 'ppt');
  assert.equal(meta.followup, false);

  let soloRequest;
  fakeFetch = async (_url, init) => {
    soloRequest = JSON.parse(init.body);
    return new Response(JSON.stringify({
      code: 0,
      data: { conversation_id: 'conv-solo', message_id: 'msg-solo' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const soloArgs = { conclusion: '只有结论' };
  const solo = await tools.make_ppt.execute(soloArgs, exec());
  assert.equal(soloRequest.params.conversation_id, undefined);
  assert.equal('repo_info' in soloRequest.params, false);
  assert.equal(
    soloRequest.params.content,
    '只有结论\n\n请使用这个结论生成ppt，并将产物的详细路径写到结论中',
  );
  const soloMeta = metaOf(tools.make_ppt, soloArgs, solo);
  assert.equal(soloMeta.kind, 'domery-artifact-request');
  assert.equal(soloMeta.artifactType, 'ppt');
});

test('make_html / make_illustration_report: 追加对应指令并返回 artifact_type', async () => {
  await writeFile(tokenFile, 'test-token');
  const cases = [
    {
      toolName: 'make_html',
      artifactType: 'html',
      instruction: '请使用这个结论生成html，并将产物的详细路径写到结论中',
    },
    {
      toolName: 'make_illustration_report',
      artifactType: 'illustration',
      instruction: '请使用这个结论生成插画报告（使用画图工具），并将产物的详细路径写到结论中',
    },
  ];
  for (const item of cases) {
    let request;
    fakeFetch = async (_url, init) => {
      request = JSON.parse(init.body);
      return new Response(JSON.stringify({
        code: 0,
        data: {
          conversation_id: `conv-${item.artifactType}`,
          message_id: `msg-${item.artifactType}`,
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const args = { conclusion: '结论正文' };
    const value = await tools[item.toolName].execute(args, exec());
    assert.equal(request.action, 'new');
    assert.equal(
      request.params.content,
      `结论正文\n\n${item.instruction}`,
    );
    assert.equal('conversation_id' in request.params, false);
    assert.equal('repo_info' in request.params, false);
    const meta = metaOf(tools[item.toolName], args, value);
    assert.equal(meta.kind, 'domery-artifact-request');
    assert.equal(meta.artifactType, item.artifactType);
    assert.equal(meta.followup, false);
    assert.match(value.text, /fetch_artifact/);
    assert.match(value.text, new RegExp(`artifact_type="${item.artifactType}"`));
  }
});

test('make_*: 英文界面下追加英文指令与英文描述', async () => {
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
  const value = await enTools.make_illustration_report.execute({ conclusion: 'Growth 28%' }, exec());
  assert.equal(
    request.params.content,
    'Growth 28%\n\nPlease generate an illustration report from this conclusion (use the drawing tool) and write the artifact path into the conclusion.',
  );
  assert.match(enTools.make_illustration_report.description, /drawing tool/);
  assert.match(value.text, /Call poll/);
  assert.doesNotMatch(value.text, /请调用 poll/);
});

test('fetch_artifact: 按结论和类型定位产物，返回数据平台查看链接且不下载', async () => {
  await writeFile(tokenFile, 'test-token');
  const files = [
    { name: '旧报告.pptx', type: 'file', isLeaf: true, fileUrl: 'https://files.test/old.pptx' },
    { name: '报告.pptx', type: 'file', isLeaf: true, fileUrl: 'https://files.test/report.pptx' },
    { name: 'report.html', type: 'file', isLeaf: true, fileUrl: 'https://files.test/report.html' },
    { name: 'illustrated_report.html', type: 'file', isLeaf: true, fileUrl: 'https://files.test/illustrated.html' },
    { name: 'screenshot.png', type: 'file', isLeaf: true, fileUrl: 'https://files.test/screenshot.png' },
    { name: 'chart.png', type: 'file', isLeaf: true, fileUrl: 'https://files.test/chart.png' },
  ];
  const cases = [
    {
      artifactType: 'ppt',
      fileName: '报告.pptx',
      conclusion: '**产物路径**：`/mnt/workspace/报告.pptx`',
    },
    {
      artifactType: 'html',
      fileName: 'report.html',
      conclusion: '**产物路径**：`/mnt/workspace/report.html`',
    },
    {
      artifactType: 'illustration',
      fileName: 'illustrated_report.html',
      conclusion: '主产物：`/mnt/workspace/illustrated_report.html`\n截图：`/mnt/workspace/screenshot.png`',
    },
  ];
  for (const item of cases) {
    const calls = [];
    fakeFetch = async (url, init) => {
      calls.push({
        url: String(url),
        action: init?.body ? JSON.parse(init.body).action : '',
      });
      return new Response(JSON.stringify({ code: 0, data: files }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const args = {
      conversation_id: 'conv-artifact',
      conclusion: item.conclusion,
      artifact_type: item.artifactType,
    };
    const value = await tools.fetch_artifact.execute(args, exec());
    const meta = metaOf(tools.fetch_artifact, args, value);
    assert.equal(meta.kind, 'domery-artifact');
    assert.equal(meta.artifactType, item.artifactType);
    assert.equal(meta.fileName, item.fileName);
    assert.equal(meta.platformUrl, 'https://domery.ai/ai-chat?conversation=conv-artifact');
    assert.equal('fileUrl' in meta, false);
    assert.equal('localPath' in meta, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'workspace_files');
    assert.doesNotMatch(value.text, /files\.test/);
    assert.doesNotMatch(value.text, /请调用 present/);
    assert.match(value.text, /数据平台/);
  }
});

test('fetch_artifact: 没有匹配类型产物时返回错误卡片', async () => {
  await writeFile(tokenFile, 'test-token');
  fakeFetch = respond({
    code: 0,
    data: [{ name: 'screenshot.png', type: 'file', isLeaf: true, fileUrl: 'https://files.test/screenshot.png' }],
  });
  const args = {
    conversation_id: 'conv-artifact',
    conclusion: '产物：`/mnt/workspace/screenshot.png`',
    artifact_type: 'ppt',
  };
  const value = await tools.fetch_artifact.execute(args, exec());
  const meta = metaOf(tools.fetch_artifact, args, value);
  assert.equal(meta.kind, 'domery-error');
  assert.match(value.text, /无法在会话产物中定位PPT产物/);
});

test('list_repos: 广场知识库进入文本、卡片 meta 与分组计数', async () => {
  fakeFetch = respond(REPOS);
  const args = {};
  const value = await tools.list_repos.execute(args, exec());
  assert.match(value.text, /自有 1 \/ 广场 2/);
  assert.match(value.text, /\[repo-m1\] 行业基准 \[广场\]/);
  const meta = metaOf(tools.list_repos, args, value);
  assert.equal(meta.kind, 'domery-repos');
  assert.equal(meta.marketCount, 2);
  assert.equal(meta.repos.filter((r) => r.group === 'market').length, 2);
  assert.ok(meta.repos.find((r) => r.id === 'repo-m1').items.some((i) => i.id === 'item-m1'));
});

test('workspace_files: 嵌套目录扁平化、下载链接与卡片 meta', async () => {
  fakeFetch = respond({
    code: 0,
    data: [
      {
        name: 'output',
        type: 'folder',
        isLeaf: false,
        children: [
          {
            name: 'result.xlsx',
            type: 'file',
            isLeaf: true,
            fileUrl: 'https://files.test/result.xlsx?sign=1',
          },
        ],
      },
      {
        name: 'report.md',
        type: 'file',
        isLeaf: true,
        fileUrl: 'https://files.test/report.md?sign=2',
      },
      {
        name: 'slides.pptx',
        type: 'file',
        isLeaf: true,
        fileUrl: 'https://files.test/slides.pptx?sign=3',
      },
      {
        name: 'report.html',
        type: 'file',
        isLeaf: true,
        fileUrl: 'https://files.test/report.html?sign=4',
      },
    ],
  });
  const args = { conversation_id: 'conv-1' };
  const value = await tools.workspace_files.execute(args, exec());
  assert.equal(globalThis.__lastRequest.action, 'workspace_files');
  assert.deepEqual(globalThis.__lastRequest.params, { conversation_id: 'conv-1' });
  assert.match(value.text, /output\/result\.xlsx/);
  assert.match(value.text, /report\.md/);
  assert.match(value.text, /slides\.pptx/);
  assert.match(value.text, /report\.html/);
  assert.match(value.text, /20 分钟内有效/);
  assert.match(value.text, /生成产物不提供下载/);
  assert.doesNotMatch(value.text, /slides\.pptx\?sign=3/);
  assert.doesNotMatch(value.text, /report\.html\?sign=4/);
  const meta = metaOf(tools.workspace_files, args, value);
  assert.equal(meta.kind, 'domery-files');
  assert.equal(meta.total, 4);
  assert.deepEqual(meta.files.map((f) => f.path), [
    'output/result.xlsx',
    'report.md',
    'slides.pptx',
    'report.html',
  ]);
  assert.match(meta.files[0].fileUrl, /result\.xlsx/);
  assert.equal(meta.files[2].fileUrl, '');
  assert.equal(meta.files[3].fileUrl, '');
});

test('workspace_files: 空数组提示与必填校验', async () => {
  fakeFetch = respond({ code: 0, data: [] });
  const args = { conversation_id: 'conv-empty' };
  const value = await tools.workspace_files.execute(args, exec());
  assert.match(value.text, /没有产物文件/);
  assert.equal(metaOf(tools.workspace_files, args, value).total, 0);
  await assert.rejects(
    () => tools.workspace_files.execute({ conversation_id: '  ' }, exec()),
    /conversation_id 是必填参数/,
  );
});




test('401 返回结构化鉴权错误；参数错误抛异常', async () => {
  fakeFetch = respond({ message: 'unauthorized' }, 401);
  const args = {};
  const value = await tools.list_repos.execute(args, exec());
  assert.match(value.text, /skills-token/);
  const meta = metaOf(tools.list_repos, args, value);
  assert.equal(meta.kind, 'domery-error');
  assert.equal(meta.errorKind, 'auth');
  await assert.rejects(() => tools.ask.execute({ question: '' }, exec()), /question 是必填参数/);
});
