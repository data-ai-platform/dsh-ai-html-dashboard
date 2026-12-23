import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** 一条已生成的 HTML 看板记录（用于左侧「HTML 看板」面板展示）。 */
export interface StoredHtmlArtifact {
  conversationId: string;
  fileName: string;
  sourcePath: string;
  platformUrl: string;
  /** ISO 时间戳 */
  createdAt: string;
}

const MAX_STORED_ARTIFACTS = 200;

function expandHome(path: string): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return resolve(path);
}

/** 产物记录与 token 放在同一个插件目录下。 */
export function artifactsFileFor(tokenFile: string): string {
  return join(dirname(expandHome(tokenFile)), 'artifacts.json');
}

function normalizeStored(value: unknown): StoredHtmlArtifact | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const root = value as Record<string, unknown>;
  const text = (key: string): string => (typeof root[key] === 'string' ? (root[key] as string).trim() : '');
  const conversationId = text('conversationId');
  const fileName = text('fileName');
  if (!conversationId || !fileName) return undefined;
  return {
    conversationId,
    fileName,
    sourcePath: text('sourcePath'),
    platformUrl: text('platformUrl'),
    createdAt: text('createdAt'),
  };
}

export async function readStoredArtifacts(file: string): Promise<StoredHtmlArtifact[]> {
  try {
    const raw = await readFile(file, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed) ? parsed : (parsed as { artifacts?: unknown } | null)?.artifacts;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeStored).filter((item): item is StoredHtmlArtifact => item !== undefined);
  } catch {
    return [];
  }
}

async function writeStoredArtifacts(file: string, artifacts: StoredHtmlArtifact[]): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ version: 1, artifacts }, null, 2)}\n`, 'utf8');
}

/** 记录一次成功定位的 HTML 产物；同会话同文件名的记录会被更新并移到最前。 */
export async function recordArtifact(
  file: string,
  entry: Omit<StoredHtmlArtifact, 'createdAt'> & { createdAt?: string },
): Promise<StoredHtmlArtifact[]> {
  const current = await readStoredArtifacts(file);
  const next: StoredHtmlArtifact = {
    conversationId: entry.conversationId,
    fileName: entry.fileName,
    sourcePath: entry.sourcePath,
    platformUrl: entry.platformUrl,
    createdAt: entry.createdAt ?? new Date().toISOString(),
  };
  const filtered = current.filter((item) =>
    !(item.conversationId === next.conversationId && item.fileName === next.fileName));
  const artifacts = [next, ...filtered].slice(0, MAX_STORED_ARTIFACTS);
  await writeStoredArtifacts(file, artifacts);
  return artifacts;
}

export async function removeArtifact(
  file: string,
  conversationId: string,
  fileName: string,
): Promise<StoredHtmlArtifact[]> {
  const current = await readStoredArtifacts(file);
  const artifacts = current.filter((item) =>
    !(item.conversationId === conversationId && item.fileName === fileName));
  if (artifacts.length !== current.length) await writeStoredArtifacts(file, artifacts);
  return artifacts;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/**
 * GET  /api/ai-html-dashboard/artifacts                  → { artifacts }
 * DELETE /api/ai-html-dashboard/artifacts?conversationId=&fileName= → { artifacts }
 */
export async function handleDomeryArtifactsApi(
  tokenFile: string,
  request: Request,
): Promise<Response> {
  const file = artifactsFileFor(tokenFile);
  try {
    if (request.method === 'DELETE') {
      const query = new URL(request.url).searchParams;
      const conversationId = (query.get('conversationId') ?? '').trim();
      const fileName = (query.get('fileName') ?? '').trim();
      if (!conversationId || !fileName) {
        return jsonResponse(400, { error: 'invalid_request', message: '缺少会话 ID 或文件名。' });
      }
      const artifacts = await removeArtifact(file, conversationId, fileName);
      return jsonResponse(200, { artifacts });
    }
    const artifacts = await readStoredArtifacts(file);
    return jsonResponse(200, { artifacts });
  } catch (error) {
    return jsonResponse(500, {
      error: 'artifacts_failed',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
