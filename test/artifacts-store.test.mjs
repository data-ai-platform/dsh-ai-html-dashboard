import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  artifactsFileFor,
  handleDomeryArtifactsApi,
  readStoredArtifacts,
  recordArtifact,
  removeArtifact,
} from '../src/artifacts-store.ts';

const dir = await mkdtemp(join(tmpdir(), 'domery-artifacts-test-'));
const tokenFile = join(dir, 'token');
const file = artifactsFileFor(tokenFile);

test.after(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('artifactsFileFor：记录文件与 token 放在同一个插件目录', () => {
  assert.equal(file, join(dir, 'artifacts.json'));
});

test('recordArtifact：落盘、去重、移到最前并保留时间戳', async () => {
  await rm(file, { force: true });
  await recordArtifact(file, {
    conversationId: 'conv-1',
    fileName: 'report-a.html',
    sourcePath: 'reports/report-a.html',
    platformUrl: 'https://domery.ai/ai-chat?conversation=conv-1',
    createdAt: '2026-12-23T07:00:00.000Z',
  });
  await recordArtifact(file, {
    conversationId: 'conv-2',
    fileName: 'report-b.html',
    sourcePath: 'report-b.html',
    platformUrl: 'https://domery.ai/ai-chat?conversation=conv-2',
    createdAt: '2026-12-23T07:01:00.000Z',
  });
  await recordArtifact(file, {
    conversationId: 'conv-1',
    fileName: 'report-a.html',
    sourcePath: 'reports/report-a-v2.html',
    platformUrl: 'https://domery.ai/ai-chat?conversation=conv-1',
    createdAt: '2026-12-23T07:02:00.000Z',
  });

  const stored = await readStoredArtifacts(file);
  assert.deepEqual(stored.map((item) => item.fileName), ['report-a.html', 'report-b.html']);
  assert.equal(stored[0].sourcePath, 'reports/report-a-v2.html');
  assert.equal(stored[0].createdAt, '2026-12-23T07:02:00.000Z');
  assert.equal(stored[1].conversationId, 'conv-2');

  const raw = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(raw.version, 1);
  assert.equal(raw.artifacts.length, 2);
});

test('readStoredArtifacts：缺失、损坏或字段不全时降级为空列表/跳过', async () => {
  await rm(file, { force: true });
  assert.deepEqual(await readStoredArtifacts(file), []);

  await writeFile(file, 'not json', 'utf8');
  assert.deepEqual(await readStoredArtifacts(file), []);

  await writeFile(file, JSON.stringify({
    artifacts: [
      { conversationId: 'c-1', fileName: 'ok.html' },
      { conversationId: 'c-2' },
      null,
      { conversationId: 'c-3', fileName: 'good.html', platformUrl: 'u', createdAt: 't' },
    ],
  }), 'utf8');
  const stored = await readStoredArtifacts(file);
  assert.deepEqual(stored.map((item) => item.fileName), ['ok.html', 'good.html']);
  assert.equal(stored[0].sourcePath, '');
});

test('removeArtifact：按会话 + 文件名移除', async () => {
  await rm(file, { force: true });
  await recordArtifact(file, { conversationId: 'c-1', fileName: 'a.html', sourcePath: 'a.html', platformUrl: 'u' });
  await recordArtifact(file, { conversationId: 'c-1', fileName: 'b.html', sourcePath: 'b.html', platformUrl: 'u' });
  const left = await removeArtifact(file, 'c-1', 'a.html');
  assert.deepEqual(left.map((item) => item.fileName), ['b.html']);
  assert.equal((await readStoredArtifacts(file)).length, 1);
});

test('handleDomeryArtifactsApi：GET 列表、DELETE 移除、缺参数返回 400', async () => {
  await rm(file, { force: true });
  await recordArtifact(file, { conversationId: 'conv-9', fileName: 'dash.html', sourcePath: 'dash.html', platformUrl: 'u' });

  const list = await handleDomeryArtifactsApi(tokenFile, new Request('http://127.0.0.1/api/ai-html-dashboard/artifacts'));
  assert.equal(list.status, 200);
  const listBody = await list.json();
  assert.equal(listBody.artifacts.length, 1);
  assert.equal(listBody.artifacts[0].fileName, 'dash.html');

  const bad = await handleDomeryArtifactsApi(tokenFile, new Request('http://127.0.0.1/api/ai-html-dashboard/artifacts?conversationId=conv-9', {
    method: 'DELETE',
  }));
  assert.equal(bad.status, 400);

  const removed = await handleDomeryArtifactsApi(tokenFile, new Request(
    'http://127.0.0.1/api/ai-html-dashboard/artifacts?conversationId=conv-9&fileName=dash.html',
    { method: 'DELETE' },
  ));
  assert.equal(removed.status, 200);
  assert.deepEqual((await removed.json()).artifacts, []);
});
