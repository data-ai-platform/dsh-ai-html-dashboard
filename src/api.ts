/** 数据平台 OpenAPI 客户端：单 endpoint POST + action/params，fetch 可注入便于测试。 */
import { classifyMessage, sslFromReason, type ApiErrorKind } from './fragment.ts';

export interface DomeryClientConfig {
  apiUrl: string;
  token: string;
  timeoutMs: number;
}

export type DomeryResult = {
  code?: number;
  message?: string;
  data?: unknown;
  [key: string]: unknown;
};

export class DomeryApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly httpStatus?: number;
  readonly traceId?: string;

  constructor(kind: ApiErrorKind, message: string, httpStatus?: number, traceId?: string) {
    super(message);
    this.name = 'DomeryApiError';
    this.kind = kind;
    this.httpStatus = httpStatus;
    this.traceId = traceId;
  }
}

export interface NewConversationParams {
  content: string;
  conversation_id?: string;
}

/** action=new 固定使用的模型参数。 */
export const NEW_CONVERSATION_FIXED_PARAMS = {
  model_id: '20210',
  thinking_enabled: false,
} as const;

export interface DomeryApi {
  newConversation(params: NewConversationParams): Promise<DomeryResult>;
  listMessages(conversationId: string): Promise<DomeryResult>;
  workspaceFiles(conversationId: string): Promise<DomeryResult>;
  /** 仅用于校验 token 是否仍有效，不对外暴露知识库能力。 */
  verifyToken(): Promise<DomeryResult>;
}

export function makeDomeryApi(
  config: DomeryClientConfig,
  fetchImpl: typeof fetch = fetch,
  outerSignal?: AbortSignal,
): DomeryApi {
  async function post(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<DomeryResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('request timeout')), timeoutMs);
    const onOuterAbort = () => controller.abort(outerSignal?.reason);
    if (outerSignal?.aborted) controller.abort(outerSignal.reason);
    else outerSignal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const response = await fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });

      let body = '';
      try {
        body = typeof response.text === 'function'
          ? await response.text()
          : JSON.stringify(await response.json());
      } catch {
        body = '';
      }

      if (!response.ok) {
        const detail = `HTTP ${response.status}${body ? `; body=${body.slice(0, 500)}` : ''}`;
        const kind: ApiErrorKind = response.status === 401 || response.status === 403
          ? 'auth'
          : classifyMessage(body) === 'auth' ? 'auth' : 'business';
        throw new DomeryApiError(kind, detail, response.status);
      }

      let result: DomeryResult;
      try {
        result = JSON.parse(body) as DomeryResult;
      } catch {
        throw new DomeryApiError('business', `响应不是合法 JSON：${body.slice(0, 200)}`);
      }
      const code = result.code;
      const traceId = typeof result.traceId === 'string' ? result.traceId : undefined;
      if (typeof code === 'number' && code !== 0) {
        const message = String(result.message ?? result.msg ?? '');
        throw new DomeryApiError(
          classifyMessage(message),
          `code=${code}, message=${message}${traceId ? `, traceId=${traceId}` : ''}`,
          undefined,
          traceId,
        );
      }
      return result;
    } catch (error) {
      if (error instanceof DomeryApiError) throw error;
      const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      if (sslFromReason(reason)) throw new DomeryApiError('ssl', reason);
      if (controller.signal.aborted && !outerSignal?.aborted) throw new DomeryApiError('timeout', reason);
      throw new DomeryApiError('network', reason);
    } finally {
      clearTimeout(timeout);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    }
  }

  function request(action: string, params: Record<string, unknown>): Promise<DomeryResult> {
    return post(config.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({ action, params }),
    }, config.timeoutMs);
  }

  return {
    newConversation: (params) => request('new', {
      ...(params as unknown as Record<string, unknown>),
      ...NEW_CONVERSATION_FIXED_PARAMS,
    }),
    listMessages: (conversationId) => request('list', {
      conversation_id: conversationId,
      only_summary: true,
    }),
    workspaceFiles: (conversationId) => request('workspace_files', {
      conversation_id: conversationId,
    }),
    verifyToken: () => request('repo_list', {}),
  };
}
