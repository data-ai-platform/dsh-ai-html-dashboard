import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMessage,
  conversationIdFrom,
  datasourceRegisterDigest,
  domeryMetaFrom,
  filterRepos,
  groupSummary,
  isViewOnlyArtifactName,
  lastCompletedMessage,
  messageIdFrom,
  normalizeDatasourceRegister,
  normalizeRepos,
  normalizeUploadedFile,
  normalizeWorkspaceFiles,
  platformUrl,
  repoDigest,
  selectArtifactFile,
  sslFromReason,
  uploadDigest,
  workspaceFilesDigest,
} from '../src/fragment.ts';
import { makeDomeryApi } from '../src/api.ts';

const REPO_FIXTURE = {
  code: 0,
  data: {
    user: [{
      repo_id: 'repo-1',
      repo_name: '销售数据',
      description: '订单与GMV',
      items: [
        { item_id: 'item-1', item_name: '订单表' },
        { item_id: 'item-2', item_name: '用户表' },
      ],
    }],
    shared: [{ id: 'repo-2', name: '留存看板', knowledge_list: [{ id: 'item-3', name: '留存明细' }] }],
  },
};

const MARKET_FIXTURE = {
  code: 0,
  data: {
    user: [
      { repo_id: 'repo-u1', name: '销售数据', items: [{ item_id: 'item-u1', name: '订单表' }] },
      { repo_id: 'repo-u2', name: '用户数据' },
      { repo_id: 'repo-u3', name: '渠道数据' },
    ],
    market: [
      { repo_id: 'repo-m1', name: '行业基准', description: '广场公开', items: [{ item_id: 'item-m1', name: '行业大盘' }] },
      { repo_id: 'repo-m2', name: '宏观指标' },
    ],
  },
};

function jsonFetch(responder) {
  return async (url, init) => {
    const payload = await responder(JSON.parse(init.body), init);
    return new Response(JSON.stringify(payload.body), {
      status: payload.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

test('normalizeRepos: 兼容 user/shared 与字段别名', () => {
  const repos = normalizeRepos(REPO_FIXTURE);
  assert.equal(repos.length, 2);
  assert.deepEqual(repos[0], {
    id: 'repo-1', name: '销售数据', description: '订单与GMV', group: 'user',
    items: [{ id: 'item-1', name: '订单表' }, { id: 'item-2', name: '用户表' }],
  });
  assert.equal(repos[1].group, 'shared');
  assert.equal(repos[1].items[0].id, 'item-3');
  assert.deepEqual(normalizeRepos({ code: 0, data: { user: [], shared: [] } }), []);
});

test('normalizeRepos: data.market 广场组与分组标签、计数、meta 回放', () => {
  const repos = normalizeRepos(MARKET_FIXTURE);
  assert.equal(repos.length, 5);
  assert.deepEqual(repos.map((r) => r.group), ['user', 'user', 'user', 'market', 'market']);
  assert.equal(repos[3].name, '行业基准');
  assert.equal(repos[3].items[0].id, 'item-m1');
  assert.equal(groupSummary(repos), '自有 3 / 广场 2');
  assert.equal(filterRepos(repos, '行业')[0].group, 'market');

  const digest = repoDigest(repos, 5, '', 20);
  assert.match(digest, /共 5 个知识库（自有 3 \/ 广场 2）/);
  assert.match(digest, /\[repo-m1\] 行业基准（广场公开） \[广场\]/);
  assert.match(digest, /item-m1:行业大盘/);

  const meta = domeryMetaFrom({
    kind: 'domery-repos', repos, total: 5, userCount: 3, sharedCount: 0, marketCount: 2,
  });
  assert.equal(meta?.kind, 'domery-repos');
  assert.equal(meta?.marketCount, 2);
  assert.equal(meta?.repos[3].group, 'market');
  assert.equal(domeryMetaFrom({ kind: 'domery-repos', repos, total: 5 })?.marketCount, 0);
});

test('filterRepos + repoDigest: 关键词过滤、ID 可见、限量提示', () => {
  const repos = normalizeRepos(REPO_FIXTURE);
  assert.equal(filterRepos(repos, '留存')[0].id, 'repo-2');
  assert.equal(filterRepos(repos, 'repo-1').length, 1);
  const digest = repoDigest(repos, 2, '', 1);
  assert.match(digest, /\[repo-1\] 销售数据/);
  assert.match(digest, /item-1:订单表/);
  assert.match(digest, /共 2 个知识库/);
  assert.match(digest, /keyword 缩小范围/);
});

test('conversationIdFrom: 兼容常见返回形态', () => {
  assert.equal(conversationIdFrom({ data: { conversation_id: 'c-1' } }), 'c-1');
  assert.equal(conversationIdFrom({ data: { conversationId: 'c-2' } }), 'c-2');
  assert.equal(conversationIdFrom({ conversation_id: 'c-3' }), 'c-3');
  assert.equal(conversationIdFrom({ data: { conversation: { id: 'c-4' } } }), 'c-4');
  assert.equal(conversationIdFrom({ data: {} }), '');
});

test('normalizeWorkspaceFiles + workspaceFilesDigest: 嵌套目录与 20 分钟提示', () => {
  const files = normalizeWorkspaceFiles({
    code: 0,
    data: [
      {
        name: 'output',
        type: 'folder',
        children: [{ name: 'result.xlsx', type: 'file', fileUrl: 'https://f/result.xlsx' }],
      },
      { name: 'report.md', type: 'file', fileUrl: 'https://f/report.md' },
      { name: 'empty', type: 'folder', children: [] },
    ],
  });
  assert.deepEqual(files.map((f) => f.path), ['output/result.xlsx', 'report.md']);
  assert.equal(files[0].fileUrl, 'https://f/result.xlsx');
  const digest = workspaceFilesDigest(files, 2, 'c-1', 1);
  assert.match(digest, /会话 c-1 共有 2 个产物文件/);
  assert.match(digest, /output\/result\.xlsx/);
  assert.match(digest, /20 分钟内有效/);
  assert.equal(workspaceFilesDigest([], 0, 'c-1', 30), '会话 c-1 没有产物文件。');

  const meta = domeryMetaFrom({
    kind: 'domery-files',
    conversationId: 'c-1',
    platformUrl: 'https://x/?conversation=c-1',
    files,
    total: 2,
    truncated: false,
  });
  assert.equal(meta?.kind, 'domery-files');
  assert.equal(meta?.files[0].path, 'output/result.xlsx');
});

test('normalizeUploadedFile + uploadDigest: 上传结果与 skills 容器提示', () => {
  const uploaded = normalizeUploadedFile({
    code: 0,
    data: {
      itemId: 'item-up',
      repoId: 'repo-up',
      name: '销售.xlsx',
      description: '销售明细',
      sourceType: 'UPLOAD',
    },
  });
  assert.deepEqual(uploaded, {
    itemId: 'item-up',
    repoId: 'repo-up',
    name: '销售.xlsx',
    description: '销售明细',
    sourceType: 'UPLOAD',
    sourceUrl: '',
  });
  const digest = uploadDigest({
    kind: 'domery-upload',
    fileName: '销售.xlsx',
    itemId: 'item-up',
    repoId: 'repo-up',
    name: '销售.xlsx',
    description: '销售明细',
    sourceType: 'UPLOAD',
    sourceUrl: '',
    targetRepoSpecified: false,
  });
  assert.match(digest, /skills 容器库/);
  assert.match(digest, /repo_id=repo-up/);
  assert.match(digest, /item_id=item-up/);
  const meta = domeryMetaFrom({
    kind: 'domery-upload',
    fileName: '销售.xlsx',
    itemId: 'item-up',
    repoId: 'repo-up',
    name: '销售.xlsx',
    description: '销售明细',
    sourceType: 'UPLOAD',
    sourceUrl: '',
    targetRepoSpecified: false,
  });
  assert.equal(meta?.kind, 'domery-upload');
  assert.equal(meta?.targetRepoSpecified, false);
});

test('normalizeDatasourceRegister + datasourceRegisterDigest: 逐表结果与失败提示', () => {
  const normalized = normalizeDatasourceRegister({
    code: 0,
    data: {
      success_list: [{ table_id: 'orders', item_id: 'item-1' }],
      fail_list: [{ tableId: 'bad_table', error_msg: '表不存在' }],
      success_count: 1,
      fail_count: 1,
    },
  });
  assert.deepEqual(normalized.successList, [{ tableId: 'orders', itemId: 'item-1' }]);
  assert.deepEqual(normalized.failList, [{ tableId: 'bad_table', errorMsg: '表不存在' }]);
  assert.equal(normalized.successCount, 1);
  assert.equal(normalized.failCount, 1);
  const digest = datasourceRegisterDigest(
    'repo-1',
    normalized.successList,
    normalized.failList,
    normalized.successCount,
    normalized.failCount,
  );
  assert.match(digest, /成功 1 张表，失败 1 张表/);
  assert.match(digest, /orders → 知识项 item-1/);
  assert.match(digest, /bad_table：表不存在/);
  assert.match(digest, /非幂等/);
  assert.equal(
    datasourceRegisterDigest('repo-1', [], [], 0, 0),
    '数据源注册请求已完成，但没有返回任何表的结果（repo_id=repo-1）。请到知识库确认是否已引入。',
  );
  const meta = domeryMetaFrom({ kind: 'domery-datasource', repoId: 'repo-1', ...normalized });
  assert.equal(meta?.kind, 'domery-datasource');
  assert.equal(meta?.failList[0].errorMsg, '表不存在');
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
    { message_id: 'u-2', message_type: 'user', status: 0, content: '请做 PPT' },
    { message_id: 's-2', message_type: 'system', status: 1, content: '消息执行中' },
  ];
  assert.equal(lastCompletedMessage({ data: messages }), undefined);
  assert.equal(
    lastCompletedMessage({ data: messages }, 's-2'),
    undefined,
  );
  const done = messages.map((message) => message.message_id === 's-2'
    ? { ...message, status: 0, content: 'PPT 结论' }
    : message);
  assert.deepEqual(lastCompletedMessage({ data: done }), { content: 'PPT 结论', messageId: 's-2' });
  assert.deepEqual(lastCompletedMessage({ data: done }, 's-2'), { content: 'PPT 结论', messageId: 's-2' });
  assert.equal(lastCompletedMessage({ data: done }, 'not-found'), undefined);
  assert.deepEqual(lastCompletedMessage({ data: [
    { message_id: 'u-1', message_type: 'user', status: 0, content: '原问题' },
    { message_id: 's-1', message_type: 'system', status: 0, content: '旧结论' },
    { message_id: 'u-2', message_type: 'user', status: 0, content: '请做 PPT' },
  ] }), undefined);
});

test('messageIdFrom 与产物选择', () => {
  assert.equal(messageIdFrom({ data: { conversation_id: 'c', message_id: 'm-1' } }), 'm-1');
  const pptFiles = [
    { path: 'old.pptx', name: 'old.pptx', fileUrl: 'u1' },
    { path: 'dir/报告.pptx', name: '报告.pptx', fileUrl: 'u2' },
    { path: 'chart.png', name: 'chart.png', fileUrl: 'u3' },
  ];
  assert.equal(
    selectArtifactFile(pptFiles, '产物路径：`/mnt/workspace/报告.pptx`', 'ppt')?.file.name,
    '报告.pptx',
  );
  assert.equal(
    selectArtifactFile(pptFiles, '产物路径：`/mnt/workspace/old.pptx`', 'ppt')?.file.name,
    'old.pptx',
  );
  assert.equal(selectArtifactFile(pptFiles, '没有任何路径', 'ppt'), undefined);
  assert.equal(
    selectArtifactFile([pptFiles[1]], '没有路径', 'ppt')?.file.name,
    '报告.pptx',
  );

  const htmlFiles = [
    { path: 'report.html', name: 'report.html', fileUrl: 'h1' },
    { path: 'screenshot.png', name: 'screenshot.png', fileUrl: 'p1' },
  ];
  assert.equal(
    selectArtifactFile(htmlFiles, '产物路径：`/mnt/workspace/report.html`', 'html')?.file.name,
    'report.html',
  );
  assert.equal(selectArtifactFile(htmlFiles, '没有路径', 'html')?.file.name, 'report.html');
  assert.equal(selectArtifactFile([
    { path: 'one.html', name: 'one.html', fileUrl: 'h1' },
    { path: 'two.html', name: 'two.html', fileUrl: 'h2' },
  ], '没有路径', 'html'), undefined);

  const illustrationFiles = [
    { path: 'illustrated_report.html', name: 'illustrated_report.html', fileUrl: 'h2' },
    { path: 'screenshot.png', name: 'screenshot.png', fileUrl: 'p2' },
  ];
  assert.equal(
    selectArtifactFile(
      illustrationFiles,
      '主产物：`/mnt/workspace/illustrated_report.html`\n截图：`/mnt/workspace/screenshot.png`',
      'illustration',
    )?.file.name,
    'illustrated_report.html',
  );
  assert.equal(
    selectArtifactFile(
      [{ path: 'illustration.png', name: 'illustration.png', fileUrl: 'p3' }],
      '产物：`/mnt/workspace/illustration.png`',
      'illustration',
    )?.file.name,
    'illustration.png',
  );
  assert.equal(isViewOnlyArtifactName('slides.pptx'), true);
  assert.equal(isViewOnlyArtifactName('report.html'), true);
  assert.equal(isViewOnlyArtifactName('result.xlsx'), false);
  assert.equal(isViewOnlyArtifactName('report.md'), false);
});

test('错误分类与平台链接', () => {
  assert.equal(classifyMessage('token expired'), 'auth');
  assert.equal(classifyMessage('鉴权服务暂时不可用'), 'auth-service');
  assert.equal(classifyMessage('参数错误'), 'business');
  assert.equal(sslFromReason('unable to get local issuer certificate'), true);
  assert.equal(sslFromReason('ECONNRESET'), false);
  assert.equal(platformUrl('https://x/?conversation=', 'c 1'), 'https://x/?conversation=c%201');
});

test('domeryMetaFrom: 各 kind 的解析与降级', () => {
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
  const pptRequest = domeryMetaFrom({
    kind: 'domery-ppt-request',
    conversationId: 'c-ppt',
    messageId: 'm-ppt',
    platformUrl: 'https://platform.test/c-ppt',
    followup: true,
  });
  assert.equal(pptRequest?.kind, 'domery-artifact-request');
  assert.equal(pptRequest?.artifactType, 'ppt');
  assert.equal(pptRequest?.messageId, 'm-ppt');
  const legacyPpt = domeryMetaFrom({
    kind: 'domery-ppt',
    fileName: '报告.pptx',
    sourcePath: '报告.pptx',
    localPath: '/tmp/报告.pptx',
    fileUrl: 'https://files.test/报告.pptx',
    conversationId: 'c-ppt',
    platformUrl: 'https://platform.test/c-ppt',
    message: '',
  });
  assert.equal(legacyPpt?.kind, 'domery-artifact');
  assert.equal(legacyPpt?.artifactType, 'ppt');
  assert.equal(legacyPpt?.fileName, '报告.pptx');
  assert.equal('fileUrl' in (legacyPpt ?? {}), false);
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
  const repos = domeryMetaFrom({ kind: 'domery-repos', repos: normalizeRepos(REPO_FIXTURE), total: 2 });
  assert.equal(repos?.kind, 'domery-repos');
  assert.equal(repos?.repos[0].name, '销售数据');
  const ask = domeryMetaFrom({
    kind: 'domery-ask',
    conversationId: 'c',
    messageId: 'm-ask',
    platformUrl: 'u',
  });
  assert.equal(ask?.followup, false);
  assert.equal(ask?.messageId, 'm-ask');
  assert.equal(domeryMetaFrom({ kind: 'domery-poll', status: 'complete', content: '# A' })?.content, '# A');
  assert.equal(domeryMetaFrom({ kind: 'domery-error', tool: 'ask', message: 'm', errorKind: 'auth' })?.errorKind, 'auth');
  assert.equal(domeryMetaFrom(null), undefined);
});

test('makeDomeryApi: action/params 请求格式与 Bearer 头', async () => {
  const calls = [];
  const fetchImpl = jsonFetch((body, init) => {
    calls.push({ body, headers: init.headers, method: init.method });
    return { body: REPO_FIXTURE };
  });
  const api = makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T-123', timeoutMs: 1000 }, fetchImpl);
  const result = await api.repoList();
  assert.equal(result.code, 0);
  assert.deepEqual(calls[0].body, { action: 'repo_list', params: {} });
  assert.equal(calls[0].headers.Authorization, 'Bearer T-123');
  assert.equal(calls[0].method, 'POST');

  const askFetch = jsonFetch((body) => {
    calls.push({ body });
    return { body: { code: 0, data: { conversation_id: 'c-9' } } };
  });
  const askApi = makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T', timeoutMs: 1000 }, askFetch);
  await askApi.newConversation({
    content: 'DAU 趋势',
    repo_info: [{ type: 'table_repo', values: ['repo-1'] }],
  });
  assert.equal(calls[1].body.action, 'new');
  assert.equal(calls[1].body.params.content, 'DAU 趋势');
  assert.deepEqual(calls[1].body.params.repo_info[0].values, ['repo-1']);

  const pollFetch = jsonFetch((body) => {
    calls.push({ body });
    return { body: { code: 0, data: [] } };
  });
  await makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T', timeoutMs: 1000 }, pollFetch)
    .listMessages('c-9');
  assert.deepEqual(calls[2].body, { action: 'list', params: { conversation_id: 'c-9', only_summary: true } });

  const filesFetch = jsonFetch((body) => {
    calls.push({ body });
    return { body: { code: 0, data: [] } };
  });
  await makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T', timeoutMs: 1000 }, filesFetch)
    .workspaceFiles('c-9');
  assert.deepEqual(calls[3].body, {
    action: 'workspace_files',
    params: { conversation_id: 'c-9' },
  });

  const datasourceFetch = jsonFetch((body) => {
    calls.push({ body });
    return { body: { code: 0, data: { success_list: [], fail_list: [], success_count: 0, fail_count: 0 } } };
  });
  await makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T', timeoutMs: 1000 }, datasourceFetch)
    .datasourceRegister({
      repoId: 'repo-1',
      datasourceConnectionId: 12,
      tables: [{ tableId: 'orders', name: '订单表' }],
    });
  assert.deepEqual(calls[4].body, {
    action: 'datasource_register',
    params: {
      repoId: 'repo-1',
      datasourceConnectionId: 12,
      tables: [{ tableId: 'orders', name: '订单表' }],
    },
  });
});

test('makeDomeryApi: 文件上传使用 multipart 与独立 endpoint', async () => {
  let captured;
  const uploadFetch = async (url, init) => {
    captured = { url, init };
    return new Response(JSON.stringify({
      code: 0,
      data: { itemId: 'item-up', repoId: 'repo-up' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const api = makeDomeryApi({
    apiUrl: 'https://example.test/api',
    fileUploadUrl: 'https://example.test/file_upload',
    token: 'T-UPLOAD',
    timeoutMs: 1000,
    fileUploadTimeoutMs: 5000,
  }, uploadFetch);
  await api.uploadFile(
    {
      fileName: 'sales.xlsx',
      bytes: new Uint8Array([1, 2, 3]),
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
    { repoId: 'repo-1', name: '销售', description: '上传测试' },
  );
  assert.equal(captured.url, 'https://example.test/file_upload');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer T-UPLOAD');
  assert.equal(captured.init.headers['Content-Type'], undefined);
  assert.ok(captured.init.body instanceof FormData);
  assert.equal(captured.init.body.get('repoId'), 'repo-1');
  assert.equal(captured.init.body.get('name'), '销售');
  assert.equal(captured.init.body.get('description'), '上传测试');
  const file = captured.init.body.get('file');
  assert.ok(file instanceof Blob);
  assert.equal(file.name, 'sales.xlsx');
  assert.equal(file.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array([1, 2, 3]));
});

test('makeDomeryApi: 401 / 业务 code / 鉴权服务 / SSL / 超时 的结构化错误', async () => {
  const errorOf = async (fetchImpl, timeoutMs = 1000) => {
    try {
      await makeDomeryApi({ apiUrl: 'https://example.test/api', token: 'T', timeoutMs }, fetchImpl).repoList();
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
