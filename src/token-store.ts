import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DomeryApiError } from './api.ts';

export interface TokenConfig {
  tokenFile: string;
  /** 同一账号在其他 DSH 插件里保存的 token 文件（兜底，按最近写入优先尝试）。 */
  tokenFallbackFiles?: string[];
}

export interface TokenCandidate {
  token: string;
  file: string;
  primary: boolean;
}

/** 还没有任何可用的 token（主 token 和其他插件 token 都缺失）。 */
export class TokenMissingError extends Error {
  constructor() {
    super('还没有登录，请先登录后重试。');
    this.name = 'TokenMissingError';
  }
}

function expandHome(path: string): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/')) return join(homedir(), path.slice(2));
  return resolve(path);
}

export async function readTokenFile(path: string): Promise<string> {
  try {
    return (await readFile(expandHome(path), 'utf8')).trim();
  } catch {
    return '';
  }
}

export async function writeTokenFile(path: string, token: string): Promise<void> {
  const file = expandHome(path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, token, { encoding: 'utf8', mode: 0o600 });
  await chmod(file, 0o600).catch(() => undefined);
}

/**
 * 主 token 优先；其他 DSH 插件保存的同平台 token 作为兜底。
 * 数据平台在再次登录后可能让旧 token 失效，而多个插件各自保存一份 token；
 * 按“最近写入优先”排列，避免一个插件重新登录后另一个插件立刻报 131202。
 */
export async function readTokenCandidates(config: TokenConfig): Promise<TokenCandidate[]> {
  const primaryFile = expandHome(config.tokenFile);
  const seen = new Set<string>();
  const candidates: TokenCandidate[] = [];
  const add = (file: string, token: string, primary: boolean): void => {
    const trimmed = token.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    candidates.push({ token: trimmed, file, primary });
  };
  add(primaryFile, await readTokenFile(primaryFile), true);

  const fallback: { file: string; token: string; mtime: number }[] = [];
  for (const raw of config.tokenFallbackFiles ?? []) {
    const file = expandHome(raw);
    if (file === primaryFile) continue;
    const token = await readTokenFile(file);
    if (!token) continue;
    const info = await stat(file).catch(() => undefined);
    fallback.push({ file, token, mtime: info?.mtimeMs ?? 0 });
  }
  fallback.sort((a, b) => b.mtime - a.mtime);
  for (const item of fallback) add(item.file, item.token, false);
  return candidates;
}

export async function hasAnyToken(config: TokenConfig): Promise<boolean> {
  return (await readTokenCandidates(config)).length > 0;
}

/**
 * 用主 token 调用接口；仅在鉴权失败时依次尝试其他插件的同平台 token，
 * 成功后把可用 token 回写为主 token。其他错误立即抛出，不重试写操作。
 */
export async function withTokenFallback<T>(
  config: TokenConfig,
  run: (token: string) => Promise<T>,
): Promise<T> {
  const candidates = await readTokenCandidates(config);
  if (candidates.length === 0) throw new TokenMissingError();
  let lastAuthError: DomeryApiError | undefined;
  for (const candidate of candidates) {
    try {
      const result = await run(candidate.token);
      if (!candidate.primary) {
        await writeTokenFile(config.tokenFile, candidate.token).catch(() => undefined);
      }
      return result;
    } catch (error) {
      if (error instanceof DomeryApiError && error.kind === 'auth') {
        lastAuthError = error;
        continue;
      }
      throw error;
    }
  }
  throw lastAuthError ?? new TokenMissingError();
}
