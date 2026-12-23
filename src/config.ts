import z from '@deepseek-ai/schemastery';
import {
  DOMERY_BASE_URL,
  KNOWLEDGE_PAGE_URL,
  PLATFORM_URL_PREFIX,
  TOKEN_PAGE_URL,
} from './fragment.ts';

export const API_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/openapi/open/skills`;
export const FILE_UPLOAD_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/openapi/open/file_upload`;
export const OAUTH_AUTHORIZE_URL = `${DOMERY_BASE_URL}/connect/authorize`;
export const OAUTH_TOKEN_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/oauth/token`;

/** 插件配置：profile / 补丁层可覆盖，凭据本身只落在 tokenFile。 */
export const Config = z.object({
  apiUrl: z.string().default(API_URL),
  fileUploadUrl: z.string().default(FILE_UPLOAD_URL),
  oauthAuthorizeUrl: z.string().default(OAUTH_AUTHORIZE_URL),
  oauthTokenUrl: z.string().default(OAUTH_TOKEN_URL),
  oauthClientId: z.string().default('deepseek-harness'),
  oauthScope: z.string().default('skills'),
  oauthRedirectUri: z.string().default(''),
  tokenPageUrl: z.string().default(TOKEN_PAGE_URL),
  knowledgeUrl: z.string().default(KNOWLEDGE_PAGE_URL),
  platformUrlPrefix: z.string().default(PLATFORM_URL_PREFIX),
  tokenFile: z.string().default('~/.dsh/ai-html-dashboard/token'),
  pollIntervalMs: z.number().default(5000),
  // 一次 poll 最长等待 30 分钟；PPT / HTML / 插画报告在高峰期可能超过 10 分钟。
  maxWaitMs: z.number().default(1800000),
  requestTimeoutMs: z.number().default(30000),
  fileUploadTimeoutMs: z.number().default(120000),
  repoPreviewLimit: z.number().default(20),
  workspaceFilePreviewLimit: z.number().default(30),
  datasourceRegisterTimeoutMs: z.number().default(180000),
});

export interface DomeryConfig {
  apiUrl: string;
  fileUploadUrl: string;
  oauthAuthorizeUrl: string;
  oauthTokenUrl: string;
  oauthClientId: string;
  oauthScope: string;
  oauthRedirectUri: string;
  tokenPageUrl: string;
  knowledgeUrl: string;
  platformUrlPrefix: string;
  tokenFile: string;
  pollIntervalMs: number;
  maxWaitMs: number;
  requestTimeoutMs: number;
  fileUploadTimeoutMs: number;
  repoPreviewLimit: number;
  workspaceFilePreviewLimit: number;
  datasourceRegisterTimeoutMs: number;
}
