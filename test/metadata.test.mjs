import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function readJson(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

test('插件介绍：locale meta、详情文档与动图齐全', () => {
  const manifest = readJson('package.json');
  assert.equal(manifest.files.includes('locale'), true);
  assert.equal(manifest.files.includes('docs'), true);
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json');
  assert.match(manifest.description, /HTML/);
  assert.doesNotMatch(manifest.description, /PPT|插画/);
  assert.equal(manifest.description, readJson('locale/zh.json').meta.description);
  assert.deepEqual(manifest.dshx.contributes.tools, [
    'html_dashboard_set_token', 'html_dashboard_oauth_login', 'html_dashboard_oauth_login_wait', 'html_dashboard_generate', 'html_dashboard_poll', 'html_dashboard_fetch_artifact',
  ]);
  assert.deepEqual(manifest.dshx.contributes.skills, ['data-report-html']);

  for (const [locale, detail] of [['zh', 'docs/DETAIL.zh.md'], ['en', 'docs/DETAIL.md']]) {
    const meta = readJson(`locale/${locale}.json`).meta;
    assert.equal(typeof meta.title, 'string');
    assert.match(meta.title, /HTML/);
    assert.equal(typeof meta.description, 'string');
    assert.match(meta.description, /HTML/);
    assert.doesNotMatch(meta.description, /PPT|插画|illustrated/i);
    assert.equal(meta.detail, detail);
    assert.equal(existsSync(join(root, meta.detail)), true);

    const lines = readFileSync(join(root, meta.detail), 'utf8')
      .split(/\r?\n/u)
      .filter((line) => line.trim() !== '');
    assert.equal(lines.length, 1);
    const match = /^!\[(.+)\]\((.+)\)$/u.exec(lines[0]);
    assert.ok(match, `${meta.detail} 应该只有一行 Markdown 图片`);
    assert.ok(match[1].trim().length > 0);
    assert.equal(match[2], 'preview.gif');
  }

  const gif = readFileSync(join(root, 'docs/preview.gif'));
  assert.equal(gif.subarray(0, 6).toString('ascii'), 'GIF89a');
  assert.equal(gif.readUInt16LE(6), 1280);
  assert.equal(gif.readUInt16LE(8), 720);
  assert.ok(gif.length <= 5 * 1024 * 1024, 'detail image must fit the Host 5 MiB limit');
  assert.equal(existsSync(join(root, 'docs/preview.svg')), false);
});

test('客户端只用 DSH 主题 token，保证深色模式可用', () => {
  const source = readFileSync(join(root, 'src/client/index.tsx'), 'utf8');
  for (const legacy of ['--dsw-alias-fill-l1', '--dsw-alias-fill-l2', '--dsw-alias-border-l3', '--dsw-alias-link', '--dsw-alias-label-tertiary', '--dsw-alias-label-danger']) {
    assert.equal(source.includes(legacy), false, `不要使用不存在的 token ${legacy}`);
  }
  for (const token of ['--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-label-primary', '--dsw-alias-brand-primary']) {
    assert.ok(source.includes(token), `应使用主题 token ${token}`);
  }
});

test('国际化字典：zh / en 键一致且登录状态、卡片文案齐全', () => {
  const zh = readJson('locale/zh.json').messages;
  const en = readJson('locale/en.json').messages;
  assert.equal(Object.keys(zh).length > 50, true);
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const [key, value] of Object.entries(zh)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.length > 0, key);
    assert.equal(typeof en[key], 'string', key);
    assert.ok(en[key].length > 0, key);
  }
  for (const key of [
    'loginSignedIn',
    'loginSignedOut',
    'loginSignIn',
    'loginReauthorize',
    'loginOpenAuthorize',
    'oauthPending',
    'titlePoll',
    'artifactTypeHtml',
    'toolMakeHtml',
    'toolFetchArtifact',
    'viewOnPlatform',
  ]) {
    assert.equal(typeof zh[key], 'string', key);
    assert.equal(typeof en[key], 'string', key);
  }
  assert.match(zh.titlePoll, /\{status\}/);
  assert.match(en.titlePoll, /\{status\}/);
  for (const removed of [
    'titleRepos', 'titleAskNew', 'titleAskFollowup', 'titleFiles', 'titleUpload', 'titleDatasource',
    'groupUser', 'groupShared', 'groupMarket', 'toolListRepos', 'toolAsk', 'toolMakePpt',
    'toolMakeIllustrationReport', 'toolWorkspaceFiles', 'toolUpload', 'toolDatasource',
    'artifactTypePpt', 'artifactTypeIllustration', 'viewKnowledgeBase',
  ]) {
    assert.equal(removed in zh, false, `中文词典不应再包含 ${removed}`);
    assert.equal(removed in en, false, `英文词典不应再包含 ${removed}`);
  }
});

test('客户端只注册 HTML 生成相关工具视图，不再有知识库列表 / PPT / 插画界面', () => {
  const source = readFileSync(join(root, 'src/client/index.tsx'), 'utf8');
  for (const removed of [
    'list_repos', 'make_ppt', 'make_illustration_report', 'workspace_files',
    'domery-repos', 'domery-ask', 'domery-files', 'domery-upload', 'domery-datasource',
    'LIST_TAB_ID', 'openList', 'handleDomeryArtifactPreviewApi',
  ]) {
    assert.equal(source.includes(removed), false, `客户端不应再包含 ${removed}`);
  }
  for (const kept of ['html_dashboard_set_token', 'html_dashboard_oauth_login', 'html_dashboard_oauth_login_wait', 'html_dashboard_generate', 'html_dashboard_poll', 'html_dashboard_fetch_artifact']) {
    assert.ok(source.includes(`key: '${kept}'`), `客户端应保留 ${kept} 的工具视图`);
  }
  assert.match(
    source,
    /name: 'tool\.call\.toolview', key: view\.key, locale: LOCALE_NAMESPACE, priority: -1/,
    '工具视图必须用更低 priority 覆盖 ai-visual-data-report 的同名 key',
  );
  assert.match(
    source,
    /const ARTIFACT_TAB_KIND = 'ai-html-dashboard-artifact-preview'/,
    '侧边栏 tab kind 必须与旧插件 domery-artifact-preview 区分',
  );
  assert.equal(source.includes("'domery-artifact-preview'"), false);
  assert.match(source, /const PANEL_ID = 'ai-html-dashboard'/, '左侧面板 id 必须独立');
  assert.match(source, /name: 'main', key: PANEL_ID/, '必须注册左侧面板对应的主面板');
  assert.match(source, /name: 'sidebar\.panellist',[\s\S]*?id: PANEL_ID/, '必须注册左侧栏入口');
  assert.match(source, /function ArtifactsPanelIcon[\s\S]*?<svg[\s\S]*?<\/svg>/, '左侧栏入口必须有图标');
});

test('国际化字典包含左侧 HTML 看板面板的文案', () => {
  for (const locale of ['zh', 'en']) {
    const messages = readJson(`locale/${locale}.json`).messages;
    for (const key of [
      'panelLabel', 'artifactsPageTitle', 'artifactsPageHint', 'artifactsRefresh',
      'artifactsLoading', 'artifactsEmpty', 'artifactsLoadError', 'artifactsRemove', 'artifactsCount',
      'artifactsTabOverview',
    ]) {
      assert.equal(typeof messages[key], 'string', `${locale}.${key}`);
      assert.ok(messages[key].length > 0, `${locale}.${key}`);
    }
  }
  assert.equal(readJson('locale/zh.json').messages.panelLabel, 'HTML 看板');
  assert.equal(readJson('locale/zh.json').messages.artifactsTabOverview, '总览');
  // 左侧面板顶部是「总览 + 每个产物一个 tab」，点开 tab / 预览都在面板内就地加载 iframe，不切换主面板。
  const source = readFileSync(join(root, 'src/client/index.tsx'), 'utf8');
  assert.equal(source.includes('selectPanel'), false, '左侧面板预览不应切换主面板');
  assert.match(source, /t\('artifactsTabOverview'\)/, '面板顶部必须有「总览」tab');
  assert.match(source, /setActiveTab\(artifactTabKey\(item\)\)/, '每个产物应有自己的 tab，点击直接预览');
  assert.match(source, /artifactTitle\(item\)/, '产物 tab 应使用可读报告名');
  assert.match(source, /<iframe/, '当前产物 tab 内应直接渲染 HTML iframe');
});

test('聊天框报告风格选择器：注册到 conversation.input.left，含 7 种风格与默认项', () => {
  const source = readFileSync(join(root, 'src/client/index.tsx'), 'utf8');
  assert.match(source, /name: 'conversation\.input\.left'/, '选择器必须注册到聊天框输入区');
  assert.match(source, /id: 'ai-html-dashboard-report-style'/);
  assert.match(source, /function ReportStyleSelect/);
  assert.match(source, /REPORT_STYLES\.map/);
  assert.match(source, /\/api\/ai-html-dashboard\/style/);
  const messages = readJson('locale/zh.json').messages;
  for (const key of ['styleLabel', 'styleDefault', 'styleSelectHint']) {
    assert.ok(messages[key], key);
  }
  const en = readJson('locale/en.json').messages;
  for (const key of ['styleLabel', 'styleDefault', 'styleSelectHint']) assert.ok(en[key], key);
});

test('报告风格文案：中文界面用中文名，英文界面用英文名', () => {
  const zh = readJson('locale/zh.json').messages;
  const en = readJson('locale/en.json').messages;
  const pairs = [
    ['styleTechBlue', '科技蓝', 'Tech Blue'],
    ['styleAcademicReport', '学术报告风格', 'Academic Report Style'],
    ['styleBlackGoldBusiness', '黑金商务风格', 'Black Gold Business Style'],
    ['styleDataDashboard', '数据看板风格', 'Data Dashboard Style'],
    ['styleComic', '漫画风格', 'Comic Style'],
    ['styleIvoryBusiness', '象牙白商务风格', 'Ivory Business Style'],
    ['styleCyberpunk', '赛博朋克风格', 'Cyberpunk Style'],
  ];
  for (const [id, zhLabel, enLabel] of pairs) {
    assert.equal(zh[id], zhLabel, id);
    assert.equal(en[id], enLabel, id);
  }
  const source = readFileSync(join(root, 'src/client/index.tsx'), 'utf8');
  assert.match(source, /t\(item\.id\)/, '选择器选项文案应跟随界面语言');
});
