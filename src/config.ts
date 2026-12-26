import z from '@deepseek-ai/schemastery';
import {
  DOMERY_BASE_URL,
  PLATFORM_URL_PREFIX,
  TOKEN_PAGE_URL,
} from './fragment.ts';

export const API_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/openapi/open/skills`;
export const OAUTH_AUTHORIZE_URL = `${DOMERY_BASE_URL}/connect/authorize`;
export const OAUTH_TOKEN_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/oauth/token`;

/** 插件配置：profile / 补丁层可覆盖，凭据本身只落在 tokenFile。 */
export const Config = z.object({
  apiUrl: z.string().default(API_URL),
  oauthAuthorizeUrl: z.string().default(OAUTH_AUTHORIZE_URL),
  oauthTokenUrl: z.string().default(OAUTH_TOKEN_URL),
  oauthClientId: z.string().default('deepseek-harness'),
  oauthScope: z.string().default('skills'),
  oauthRedirectUri: z.string().default(''),
  tokenPageUrl: z.string().default(TOKEN_PAGE_URL),
  platformUrlPrefix: z.string().default(PLATFORM_URL_PREFIX),
  tokenFile: z.string().default('~/.dsh/ai-html-dashboard/token'),
  // 与同账号的其他 DSH 插件共存：再次登录会让旧 token 失效，主 token 失效时回退到这里的 token。
  tokenFallbackFiles: z.array(z.string()).default([
    '~/.dsh/ai-dashboard/token',
    '~/.dsh/ai-visual-data-report/token',
  ]),
  pollIntervalMs: z.number().default(5000),
  // 一次 html_report_poll 最长等待 30 分钟；HTML 生成在高峰期可能超过 10 分钟。
  maxWaitMs: z.number().default(1800000),
  requestTimeoutMs: z.number().default(30000),
});

export interface DomeryConfig {
  apiUrl: string;
  oauthAuthorizeUrl: string;
  oauthTokenUrl: string;
  oauthClientId: string;
  oauthScope: string;
  oauthRedirectUri: string;
  tokenPageUrl: string;
  platformUrlPrefix: string;
  tokenFile: string;
  tokenFallbackFiles?: string[];
  pollIntervalMs: number;
  maxWaitMs: number;
  requestTimeoutMs: number;
}
