import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMessage,
  conversationIdFrom,
  domeryMetaFrom,
  lastCompletedMessage,
  messageIdFrom,
  normalizeWorkspaceFiles,
  platformUrl,
  selectArtifactFile,
  sslFromReason,
} from '../src/fragment.ts';
import { makeDomeryApi } from '../src/api.ts';

const jsonFetch = (handler) => async (url, init) => {
  const body = init?.body ? JSON.parse(init.body) : undefined;
  const result = handler(body, init, String(url));
  return new Response(JSON.stringify(result.body), {
    status: result.status ?? 200,
    headers: { 'content-type': 'application/json' },
  });
};

test('conversationIdFrom: 兼容常见返回形态', () => {
  assert.equal(conversationIdFrom({ data: { conversation_id: 'c-1' } }), 'c-1');
  assert.equal(conversationIdFrom({ data: { conversationId: 'c-2' } }), 'c-2');
  assert.equal(conversationIdFrom({ conversation_id: 'c-3' }), 'c-3');
  assert.equal(conversationIdFrom({ data: { conversation: { id: 'c-4' } } }), 'c-4');
  assert.equal(conversationIdFrom({ data: {} }), '');
});

test('normalizeWorkspaceFiles: 嵌套目录扁平化与字段别名', () => {
  const files = normalizeWorkspaceFiles({
    code: 0,
    data: [
      {
        name: 'output',
        type: 'folder',
        children: [
          { name: 'result.html', type: 'file', fileUrl: 'https://f/result.html' },
          { name: 'sub', type: 'directory', children: [{ title: 'report.htm', file_url: 'https://f/report.htm' }] },
        ],
      },
      { fileName: 'notes.md', url: 'https://f/notes.md' },
      { name: 'no-url.html' },
    ],
  });
  assert.deepEqual(files.map((f) => f.path), [
    'output/result.html',
    'output/sub/report.htm',
    'notes.md',
    'no-url.html',
  ]);
  assert.equal(files[0].fileUrl, 'https://f/result.html');
  assert.equal(files[1].fileUrl, 'https://f/report.htm');
  assert.equal(files[3].fileUrl, '');
  assert.deepEqual(normalizeWorkspaceFiles({ code: 0, data: [] }), []);
});

test('lastCompletedMessage: status=0 才取最后一条 content', () => {
  assert.equal(lastCompletedMessage({ data: [{ status: 1 }] }), undefined);
  assert.deepEqual(
    lastCompletedMessage({ data: [{ status: 1 }, { status: 0, content: '# 结论\n| 指标 | 值 |', message_id: 'm-1' }] }),
    { content: '# 结论\n| 指标 | 值 |', messageId: 'm-1' },
  );
});

test('lastCompletedMessage: 忽略 user 消息，支持 message_id 与追问系统消息', () => {
  const messages = [
    { message_id: 'u-1', message_type: 'user', status: 0, content: '原问题' },
    { message_id: 's-1', message_type: 'system', status: 0, content: '旧结论' },
    { message_id: 'u-2', message_type: 'user', status: 0, content: '请生成 HTML' },
    { message_id: 's-2', message_type: 'system', status: 1, content: '消息执行中' },
  ];
  assert.equal(lastCompletedMessage({ data: messages }), undefined);
  assert.equal(lastCompletedMessage({ data: messages }, 's-2'), undefined);
  const done = messages.map((message) => message.message_id === 's-2'
    ? { ...message, status: 0, content: 'HTML 生成完成' }
    : message);
  assert.deepEqual(lastCompletedMessage({ data: done }), { content: 'HTML 生成完成', messageId: 's-2' });
  assert.deepEqual(lastCompletedMessage({ data: done }, 's-2'), { content: 'HTML 生成完成', messageId: 's-2' });
  assert.equal(lastCompletedMessage({ data: done }, 'not-found'), undefined);
  assert.deepEqual(lastCompletedMessage({ data: [
    { message_id: 'u-1', message_type: 'user', status: 0, content: '原问题' },
    { message_id: 's-1', message_type: 'system', status: 0, content: '旧结论' },
    { message_id: 'u-2', message_type: 'user', status: 0, content: '请生成 HTML' },
  ] }), undefined);
});

test('messageIdFrom 与 HTML 产物选择', () => {
  assert.equal(messageIdFrom({ data: { conversation_id: 'c', message_id: 'm-1' } }), 'm-1');

  const htmlFiles = [
    { path: 'report.html', name: 'report.html', fileUrl: 'h1' },
    { path: 'old.htm', name: 'old.htm', fileUrl: 'h2' },
    { path: 'illustrated_report.html', name: 'illustrated_report.html', fileUrl: 'h3' },
    { path: 'screenshot.png', name: 'screenshot.png', fileUrl: 'p1' },
    { path: 'deck.pptx', name: 'deck.pptx', fileUrl: 'p2' },
  ];
  assert.equal(
    selectArtifactFile(htmlFiles, '产物路径：`/mnt/workspace/report.html`')?.file.name,
    'report.html',
  );
  assert.equal(
    selectArtifactFile(htmlFiles, '产物路径：`/mnt/workspace/old.htm`')?.file.name,
    'old.htm',
  );
  // 长文件名优先，避免 report.html 命中 illustrated_report.html 的子串。
  assert.equal(
    selectArtifactFile(
      htmlFiles,
      '主产物：`/mnt/workspace/illustrated_report.html`\n截图：`/mnt/workspace/screenshot.png`',
    )?.file.name,
    'illustrated_report.html',
  );
  // 多个 HTML 都在结论里出现时，取最后提到的那个。
  assert.equal(
    selectArtifactFile(
      htmlFiles,
      '先看 report.html，最终产物：/mnt/workspace/old.htm',
    )?.file.name,
    'old.htm',
  );
  assert.equal(selectArtifactFile(htmlFiles, '没有任何路径'), undefined);
  assert.equal(
    selectArtifactFile([htmlFiles[0]], '没有路径')?.file.name,
    'report.html',
  );
  assert.equal(
    selectArtifactFile([htmlFiles[0]], '没有路径')?.matchedInConclusion,
    false,
  );
  assert.equal(
    selectArtifactFile([
      { path: 'one.html', name: 'one.html', fileUrl: 'h1' },
      { path: 'two.html', name: 'two.html', fileUrl: 'h2' },
    ], '没有路径'),
    undefined,
  );
  assert.equal(
    selectArtifactFile([
      { path: 'deck.pptx', name: 'deck.pptx', fileUrl: 'p' },
      { path: 'screenshot.png', name: 'screenshot.png', fileUrl: 'p' },
    ], '没有 HTML'),
    undefined,
  );
});

test('错误分类与平台链接', () => {
  assert.equal(classifyMessage('token expired'), 'auth');
  assert.equal(classifyMessage('鉴权服务暂时不可用'), 'auth-service');
  assert.equal(classifyMessage('参数错误'), 'business');
  assert.equal(sslFromReason('unable to get local issuer certificate'), true);
  assert.equal(sslFromReason('ECONNRESET'), false);
  assert.equal(platformUrl('https://x/?conversation=', 'c 1'), 'https://x/?conversation=c%201');
});

test('domeryMetaFrom: 只解析 HTML 相关的 meta kind', () => {
  assert.equal(domeryMetaFrom({ kind: 'domery-token', tokenFile: '/tmp/t', hasToken: true })?.hasToken, true);

  const oauth = domeryMetaFrom({
    kind: 'domery-oauth',
    status: 'pending',
    authorizeUrl: 'https://auth.test/authorize',
    message: '请授权',
    detail: 'server detail',
  });
  assert.equal(oauth?.kind, 'domery-oauth');
  assert.equal(oauth?.status, 'pending');
  assert.equal(oauth?.detail, 'server detail');

  const request = domeryMetaFrom({
    kind: 'domery-artifact-request',
    artifactType: 'html',
    conversationId: 'c-html',
    messageId: 'm-html',
    platformUrl: 'https://platform.test/c-html',
    followup: true,
  });
  assert.equal(request?.kind, 'domery-artifact-request');
  assert.equal(request?.artifactType, 'html');
  assert.equal(request?.messageId, 'm-html');
  assert.equal(request?.followup, true);

  const html = domeryMetaFrom({
    kind: 'domery-artifact',
    artifactType: 'html',
    fileName: 'report.html',
    sourcePath: 'report.html',
    conversationId: 'c-html',
    platformUrl: 'https://platform.test/c-html',
    message: '',
  });
  assert.equal(html?.kind, 'domery-artifact');
  assert.equal(html?.artifactType, 'html');
  assert.equal(html?.fileName, 'report.html');

  assert.equal(
    domeryMetaFrom({ kind: 'domery-artifact', artifactType: 'ppt', fileName: 'deck.pptx' }),
    undefined,
  );
  assert.equal(
    domeryMetaFrom({ kind: 'domery-artifact-request', artifactType: 'illustration' }),
    undefined,
  );
  assert.equal(domeryMetaFrom({ kind: 'domery-ppt-request', conversationId: 'c' }), undefined);
  assert.equal(domeryMetaFrom({ kind: 'domery-repos', total: 2 }), undefined);
  assert.equal(domeryMetaFrom({ kind: 'domery-ask', conversationId: 'c' }), undefined);
  assert.equal(domeryMetaFrom({ kind: 'domery-files', files: [] }), undefined);
  assert.equal(domeryMetaFrom({ kind: 'domery-upload', fileName: 'f' }), undefined);
  assert.equal(domeryMetaFrom({ kind: 'domery-datasource', repoId: 'r' }), undefined);

  assert.equal(domeryMetaFrom({ kind: 'domery-poll', status: 'complete', content: '# A' })?.content, '# A');
  assert.equal(domeryMetaFrom({ kind: 'domery-error', tool: 'html_dashboard_generate', message: 'm', errorKind: 'auth' })?.errorKind, 'auth');
  assert.equal(domeryMetaFrom(null), undefined);
});

test('makeDomeryApi: action/params 请求格式与 Bearer 头', async () => {
  const calls = [];
  const fetchImpl = jsonFetch((body, init) => {
    calls.push({ body, headers: init.headers, method: init.method });
    return { body: { code: 0, data: { conversation_id: 'c-9' } } };
  });
  const api = makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T-123', timeoutMs: 1000 }, fetchImpl);
  await api.newConversation({
    content: '请把结论生成 HTML',
    conversation_id: 'c-src',
    model_id: '13',
    thinking_enabled: true,
  });
  assert.deepEqual(calls[0].body, {
    action: 'new',
    params: {
      content: '请把结论生成 HTML',
      conversation_id: 'c-src',
      model_id: '20210',
      thinking_enabled: false,
    },
  });
  assert.equal(calls[0].headers.Authorization, 'Bearer T-123');
  assert.equal(calls[0].method, 'POST');

  await api.listMessages('c-9');
  assert.deepEqual(calls[1].body, { action: 'list', params: { conversation_id: 'c-9', only_summary: true } });

  await api.workspaceFiles('c-9');
  assert.deepEqual(calls[2].body, {
    action: 'workspace_files',
    params: { conversation_id: 'c-9' },
  });

  // token 校验沿用轻量只读接口，但不再向 agent 暴露知识库工具。
  await api.verifyToken();
  assert.deepEqual(calls[3].body, { action: 'repo_list', params: {} });

  for (const removed of ['repoList', 'uploadFile', 'datasourceRegister']) {
    assert.equal(removed in api, false, `${removed} 不应出现在公开 API 中`);
  }
});

test('makeDomeryApi: 401 / 业务 code / 鉴权服务 / SSL / 超时 的结构化错误', async () => {
  const errorOf = async (fetchImpl, timeoutMs = 1000) => {
    try {
      await makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T', timeoutMs }, fetchImpl)
        .workspaceFiles('c-1');
      return undefined;
    } catch (error) {
      return error;
    }
  };

  assert.equal((await errorOf(jsonFetch(() => ({ body: { message: 'unauthorized' }, status: 401 }))))?.kind, 'auth');
  assert.equal((await errorOf(jsonFetch(() => ({ body: { code: 40001, message: 'token expired' } }))))?.kind, 'auth');
  assert.equal((await errorOf(jsonFetch(() => ({ body: { code: 50001, message: '鉴权服务暂时不可用' } }))))?.kind, 'auth-service');
  assert.equal((await errorOf(jsonFetch(() => ({ body: { code: 40002, message: '参数错误' } }))))?.kind, 'business');
  const traced = await errorOf(jsonFetch(() => ({
    body: { code: 40002, message: '参数错误', traceId: 'trace-123' },
  })));
  assert.equal(traced?.traceId, 'trace-123');
  assert.match(traced.message, /traceId=trace-123/);
  assert.equal((await errorOf(async () => { throw new Error('self signed certificate'); }))?.kind, 'ssl');

  const slowFetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });
  assert.equal((await errorOf(slowFetch, 15))?.kind, 'timeout');
});
