/**
 * 数据平台 token 校验：启动与插件页状态检查共用同一份校验逻辑。
 * 只判断 token 是否还能调通数据平台，不保存状态、不注册 UI。
 */
import { makeDomeryApi } from './api.ts';
import type { DomeryConfig } from './config.ts';

/**
 * 用最轻的接口（repoList）确认 token 仍然可用。
 * 鉴权失败会抛 DomeryApiError('auth')，网络问题抛 network/timeout/ssl，
 * 由调用方决定如何展示（见 oauth.ts 的 status()）。
 */
export function createDomeryTokenVerifier(config: DomeryConfig): (token: string) => Promise<void> {
  return async (token: string): Promise<void> => {
    const api = makeDomeryApi({
      apiUrl: config.apiUrl,
      fileUploadUrl: config.fileUploadUrl,
      token,
      timeoutMs: config.requestTimeoutMs,
      fileUploadTimeoutMs: config.fileUploadTimeoutMs,
    });
    await api.repoList();
  };
}
