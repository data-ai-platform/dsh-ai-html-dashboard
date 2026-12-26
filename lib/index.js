import z from "@deepseek-ai/schemastery";
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { BUNDLED_SKILL_RANK } from "@deepseek-ai/dsh-skill";
import { defineTool } from "@deepseek-ai/dsh-tools";

//#region src/fragment.ts
/**
* 数据平台插件的共享契约层：Node 端、浏览器端、测试三方共用的纯函数。
* 本插件只负责把数据报告结论生成 HTML。
* 这里不 import 任何 Node 内置模块，保证浏览器沙箱可直接打包。
*/
/**
* 环境域名：默认生产域名 https://domery.ai，构建时可通过 DOMERY_BASE_URL 注入（tsdown define）。
*/
const DOMERY_BASE_URL = "https://domery.ai".replace(/\/+$/, "");
const TOKEN_PAGE_URL = `${DOMERY_BASE_URL}/skills-token`;
const PLATFORM_URL_PREFIX = `${DOMERY_BASE_URL}/ai-chat?conversation=`;
const AUTH_KEYWORDS = [
	"unauthorized",
	"unauthenticated",
	"forbidden",
	"token",
	"expired",
	"access_token",
	"未授权",
	"未登录",
	"鉴权",
	"登录已过期",
	"无权限",
	"权限不足"
];
const AUTH_SERVICE_DOWN_KEYWORDS = [
	"鉴权服务",
	"鉴权不可用",
	"auth service",
	"auth_service",
	"暂时不可用",
	"服务不可用",
	"unavailable",
	"try again later"
];
const SSL_KEYWORDS = [
	"ssl",
	"certificate",
	"cert_",
	"tls",
	"self signed",
	"self-signed",
	"unable to get local issuer",
	"证书",
	"ssl_verify"
];
function asRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function asArray(value) {
	return Array.isArray(value) ? value : [];
}
function asString(value) {
	if (typeof value === "string") return value.trim();
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return "";
}
function firstString(obj, keys) {
	for (const key of keys) {
		const value = asString(obj[key]);
		if (value) return value;
	}
	return "";
}
function firstArray(obj, keys) {
	for (const key of keys) if (Array.isArray(obj[key])) return obj[key];
	return [];
}
function normalizeWorkspaceFiles(raw) {
	const root = asRecord(raw);
	const data = root.data ?? root;
	const files = [];
	const walk = (entries, prefix) => {
		for (const entry of entries) {
			const node = asRecord(entry);
			const name$1 = firstString(node, [
				"name",
				"fileName",
				"filename",
				"title"
			]);
			const children = firstArray(node, [
				"children",
				"files",
				"nodes",
				"items"
			]);
			const type = asString(node.type).toLowerCase();
			const path = prefix && name$1 ? `${prefix}/${name$1}` : name$1;
			if (type === "folder" || type === "directory" || children.length > 0 && type !== "file") {
				walk(children, path);
				continue;
			}
			const fileUrl = firstString(node, [
				"fileUrl",
				"file_url",
				"url",
				"downloadUrl",
				"download_url"
			]);
			if (name$1 || fileUrl) files.push({
				path: path || name$1,
				name: name$1 || "未命名文件",
				fileUrl
			});
		}
	};
	if (Array.isArray(data)) walk(data, "");
	else walk(firstArray(asRecord(data), [
		"files",
		"tree",
		"children",
		"list"
	]), "");
	return files;
}
function conversationIdFrom(result) {
	const root = asRecord(result);
	const data = asRecord(root.data ?? root);
	const conversation = asRecord(data.conversation ?? root.conversation);
	return firstString(root, [
		"conversation_id",
		"conversationId",
		"id"
	]) || firstString(data, [
		"conversation_id",
		"conversationId",
		"id",
		"conversation_uuid"
	]) || firstString(conversation, [
		"conversation_id",
		"conversationId",
		"id"
	]);
}
function messageIdFrom(result) {
	const root = asRecord(result);
	const data = asRecord(root.data ?? root);
	return firstString(root, ["message_id", "messageId"]) || firstString(data, ["message_id", "messageId"]);
}
function messageTypeOf(root) {
	return asString(root.message_type ?? root.messageType ?? root.role).toLowerCase();
}
function messageIdOf(root) {
	return firstString(root, [
		"message_id",
		"messageId",
		"id"
	]);
}
/** 只把 system/assistant 消息当作回答；优先等待最后一条用户消息之后的那条回答。 */
function lastCompletedMessage(result, expectedMessageId) {
	const messages = asArray(asRecord(asRecord(result).data).messages ?? asRecord(result).data).map(asRecord);
	const completed = (message) => {
		if (asString(message.status) !== "0" && message.status !== 0) return void 0;
		return {
			content: firstString(message, [
				"content",
				"text",
				"answer",
				"summary"
			]),
			messageId: messageIdOf(message)
		};
	};
	if (expectedMessageId) {
		const target = messages.find((message) => messageIdOf(message) === expectedMessageId);
		return target ? completed(target) : void 0;
	}
	if (!messages.some((message) => messageTypeOf(message) !== "")) {
		const last = messages.at(-1);
		return last ? completed(last) : void 0;
	}
	let lastUser = -1;
	for (let index = messages.length - 1; index >= 0; index -= 1) if (messageTypeOf(messages[index]) === "user") {
		lastUser = index;
		break;
	}
	let targetIndex = -1;
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const type = messageTypeOf(messages[index]);
		if (type !== "system" && type !== "assistant") continue;
		if (lastUser >= 0 && index < lastUser) break;
		targetIndex = index;
		break;
	}
	if (targetIndex < 0) {
		if (lastUser >= 0) return void 0;
		for (let index = messages.length - 1; index >= 0; index -= 1) {
			const type = messageTypeOf(messages[index]);
			if (type === "system" || type === "assistant") {
				targetIndex = index;
				break;
			}
		}
	}
	return targetIndex < 0 ? void 0 : completed(messages[targetIndex]);
}
function basenameOfPath(path) {
	const segments = path.trim().replace(/[?#].*$/u, "").split(/[\\/]/u);
	return segments[segments.length - 1] ?? "";
}
const HTML_EXTENSIONS = [".html", ".htm"];
function artifactExtensionOf(name$1) {
	const base = basenameOfPath(name$1).toLowerCase();
	const index = base.lastIndexOf(".");
	return index < 0 ? "" : base.slice(index);
}
function fileHasHtmlExtension(file) {
	return [file.name, file.path].some((name$1) => {
		const extension = artifactExtensionOf(name$1);
		return extension !== "" && HTML_EXTENSIONS.includes(extension);
	});
}
function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/**
* 在会话产物里找 HTML：优先选文件名出现在结论里的那个，
* 多个候选时取结论里最后出现的文件；只有一个候选时直接使用。
*/
function selectArtifactFile(files, conclusion) {
	const haystack = conclusion.toLowerCase();
	const candidates = files.filter(fileHasHtmlExtension);
	if (candidates.length === 0) return void 0;
	const namedCandidates = candidates.flatMap((file, index) => {
		return [...new Set([file.name, basenameOfPath(file.path)].filter((name$1) => name$1 !== "").map((name$1) => name$1.toLowerCase()))].map((name$1) => ({
			name: name$1,
			file,
			index
		}));
	});
	if (namedCandidates.length > 0) {
		namedCandidates.sort((a, b) => b.name.length - a.name.length || a.index - b.index);
		const uniqueNames = [...new Map(namedCandidates.map((entry) => [entry.name, entry])).values()];
		const pattern = uniqueNames.map((entry) => escapeRegExp(entry.name)).join("|");
		const regex = new RegExp(pattern, "g");
		let match;
		let found;
		while ((match = regex.exec(haystack)) !== null) {
			const entry = uniqueNames.find((candidate) => candidate.name === match?.[0]);
			if (entry && (!found || match.index >= found.foundAt)) found = {
				file: entry.file,
				index: entry.index,
				foundAt: match.index
			};
		}
		if (found) return {
			file: found.file,
			matchedInConclusion: true
		};
	}
	if (candidates.length === 1) return {
		file: candidates[0],
		matchedInConclusion: false
	};
}
function classifyMessage(message) {
	const lower = message.toLowerCase();
	if (AUTH_SERVICE_DOWN_KEYWORDS.some((k) => lower.includes(k))) return "auth-service";
	if (AUTH_KEYWORDS.some((k) => lower.includes(k))) return "auth";
	return "business";
}
function sslFromReason(reason) {
	const lower = reason.toLowerCase();
	return SSL_KEYWORDS.some((k) => lower.includes(k));
}
function platformUrl(prefix, conversationId) {
	return conversationId ? `${prefix}${encodeURIComponent(conversationId)}` : prefix;
}
function isHtmlArtifactType(value) {
	return value === "html";
}
function domeryMetaFrom(meta) {
	const root = asRecord(meta);
	const kind = asString(root.kind);
	if (kind === "domery-token") return {
		kind,
		tokenFile: asString(root.tokenFile),
		hasToken: root.hasToken === true
	};
	if (kind === "domery-oauth") return {
		kind,
		status: [
			"pending",
			"authorized",
			"failed",
			"expired",
			"none"
		].includes(root.status) ? root.status : "none",
		authorizeUrl: asString(root.authorizeUrl),
		message: asString(root.message),
		detail: asString(root.detail),
		source: asString(root.source)
	};
	if (kind === "domery-artifact-request") {
		if (!isHtmlArtifactType(root.artifactType)) return void 0;
		return {
			kind,
			artifactType: "html",
			conversationId: asString(root.conversationId),
			messageId: asString(root.messageId),
			platformUrl: asString(root.platformUrl),
			followup: root.followup === true
		};
	}
	if (kind === "domery-artifact") {
		if (!isHtmlArtifactType(root.artifactType)) return void 0;
		return {
			kind,
			artifactType: "html",
			fileName: asString(root.fileName),
			sourcePath: asString(root.sourcePath),
			conversationId: asString(root.conversationId),
			platformUrl: asString(root.platformUrl),
			message: asString(root.message),
			source: asString(root.source)
		};
	}
	if (kind === "domery-poll") return {
		kind,
		conversationId: asString(root.conversationId),
		platformUrl: asString(root.platformUrl),
		status: [
			"complete",
			"pending",
			"timeout",
			"error"
		].includes(root.status) ? root.status : "error",
		content: asString(root.content),
		attempts: typeof root.attempts === "number" ? root.attempts : 0,
		waitedMs: typeof root.waitedMs === "number" ? root.waitedMs : 0,
		message: asString(root.message)
	};
	if (kind === "domery-error") return {
		kind,
		tool: asString(root.tool),
		message: asString(root.message),
		errorKind: asString(root.errorKind),
		tokenPageUrl: asString(root.tokenPageUrl)
	};
}

//#endregion
//#region src/config.ts
const API_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/openapi/open/skills`;
const OAUTH_AUTHORIZE_URL = `${DOMERY_BASE_URL}/connect/authorize`;
const OAUTH_TOKEN_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/oauth/token`;
/** 插件配置：profile / 补丁层可覆盖，凭据本身只落在 tokenFile。 */
const Config = z.object({
	apiUrl: z.string().default(API_URL),
	oauthAuthorizeUrl: z.string().default(OAUTH_AUTHORIZE_URL),
	oauthTokenUrl: z.string().default(OAUTH_TOKEN_URL),
	oauthClientId: z.string().default("deepseek-harness"),
	oauthScope: z.string().default("skills"),
	oauthRedirectUri: z.string().default(""),
	tokenPageUrl: z.string().default(TOKEN_PAGE_URL),
	platformUrlPrefix: z.string().default(PLATFORM_URL_PREFIX),
	tokenFile: z.string().default("~/.dsh/ai-html-dashboard/token"),
	tokenFallbackFiles: z.array(z.string()).default(["~/.dsh/ai-dashboard/token", "~/.dsh/ai-visual-data-report/token"]),
	pollIntervalMs: z.number().default(5e3),
	maxWaitMs: z.number().default(18e5),
	requestTimeoutMs: z.number().default(3e4)
});

//#endregion
//#region src/api.ts
/** 数据平台 OpenAPI 客户端：单 endpoint POST + action/params，fetch 可注入便于测试。 */
var DomeryApiError = class extends Error {
	kind;
	httpStatus;
	traceId;
	constructor(kind, message, httpStatus, traceId) {
		super(message);
		this.name = "DomeryApiError";
		this.kind = kind;
		this.httpStatus = httpStatus;
		this.traceId = traceId;
	}
};
/** action=new 固定使用的模型参数。 */
const NEW_CONVERSATION_FIXED_PARAMS = {
	model_id: "20210",
	thinking_enabled: false
};
function makeDomeryApi(config, fetchImpl = fetch, outerSignal) {
	async function post(url, init, timeoutMs) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(/* @__PURE__ */ new Error("request timeout")), timeoutMs);
		const onOuterAbort = () => controller.abort(outerSignal?.reason);
		if (outerSignal?.aborted) controller.abort(outerSignal.reason);
		else outerSignal?.addEventListener("abort", onOuterAbort, { once: true });
		try {
			const response = await fetchImpl(url, {
				...init,
				signal: controller.signal
			});
			let body = "";
			try {
				body = typeof response.text === "function" ? await response.text() : JSON.stringify(await response.json());
			} catch {
				body = "";
			}
			if (!response.ok) {
				const detail = `HTTP ${response.status}${body ? `; body=${body.slice(0, 500)}` : ""}`;
				throw new DomeryApiError(response.status === 401 || response.status === 403 ? "auth" : classifyMessage(body) === "auth" ? "auth" : "business", detail, response.status);
			}
			let result;
			try {
				result = JSON.parse(body);
			} catch {
				throw new DomeryApiError("business", `响应不是合法 JSON：${body.slice(0, 200)}`);
			}
			const code = result.code;
			const traceId = typeof result.traceId === "string" ? result.traceId : void 0;
			if (typeof code === "number" && code !== 0) {
				const message = String(result.message ?? result.msg ?? "");
				throw new DomeryApiError(classifyMessage(message), `code=${code}, message=${message}${traceId ? `, traceId=${traceId}` : ""}`, void 0, traceId);
			}
			return result;
		} catch (error) {
			if (error instanceof DomeryApiError) throw error;
			const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
			if (sslFromReason(reason)) throw new DomeryApiError("ssl", reason);
			if (controller.signal.aborted && !outerSignal?.aborted) throw new DomeryApiError("timeout", reason);
			throw new DomeryApiError("network", reason);
		} finally {
			clearTimeout(timeout);
			outerSignal?.removeEventListener("abort", onOuterAbort);
		}
	}
	function request(action, params) {
		return post(config.apiUrl, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${config.token}`
			},
			body: JSON.stringify({
				action,
				params
			})
		}, config.timeoutMs);
	}
	return {
		newConversation: (params) => request("new", {
			...params,
			...NEW_CONVERSATION_FIXED_PARAMS
		}),
		listMessages: (conversationId) => request("list", {
			conversation_id: conversationId,
			only_summary: true
		}),
		workspaceFiles: (conversationId) => request("workspace_files", { conversation_id: conversationId }),
		verifyToken: () => request("repo_list", {})
	};
}

//#endregion
//#region src/account.ts
/**
* 数据平台 token 校验：启动与插件页状态检查共用同一份校验逻辑。
* 只判断 token 是否还能调通数据平台，不保存状态、不注册 UI。
*/
/**
* 用一个轻量的只读接口确认 token 仍然可用。
* 鉴权失败会抛 DomeryApiError('auth')，网络问题抛 network/timeout/ssl，
* 由调用方决定如何展示（见 oauth.ts 的 status()）。
*/
function createDomeryTokenVerifier(config) {
	return async (token) => {
		await makeDomeryApi({
			apiUrl: config.apiUrl,
			token,
			timeoutMs: config.requestTimeoutMs
		}).verifyToken();
	};
}

//#endregion
//#region src/token-store.ts
/** 还没有任何可用的 token（主 token 和其他插件 token 都缺失）。 */
var TokenMissingError = class extends Error {
	constructor() {
		super("还没有登录，请先登录后重试。");
		this.name = "TokenMissingError";
	}
};
function expandHome$2(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return resolve(path);
}
async function readTokenFile(path) {
	try {
		return (await readFile(expandHome$2(path), "utf8")).trim();
	} catch {
		return "";
	}
}
async function writeTokenFile(path, token) {
	const file = expandHome$2(path);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, token, {
		encoding: "utf8",
		mode: 384
	});
	await chmod(file, 384).catch(() => void 0);
}
/**
* 主 token 优先；其他 DSH 插件保存的同平台 token 作为兜底。
* 数据平台在再次登录后可能让旧 token 失效，而多个插件各自保存一份 token；
* 按“最近写入优先”排列，避免一个插件重新登录后另一个插件立刻报 131202。
*/
async function readTokenCandidates(config) {
	const primaryFile = expandHome$2(config.tokenFile);
	const seen = /* @__PURE__ */ new Set();
	const candidates = [];
	const add = (file, token, primary) => {
		const trimmed = token.trim();
		if (!trimmed || seen.has(trimmed)) return;
		seen.add(trimmed);
		candidates.push({
			token: trimmed,
			file,
			primary
		});
	};
	add(primaryFile, await readTokenFile(primaryFile), true);
	const fallback = [];
	for (const raw of config.tokenFallbackFiles ?? []) {
		const file = expandHome$2(raw);
		if (file === primaryFile) continue;
		const token = await readTokenFile(file);
		if (!token) continue;
		const info = await stat(file).catch(() => void 0);
		fallback.push({
			file,
			token,
			mtime: info?.mtimeMs ?? 0
		});
	}
	fallback.sort((a, b) => b.mtime - a.mtime);
	for (const item of fallback) add(item.file, item.token, false);
	return candidates;
}
async function hasAnyToken(config) {
	return (await readTokenCandidates(config)).length > 0;
}
/**
* 用主 token 调用接口；仅在鉴权失败时依次尝试其他插件的同平台 token，
* 成功后把可用 token 回写为主 token。其他错误立即抛出，不重试写操作。
*/
async function withTokenFallback(config, run) {
	const candidates = await readTokenCandidates(config);
	if (candidates.length === 0) throw new TokenMissingError();
	let lastAuthError;
	for (const candidate of candidates) try {
		const result = await run(candidate.token);
		if (!candidate.primary) await writeTokenFile(config.tokenFile, candidate.token).catch(() => void 0);
		return result;
	} catch (error) {
		if (error instanceof DomeryApiError && error.kind === "auth") {
			lastAuthError = error;
			continue;
		}
		throw error;
	}
	throw lastAuthError ?? new TokenMissingError();
}

//#endregion
//#region src/oauth.ts
/** 数据平台授权（授权码 + PKCE）登录流程。 */
const DEFAULT_CALLBACK_PATH = "/ai-html-dashboard/oauth/callback";
const ATTEMPT_TTL_MS = 600 * 1e3;
const LOGIN_WAIT_MS = 5 * 1e3;
/** token 服务端校验结果缓存时长：启动一次、插件页打开一次即可，不必每次轮询都打接口。 */
const VERIFY_TTL_MS = 60 * 1e3;
const PAGE_TEXT = {
	zh: {
		invalidRequestTitle: "授权请求无效",
		invalidRequestMessage: "请返回 DSH 重新发起授权。",
		callbackNotFoundTitle: "未找到授权回调",
		callbackNotFoundMessage: "请返回 DSH 重新发起授权。",
		expiredTitle: "授权请求已失效",
		expiredMessage: "可能是 DSH 重启过，或已经在 DSH 里重新发起了授权。请返回 DSH 重新点击登录。",
		incompleteTitle: "授权未完成",
		incompleteMessage: "授权被拒绝或失败，请返回 DSH 重新发起授权。",
		missingCodeTitle: "授权请求无效",
		missingCodeMessage: "回调缺少 code，请返回 DSH 重新发起授权。",
		successTitle: "授权成功",
		successMessage: "可以关闭此页面，并返回 DSH 继续使用。",
		failedTitle: "授权失败",
		failedMessage: (reason) => `授权失败，请返回 DSH 重试：${reason}`,
		returnLink: "返回 DSH 客户端",
		returnWebLink: "或在新标签页打开 DSH Web"
	},
	en: {
		invalidRequestTitle: "Invalid authorization request",
		invalidRequestMessage: "Return to DSH and start the authorization again.",
		callbackNotFoundTitle: "Authorization callback not found",
		callbackNotFoundMessage: "Return to DSH and start the authorization again.",
		expiredTitle: "Authorization request expired",
		expiredMessage: "DSH may have restarted, or a newer authorization was started. Return to DSH and start the authorization again.",
		incompleteTitle: "Authorization not completed",
		incompleteMessage: "Authorization was denied or failed. Return to DSH and start again.",
		missingCodeTitle: "Invalid authorization request",
		missingCodeMessage: "The callback is missing an authorization code. Return to DSH and start again.",
		successTitle: "Authorization succeeded",
		successMessage: "You can close this page and return to DSH.",
		failedTitle: "Authorization failed",
		failedMessage: (reason) => `Authorization failed. Return to DSH and try again: ${reason}`,
		returnLink: "Return to DSH app",
		returnWebLink: "or open DSH Web in a new tab"
	}
};
function pageLocale(value) {
	return typeof value === "string" && value.toLowerCase().startsWith("en") ? "en" : "zh";
}
function codeChallenge(verifier) {
	return createHash("sha256").update(verifier).digest("base64url");
}
function escapeHtml(value) {
	return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;").replaceAll("'", "&#39;");
}
function callbackPathOf(redirectUri) {
	if (!redirectUri) return DEFAULT_CALLBACK_PATH;
	try {
		return new URL(redirectUri).pathname || DEFAULT_CALLBACK_PATH;
	} catch {
		return DEFAULT_CALLBACK_PATH;
	}
}
function originOf(getOrigin) {
	if (!getOrigin) return void 0;
	try {
		const value = getOrigin();
		if (!value) return void 0;
		const url = new URL(value);
		if (!url.hostname || url.username || url.password) return void 0;
		return url.origin;
	} catch {
		return;
	}
}
function buildAuthorizeUrl(config, redirectUri, state, challenge) {
	const url = new URL(config.oauthAuthorizeUrl);
	url.searchParams.set("client_id", config.oauthClientId);
	url.searchParams.set("redirect_uri", redirectUri);
	url.searchParams.set("response_type", "code");
	url.searchParams.set("scope", config.oauthScope);
	url.searchParams.set("state", state);
	url.searchParams.set("code_challenge", challenge);
	url.searchParams.set("code_challenge_method", "S256");
	return url.href;
}
function htmlPage(title, message, returnUrl, returnLabel, tone = "error", webFallbackLabel) {
	const icon = tone === "success" ? "✓" : "!";
	const accent = tone === "success" ? "#16a34a" : "#dc2626";
	const accentSoft = tone === "success" ? "rgba(22,163,74,.12)" : "rgba(220,38,38,.12)";
	const desktopLink = returnUrl ? `<a class="button" href="dsh://open">${escapeHtml(returnLabel)}</a>` : "";
	const webLink = returnUrl && webFallbackLabel ? `<p class="fallback"><a href="${escapeHtml(returnUrl)}">${escapeHtml(webFallbackLabel)}</a></p>` : "";
	const autoClose = tone === "success" ? "<script>setTimeout(function(){try{window.close()}catch(e){}},1500)<\/script>" : "";
	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{
  margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
  padding:24px;background:#f6f7fb;color:#1f2329;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}
.card{
  width:100%;max-width:440px;background:#fff;border:1px solid #e8eaee;border-radius:16px;
  padding:28px 26px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,.06);
}
.badge{
  width:44px;height:44px;margin:0 auto 14px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;
  font-size:22px;font-weight:700;color:${accent};background:${accentSoft};
}
h1{margin:0 0 8px;font-size:17px;line-height:26px;font-weight:600}
p{margin:0;font-size:13px;line-height:21px;color:#5c6572}
.button{
  display:inline-block;margin-top:18px;padding:7px 16px;border-radius:999px;
  background:#1f2329;color:#fff;font-size:13px;line-height:20px;text-decoration:none;
}
.button:hover{opacity:.9}
.fallback{margin-top:10px}
.fallback a{color:#5c6572;font-size:12px;text-decoration:none;border-bottom:1px dashed currentColor}
.hint{margin-top:14px;font-size:12px;color:#8a929e}
@media (prefers-color-scheme: dark){
  body{background:#17181b;color:#eef0f3}
  .card{background:#1f2126;border-color:#2c2f36;box-shadow:none}
  p{color:#a7aeb9}
  .button{background:#eef0f3;color:#17181b}
  .fallback a{color:#a7aeb9}
  .hint{color:#8a929e}
}
</style>
</head>
<body>
<main class="card">
  <div class="badge" aria-hidden="true">${icon}</div>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(message)}</p>
  ${desktopLink}
  ${webLink}
  <div class="hint">DeepSeek Harness</div>
</main>
${autoClose}
</body>
</html>`;
}
function createDomeryOAuth(config, options = {}) {
	const fetchImpl = options.fetchImpl ?? fetch;
	const callbackPath = callbackPathOf(config.oauthRedirectUri.trim());
	let active;
	let verification;
	/**
	* 服务端校验 token，结果缓存 VERIFY_TTL_MS。
	* 鉴权失败判定为 invalid；网络/超时等判定为 unavailable，不能据此说用户没登录。
	*/
	async function inspectToken(token) {
		const verify = options.verifyToken;
		if (!verify) return { verdict: "valid" };
		if (verification && verification.token === token && Date.now() - verification.at < VERIFY_TTL_MS) return {
			verdict: verification.verdict,
			...verification.detail ? { detail: verification.detail } : {}
		};
		let next;
		try {
			await verify(token);
			next = {
				token,
				at: Date.now(),
				verdict: "valid"
			};
		} catch (error) {
			const kind = error instanceof DomeryApiError ? error.kind : void 0;
			const detail = error instanceof DomeryApiError ? `${error.kind}: ${error.message}` : error instanceof Error ? error.message : String(error);
			next = {
				token,
				at: Date.now(),
				verdict: kind === "auth" ? "invalid" : "unavailable",
				detail
			};
		}
		verification = next;
		return {
			verdict: next.verdict,
			...next.detail ? { detail: next.detail } : {}
		};
	}
	function resolveRedirectUri() {
		const explicit = config.oauthRedirectUri.trim();
		if (explicit) {
			let url;
			try {
				url = new URL(explicit);
			} catch {
				throw new Error("oauthRedirectUri 不是合法的 URL");
			}
			if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("oauthRedirectUri 必须是 http(s) URL，且不能包含用户名或密码");
			const origin$1 = originOf(options.getOrigin);
			if (origin$1 && url.origin !== origin$1) throw new Error("oauthRedirectUri 必须位于当前 DSH 地址下，回调才能由 DSH 接收");
			return url.href;
		}
		const origin = originOf(options.getOrigin);
		if (!origin) throw new Error("无法确定 DSH 回调地址，请在插件配置中设置 oauthRedirectUri");
		return new URL(DEFAULT_CALLBACK_PATH, origin).href;
	}
	function currentResult() {
		if (!active) return {
			status: "none",
			authorizeUrl: "",
			redirectUri: "",
			message: "当前没有进行中的授权，请先调用 html_report_oauth_login。"
		};
		if ((active.status === "pending" || active.status === "exchanging") && active.expiresAt <= Date.now()) {
			active.status = "expired";
			active.message = "授权已过期，请重新调用 html_report_oauth_login。";
		}
		return {
			status: active.status === "exchanging" ? "pending" : active.status,
			authorizeUrl: active.authorizeUrl,
			redirectUri: active.redirectUri,
			message: active.message,
			...active.detail ? { detail: active.detail } : {}
		};
	}
	async function exchangeCode(code, attempt) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(/* @__PURE__ */ new Error("request timeout")), config.requestTimeoutMs);
		try {
			const form = new URLSearchParams({
				grant_type: "authorization_code",
				code,
				redirect_uri: attempt.redirectUri,
				client_id: config.oauthClientId,
				code_verifier: attempt.verifier
			});
			const response = await fetchImpl(config.oauthTokenUrl, {
				method: "POST",
				headers: {
					"Content-Type": "application/x-www-form-urlencoded",
					Accept: "application/json"
				},
				body: form,
				signal: controller.signal
			});
			let bodyText = "";
			try {
				bodyText = await response.text();
			} catch {
				bodyText = "";
			}
			let payload;
			try {
				const parsed = bodyText ? JSON.parse(bodyText) : void 0;
				payload = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : void 0;
			} catch {
				payload = void 0;
			}
			const accessToken = typeof payload?.access_token === "string" ? payload.access_token : "";
			if (!response.ok || !accessToken) {
				const details = [
					typeof payload?.error === "string" ? payload.error : "",
					typeof payload?.error_description === "string" ? payload.error_description : "",
					typeof payload?.message === "string" ? payload.message : "",
					typeof payload?.traceId === "string" ? `traceId=${payload.traceId}` : ""
				].filter(Boolean).join(": ");
				throw new Error(details || `HTTP ${response.status}${bodyText ? ` ${bodyText.slice(0, 200)}` : ""}`);
			}
			return accessToken;
		} finally {
			clearTimeout(timeout);
		}
	}
	function sendHtml(response, status, title, message, returnUrl, returnLabel, tone = "error") {
		response.writeHead(status, {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
			"referrer-policy": "no-referrer"
		});
		response.end(htmlPage(title, message, returnUrl, returnLabel, tone, PAGE_TEXT[active?.locale ?? "zh"].returnWebLink));
	}
	async function handleCallback(request, response) {
		const returnUrl = originOf(options.getOrigin);
		const text = PAGE_TEXT[active?.locale ?? "zh"];
		if (request.method !== "GET") {
			response.writeHead(405, {
				"content-type": "text/plain; charset=utf-8",
				"cache-control": "no-store",
				"referrer-policy": "no-referrer"
			});
			response.end("Method Not Allowed");
			return;
		}
		let parsed;
		try {
			parsed = new URL(request.url ?? "/", "http://localhost");
		} catch {
			sendHtml(response, 400, text.invalidRequestTitle, text.invalidRequestMessage, returnUrl, text.returnLink);
			return;
		}
		if (parsed.pathname !== callbackPath) {
			sendHtml(response, 404, text.callbackNotFoundTitle, text.callbackNotFoundMessage, returnUrl, text.returnLink);
			return;
		}
		const state = parsed.searchParams.get("state") ?? "";
		const code = parsed.searchParams.get("code") ?? "";
		const error = parsed.searchParams.get("error") ?? "";
		const errorDescription = parsed.searchParams.get("error_description") ?? error;
		if (!active || active.status !== "pending" || state !== active.state || active.expiresAt <= Date.now()) {
			sendHtml(response, 400, text.expiredTitle, text.expiredMessage, returnUrl, text.returnLink);
			return;
		}
		if (error) {
			active.status = "failed";
			active.detail = errorDescription || error;
			active.message = `授权失败：${active.detail}`;
			sendHtml(response, 200, text.incompleteTitle, text.incompleteMessage, returnUrl, text.returnLink);
			return;
		}
		if (!code) {
			active.status = "failed";
			active.detail = "missing authorization code";
			active.message = "授权失败：回调缺少 code";
			sendHtml(response, 400, text.missingCodeTitle, text.missingCodeMessage, returnUrl, text.returnLink);
			return;
		}
		active.status = "exchanging";
		try {
			const accessToken = await exchangeCode(code, active);
			await writeTokenFile(config.tokenFile, accessToken);
			active.status = "authorized";
			active.message = "授权成功，token 已保存。";
			sendHtml(response, 200, text.successTitle, text.successMessage, returnUrl, text.returnLink, "success");
		} catch (errorValue) {
			const reason = errorValue instanceof Error ? errorValue.message : String(errorValue);
			active.status = "failed";
			active.detail = reason;
			active.message = `授权失败：${reason}`;
			sendHtml(response, 200, text.failedTitle, text.failedMessage(reason), returnUrl, text.returnLink);
		}
	}
	return {
		callbackPath,
		startLogin(locale) {
			const redirectUri = resolveRedirectUri();
			const now = Date.now();
			const attemptLocale = pageLocale(locale);
			if (active && (active.status === "pending" || active.status === "exchanging") && active.expiresAt > now && active.redirectUri === redirectUri) {
				active.locale = attemptLocale;
				return {
					status: "pending",
					authorizeUrl: active.authorizeUrl,
					redirectUri: active.redirectUri,
					message: active.message
				};
			}
			const verifier = randomBytes(64).toString("base64url");
			const state = randomBytes(24).toString("base64url");
			const authorizeUrl = buildAuthorizeUrl(config, redirectUri, state, codeChallenge(verifier));
			active = {
				state,
				verifier,
				redirectUri,
				authorizeUrl,
				createdAt: now,
				expiresAt: now + ATTEMPT_TTL_MS,
				status: "pending",
				message: "请在浏览器打开授权页面完成授权，然后返回 DSH。",
				locale: attemptLocale
			};
			return {
				status: "pending",
				authorizeUrl,
				redirectUri,
				message: active.message
			};
		},
		async waitForLogin(timeoutMs = LOGIN_WAIT_MS) {
			const deadline = Date.now() + Math.max(0, timeoutMs);
			for (;;) {
				const result = currentResult();
				if (result.status !== "pending") return result;
				const remaining = deadline - Date.now();
				if (remaining <= 0) return result;
				await new Promise((done) => setTimeout(done, Math.min(250, remaining)));
			}
		},
		async status() {
			const current = currentResult();
			const token = await readTokenFile(config.tokenFile);
			const signedIn = token.length > 0;
			if (current.status === "pending") return {
				signedIn,
				status: "pending",
				authorizeUrl: current.authorizeUrl,
				message: current.message,
				...current.detail ? { detail: current.detail } : {}
			};
			if (signedIn) {
				const verdict = await inspectToken(token);
				if (verdict.verdict === "invalid") {
					const fallback = (await readTokenCandidates(config)).filter((candidate) => !candidate.primary);
					for (const candidate of fallback) if ((await inspectToken(candidate.token)).verdict === "valid") {
						await writeTokenFile(config.tokenFile, candidate.token).catch(() => void 0);
						return {
							signedIn: true,
							status: "signed_in"
						};
					}
					return {
						signedIn: false,
						status: "expired",
						message: "登录已失效，请重新登录。",
						...verdict.detail ? { detail: verdict.detail } : {}
					};
				}
				return {
					signedIn: true,
					status: "signed_in"
				};
			}
			for (const candidate of await readTokenCandidates(config)) if ((await inspectToken(candidate.token)).verdict === "valid") {
				await writeTokenFile(config.tokenFile, candidate.token).catch(() => void 0);
				return {
					signedIn: true,
					status: "signed_in"
				};
			}
			if (current.status === "failed" || current.status === "expired") return {
				signedIn: false,
				status: current.status,
				message: current.message,
				...current.detail ? { detail: current.detail } : {}
			};
			return {
				signedIn: false,
				status: "signed_out"
			};
		},
		handleCallback,
		dispose() {
			active = void 0;
		}
	};
}

//#endregion
//#region src/oauth-api.ts
function jsonResponse$2(status, body) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store"
		}
	});
}
/** 插件首页调用：发起授权或查询当前登录状态。 */
async function handleDomeryOAuthApi(oauth, request) {
	if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return jsonResponse$2(415, {
		error: "invalid_request",
		message: "请从 DSH 插件页发起登录。"
	});
	let body;
	try {
		body = await request.json();
	} catch {
		body = void 0;
	}
	const action = body !== null && typeof body === "object" ? body.action : void 0;
	const locale = body !== null && typeof body === "object" ? body.locale : void 0;
	if (action !== "start" && action !== "check") return jsonResponse$2(400, {
		error: "invalid_action",
		message: "无效的登录操作。"
	});
	try {
		if (action === "start") oauth.startLogin(typeof locale === "string" ? locale : void 0);
		return jsonResponse$2(200, await oauth.status());
	} catch (error) {
		return jsonResponse$2(502, {
			error: "start_failed",
			message: "无法发起登录，请稍后重试。",
			detail: error instanceof Error ? error.message : String(error)
		});
	}
}

//#endregion
//#region src/artifacts-store.ts
const MAX_STORED_ARTIFACTS = 200;
const MAX_TITLE_LENGTH = 120;
function decodeBasicEntities(text) {
	return text.replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, "\"").replace(/&#39;|&apos;/gi, "'").replace(/&nbsp;/gi, " ");
}
/** 从 HTML 里取 <title> 作为报告名；取不到返回空串。 */
function extractHtmlTitle(html) {
	const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
	if (!match) return "";
	return decodeBasicEntities(match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(0, MAX_TITLE_LENGTH);
}
/** 文件名兜底的可读名字：去掉扩展名，把下划线和连字符换成空格。 */
function fallbackArtifactTitle(fileName) {
	return fileName.replace(/^.*[\\/]/, "").replace(/\.(?:html?|HTML?)$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH) || "数据看板";
}
function expandHome$1(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return resolve(path);
}
/** 产物记录与 token 放在同一个插件目录下。 */
function artifactsFileFor(tokenFile) {
	return join(dirname(expandHome$1(tokenFile)), "artifacts.json");
}
function normalizeStored(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return void 0;
	const root = value;
	const text = (key) => typeof root[key] === "string" ? root[key].trim() : "";
	const conversationId = text("conversationId");
	const fileName = text("fileName");
	if (!conversationId || !fileName) return void 0;
	return {
		conversationId,
		fileName,
		sourcePath: text("sourcePath"),
		platformUrl: text("platformUrl"),
		title: text("title") || fallbackArtifactTitle(fileName),
		createdAt: text("createdAt")
	};
}
async function readStoredArtifacts(file) {
	try {
		const raw = await readFile(file, "utf8");
		const parsed = JSON.parse(raw);
		const list = Array.isArray(parsed) ? parsed : parsed?.artifacts;
		if (!Array.isArray(list)) return [];
		return list.map(normalizeStored).filter((item) => item !== void 0);
	} catch {
		return [];
	}
}
async function writeStoredArtifacts(file, artifacts) {
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, `${JSON.stringify({
		version: 1,
		artifacts
	}, null, 2)}\n`, "utf8");
}
/** 记录一次成功定位的 HTML 产物；同会话同文件名的记录会被更新并移到最前。 */
async function recordArtifact(file, entry) {
	const current = await readStoredArtifacts(file);
	const next = {
		conversationId: entry.conversationId,
		fileName: entry.fileName,
		sourcePath: entry.sourcePath,
		platformUrl: entry.platformUrl,
		title: entry.title?.trim() || fallbackArtifactTitle(entry.fileName),
		createdAt: entry.createdAt ?? (/* @__PURE__ */ new Date()).toISOString()
	};
	const artifacts = [next, ...current.filter((item) => !(item.conversationId === next.conversationId && item.fileName === next.fileName))].slice(0, MAX_STORED_ARTIFACTS);
	await writeStoredArtifacts(file, artifacts);
	return artifacts;
}
async function removeArtifact(file, conversationId, fileName) {
	const current = await readStoredArtifacts(file);
	const artifacts = current.filter((item) => !(item.conversationId === conversationId && item.fileName === fileName));
	if (artifacts.length !== current.length) await writeStoredArtifacts(file, artifacts);
	return artifacts;
}
function jsonResponse$1(status, body) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store"
		}
	});
}
/**
* GET  /api/ai-html-dashboard/artifacts                  → { artifacts }
* DELETE /api/ai-html-dashboard/artifacts?conversationId=&fileName= → { artifacts }
*/
async function handleDomeryArtifactsApi(tokenFile, request) {
	const file = artifactsFileFor(tokenFile);
	try {
		if (request.method === "DELETE") {
			const query = new URL(request.url).searchParams;
			const conversationId = (query.get("conversationId") ?? "").trim();
			const fileName = (query.get("fileName") ?? "").trim();
			if (!conversationId || !fileName) return jsonResponse$1(400, {
				error: "invalid_request",
				message: "缺少会话 ID 或文件名。"
			});
			return jsonResponse$1(200, { artifacts: await removeArtifact(file, conversationId, fileName) });
		}
		return jsonResponse$1(200, { artifacts: await readStoredArtifacts(file) });
	} catch (error) {
		return jsonResponse$1(500, {
			error: "artifacts_failed",
			message: error instanceof Error ? error.message : String(error)
		});
	}
}

//#endregion
//#region src/artifact-preview.ts
/** 只预览 HTML 产物：从数据平台取回 HTML 原文，由同源 iframe 加载。 */
const PREVIEW_CACHE_TTL_MS = 600 * 1e3;
const MAX_ARTIFACT_BYTES = 40 * 1024 * 1024;
const htmlCache = /* @__PURE__ */ new Map();
function cacheGet(cache, key) {
	const hit = cache.get(key);
	if (!hit) return void 0;
	if (hit.expires <= Date.now()) {
		cache.delete(key);
		return;
	}
	return hit.value;
}
function cacheSet(cache, key, value) {
	if (cache.size > 32) cache.clear();
	cache.set(key, {
		expires: Date.now() + PREVIEW_CACHE_TTL_MS,
		value
	});
}
function jsonResponse(status, body) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store"
		}
	});
}
function isHtmlFileName(name$1) {
	const base = basenameOfPath(name$1).toLowerCase();
	return base.endsWith(".html") || base.endsWith(".htm");
}
function pickFile(files, fileName) {
	const wanted = fileName.trim();
	const byName = files.find((file) => file.name === wanted || basenameOfPath(file.path) === wanted);
	if (byName) return byName;
	const lowered = wanted.toLowerCase();
	return files.find((file) => (file.name || file.path).toLowerCase() === lowered);
}
async function loadHtmlBytes(config, conversationId, fileName, signal) {
	const file = pickFile(normalizeWorkspaceFiles(await withTokenFallback(config, (token) => makeDomeryApi({
		apiUrl: config.apiUrl,
		token,
		timeoutMs: config.requestTimeoutMs
	}, fetch, signal).workspaceFiles(conversationId))), fileName);
	if (!file) throw new Error(`会话里没有找到 HTML 产物「${fileName}」。`);
	if (!isHtmlFileName(file.name) && !isHtmlFileName(file.path)) throw new Error(`「${fileName}」不是 HTML 产物，无法预览。`);
	if (!file.fileUrl) throw new Error(`产物「${fileName}」没有可用的预览链接。`);
	const response = await fetch(file.fileUrl, { signal });
	if (!response.ok) throw new Error(`读取产物失败：HTTP ${response.status}`);
	if (Number(response.headers.get("content-length") ?? "0") > MAX_ARTIFACT_BYTES) throw new Error("产物过大，请在数据平台中查看。");
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength === 0) throw new Error("产物内容为空。");
	if (bytes.byteLength > MAX_ARTIFACT_BYTES) throw new Error("产物过大，请在数据平台中查看。");
	return bytes;
}
/** GET /api/ai-html-dashboard/artifact/html：返回 HTML 产物原文，供同源 iframe 加载。 */
async function handleDomeryArtifactHtml(config, request) {
	const query = new URL(request.url).searchParams;
	const conversationId = (query.get("conversationId") ?? "").trim();
	const fileName = (query.get("fileName") ?? "").trim();
	const probe = query.get("probe") === "1";
	if (!conversationId || !fileName) return jsonResponse(400, {
		error: "invalid_request",
		message: "缺少产物会话或文件名。"
	});
	if (!isHtmlFileName(fileName)) return jsonResponse(400, {
		error: "invalid_request",
		message: "只能预览 HTML 产物。"
	});
	try {
		const key = `${conversationId}:${fileName}`;
		const html = cacheGet(htmlCache, key) ?? await (async () => {
			const bytes = await loadHtmlBytes(config, conversationId, fileName, request.signal);
			const text = new TextDecoder("utf-8").decode(bytes);
			cacheSet(htmlCache, key, text);
			return text;
		})();
		if (probe) return jsonResponse(200, { ok: true });
		return new Response(html, {
			status: 200,
			headers: {
				"content-type": "text/html; charset=utf-8",
				"cache-control": "private, max-age=300",
				"content-security-policy": "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'"
			}
		});
	} catch (error) {
		if (error instanceof TokenMissingError || error instanceof DomeryApiError && error.kind === "auth") return jsonResponse(401, {
			error: error instanceof TokenMissingError ? "auth_required" : "auth_expired",
			message: "数据平台登录已失效，请重新登录后重试。"
		});
		return new Response(error instanceof Error ? error.message : String(error), {
			status: 502,
			headers: { "content-type": "text/plain; charset=utf-8" }
		});
	}
}

//#endregion
//#region src/skill.ts
const PROVIDER_NAME = "ai-html-dashboard";
const SKILL_NAME = "data-report-html-standalone";
const CANDIDATES = [{
	name: SKILL_NAME,
	description: "用户要把数据报告或分析结论生成数据看板、HTML 页面，或提到将结论做成 html、预览或定位已生成的 HTML 产物时使用：按「准备结论 → html_report_generate → html_report_poll → html_report_fetch_artifact」执行。本插件只做结论转 HTML，不负责查数、分析、PPT 或插画报告。",
	invocation: {
		modelInvocable: true,
		userInvocable: true
	},
	provider: PROVIDER_NAME,
	source: "bundled",
	rank: BUNDLED_SKILL_RANK,
	locator: SKILL_NAME
}];
const BODY = `# 数据报告结论生成 HTML

这个插件只做一件事：把**已有的数据报告 / 分析结论**转成 HTML 页面（看板）。它不负责查数据、做分析、选择知识库，也不生成 PPT / 插画报告，不提供分析产物文件下载。

## 报告样式

聊天输入框工具行里的「报告样式」选择器提供：科技蓝风、学术报告风、黑金商务风、数据看板风、漫画风、象牙白商务风、赛博朋克风（默认不指定）。用户选中后，插件会把它拼进 \`html_report_generate\` 发给数据平台的指令里（如「请使用「科技蓝风」生成数据看板」）；你不需要自己再拼，也不要在 \`conclusion\` 里改写样式。

## 工作流

### 1. 准备结论
\`html_report_generate\` 的 \`conclusion\` 必须是用户提供或上游分析工具给出的结论正文（Markdown 或纯文本）。保留原意、关键数字、口径和表格结构，不要自行改写数据或编造结论。

如果用户只给了问题、没有给出结论：说明本插件只负责把结论转成 HTML，请用户提供数据报告结论；或者先使用可用的数据分析工具得出结论文本，再调用本插件。

### 2. 发起 HTML 生成
调用 \`html_report_generate\`：

- \`conclusion\`：数据报告结论正文（必填）。
- \`conversation_id\`：可选。如果结论来自数据平台上的某个会话，传入可以在原会话中继续。

工具会在结论末尾追加「请使用这个结论生成html，并将产物的详细路径写到结论中」并调用 \`new\`；DSH 界面为英文时自动追加英文指令。返回 \`conversation_id\`、\`message_id\` 和平台链接：

\`\`\`
${PLATFORM_URL_PREFIX}<conversation_id>
\`\`\`

### 3. 等待生成
调用 \`html_report_poll\`，传入 \`conversation_id\` 和 \`html_report_generate\` 返回的 \`message_id\`。工具会按配置的间隔轮询，直到对应的 system 消息 \`status == 0\`。HTML 生成可能需要几分钟；返回 \`pending\` 或 \`timeout\` 时再次调用 \`html_report_poll\` 继续等待。

### 4. 定位 HTML 产物
调用 \`html_report_fetch_artifact\`，传入：

- \`conversation_id\`：生成会话 ID。
- \`conclusion\`：\`html_report_poll\` 返回的生成结论（用于匹配结论里写出的产物路径）。
- \`artifact_type\`：固定传 \`"html"\`。

工具会在内部调用数据平台的会话产物接口，按结论中的路径找到 HTML 文件，返回产物卡片和数据平台查看链接。不会下载文件；不要调用 \`present\`，也不要向用户提供 fileUrl 或下载链接。

### 5. 交付
简洁展示 \`html_report_poll\` 返回的结论要点，并把用户引导到数据平台查看/编辑 HTML。用户在 DSH 里也可以通过产物卡片或产物列表里的「预览」在右侧栏打开 HTML。

不要跳过 \`html_report_fetch_artifact\` 就直接结束；生成是异步的，必须先等 \`html_report_poll\` 完成。不要把结论当普通回答发出去而不生成 HTML，除非用户明确只要文字结论。

## 登录

需要登录时，优先调用 \`html_report_oauth_login\` 发起 OAuth2 授权。授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并结束本轮；用户完成浏览器授权后调用 \`html_report_oauth_login_wait\` 检查结果，成功后 token 会自动保存，继续原请求。
也可以打开 ${TOKEN_PAGE_URL} 复制个人 token 交给助手，助手调用 \`html_report_set_token\` 保存。
工具返回鉴权失败时，重新走上述登录流程。

## 异常处理

- 工具提示「还没有登录」或鉴权失败 → 走登录流程。
- 提示鉴权服务暂时不可用、网络失败或超时 → 稍后重试当前工具。
- 提示 HTTPS 证书校验失败 → 检查本机企业根证书链、系统时间与网络链路后重试。
- 无法定位 HTML 产物 → 确认 \`html_report_poll\` 已完成且结论中包含 HTML 产物路径，再用 \`html_report_poll\` 的结论调用 \`html_report_fetch_artifact\`。
- 业务接口返回 code != 0 → 把工具返回的 message 原样告知用户。
`;
const domerySkillProvider = {
	name: PROVIDER_NAME,
	list: () => Promise.resolve(CANDIDATES),
	get: (candidate) => Promise.resolve({
		name: candidate.name,
		description: candidate.description,
		invocation: candidate.invocation,
		provider: PROVIDER_NAME,
		source: "bundled",
		content: BODY
	})
};

//#endregion
//#region src/styles.ts
/** 报告风格：客户端选择器、Host 路由、生成工具与测试共用的一份定义。 */
const REPORT_STYLES = [
	{
		id: "styleTechBlue",
		label: "Tech Blue",
		labelZh: "科技蓝风"
	},
	{
		id: "styleAcademicReport",
		label: "Academic Report",
		labelZh: "学术报告风"
	},
	{
		id: "styleBlackGoldBusiness",
		label: "Black Gold Business",
		labelZh: "黑金商务风"
	},
	{
		id: "styleDataDashboard",
		label: "Data Dashboard",
		labelZh: "数据看板风"
	},
	{
		id: "styleComic",
		label: "Comic",
		labelZh: "漫画风"
	},
	{
		id: "styleIvoryBusiness",
		label: "Ivory Business",
		labelZh: "象牙白商务风"
	},
	{
		id: "styleCyberpunk",
		label: "Cyberpunk",
		labelZh: "赛博朋克风"
	}
];
/** 不属于上面这些取值时返回空串（表示「默认风格 / 不指定」）。 */
function normalizeReportStyle(value) {
	if (typeof value !== "string") return "";
	const wanted = value.trim();
	return REPORT_STYLES.some((style) => style.id === wanted) ? wanted : "";
}
function reportStyleLabel(style, locale = "en") {
	const item = REPORT_STYLES.find((entry) => entry.id === style);
	if (!item) return style;
	return locale === "zh" ? item.labelZh : item.label;
}

//#endregion
//#region src/tools.ts
const OUTPUT_SCHEMA = {
	type: "object",
	additionalProperties: false,
	properties: {
		text: {
			type: "string",
			required: true
		},
		payload: {
			type: "json",
			required: true
		}
	}
};
const ARTIFACT_LABEL = "HTML";
function normalizeToolLocale(value) {
	return typeof value === "string" && value.toLowerCase().startsWith("zh") ? "zh" : "en";
}
function asPayload(meta) {
	return meta;
}
function output(meta, text) {
	return {
		text,
		payload: asPayload(meta)
	};
}
function expandHome(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return resolve(path);
}
function noToken(config) {
	const file = expandHome(config.tokenFile);
	return output({
		kind: "domery-token",
		tokenFile: file,
		hasToken: false
	}, `还没有登录。请先调用 html_report_oauth_login 发起 OAuth2 登录，或打开 ${config.tokenPageUrl} 复制 token，交给助手调用 html_report_set_token 写入 ${file} 后重试。`);
}
function describeError(error, config) {
	if (error instanceof DomeryApiError) switch (error.kind) {
		case "auth": return `鉴权失败（${error.message}）。请调用 html_report_oauth_login 重新登录，或打开 ${config.tokenPageUrl} 重新取 token 后调用 html_report_set_token 保存。`;
		case "auth-service": return `鉴权服务暂时不可用（${error.message}），与 token 无关，请稍后重试。`;
		case "ssl": return `HTTPS 证书校验失败（${error.message}）。检查本机企业根证书链、系统时间与网络链路后重试。`;
		case "timeout": return `请求超时（${error.message}），请稍后重试。`;
		case "network": return `网络请求失败（${error.message}），确认网络可达后重试。`;
		default: return `业务接口返回错误：${error.message}`;
	}
	return `调用失败：${error instanceof Error ? error.message : String(error)}`;
}
function errorOutput(error, config, tool) {
	const kind = error instanceof DomeryApiError ? error.kind : "business";
	const message = describeError(error, config);
	return output({
		kind: "domery-error",
		tool,
		message,
		errorKind: kind,
		tokenPageUrl: config.tokenPageUrl
	}, message);
}
function sleep(ms, signal) {
	return new Promise((done) => {
		if (signal?.aborted || ms <= 0) return done();
		const onAbort = () => {
			clearTimeout(timer);
			done();
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			done();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}
function titleFor(meta) {
	switch (meta.kind) {
		case "domery-token": return `Token · ${meta.hasToken ? "已写入" : "待配置"}`;
		case "domery-oauth": switch (meta.status) {
			case "pending": return "授权 · 待授权";
			case "authorized": return "授权 · 已授权";
			case "failed": return "授权 · 失败";
			case "expired": return "授权 · 已过期";
			default: return "sign-in";
		}
		case "domery-artifact-request": return `${ARTIFACT_LABEL} · 已发起`;
		case "domery-artifact": return `${ARTIFACT_LABEL} · ${meta.fileName || "产物"}`;
		case "domery-poll": return `HTML 生成结果 · ${meta.status}`;
		case "domery-error": return `数据平台 · ${meta.tool} 调用失败`;
	}
}
function oauthLoginText() {
	return "已生成授权链接。请在下方卡片中点击「打开授权页面」完成授权，完成后调用 html_report_oauth_login_wait 检查登录结果。";
}
function oauthWaitText(result) {
	switch (result.status) {
		case "authorized": return "数据平台授权成功，token 已保存。可以继续调用数据平台工具。";
		case "pending": return "授权尚未完成。请让用户点击卡片中的「打开数据平台授权页面」完成授权，然后再调用 html_report_oauth_login_wait。";
		case "failed": return `数据平台授权失败：${result.message}。请重新调用 html_report_oauth_login 发起授权。`;
		case "expired": return "数据平台授权已过期，请重新调用 html_report_oauth_login 发起授权。";
		default: return "当前没有进行中的数据平台授权，请先调用 html_report_oauth_login。";
	}
}
function resultPresenter(_args, result) {
	if (result.isError) return void 0;
	const meta = domeryMetaFrom(result.meta);
	return meta ? {
		card: "generic",
		title: titleFor(meta)
	} : void 0;
}
function domeryTools(config, oauth, options = {}) {
	const auth = oauth ?? createDomeryOAuth(config);
	const currentLocale = () => options.getLocale?.() ?? "zh";
	const currentStyle = () => normalizeReportStyle(options.getStyle?.() ?? "");
	const buildLocale = currentLocale();
	const apiFor = (token, signal, timeoutMs = config.requestTimeoutMs) => makeDomeryApi({
		apiUrl: config.apiUrl,
		token,
		timeoutMs
	}, fetch, signal);
	const setToken = defineTool({
		name: "html_report_set_token",
		description: "保存数据平台 token。用户从数据平台 Token 页面复制 token 并交给助手时调用；后续所有数据平台工具都从该文件读取 token。参数 token 为用户给出的原始 token 字符串。",
		parameters: { token: {
			type: "string",
			required: true,
			description: "用户从数据平台 Token 页面复制的 token"
		} },
		output: {
			schema: OUTPUT_SCHEMA,
			render: (_args, value) => [{
				type: "text",
				text: value.text
			}],
			presentationMeta: (_args, value) => value.payload
		},
		async execute(args) {
			const token = args.token.trim();
			if (!token) throw new Error("html_report_set_token: token 是必填参数");
			const file = expandHome(config.tokenFile);
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file, token, {
				encoding: "utf8",
				mode: 384
			});
			await chmod(file, 384).catch(() => void 0);
			return output({
				kind: "domery-token",
				tokenFile: file,
				hasToken: true
			}, `Token 已写入 ${file}（权限 600）。接下来可以调用 html_report_generate，把数据报告结论生成数据看板。`);
		},
		presentCall: () => ({
			card: "generic",
			title: "保存 Token",
			kind: "other"
		}),
		presentResult: resultPresenter
	});
	const oauthLogin = defineTool({
		name: "html_report_oauth_login",
		description: "发起数据平台授权登录（公开客户端 + PKCE）。授权链接显示在卡片中；没有 token 或鉴权失败时调用。让用户在浏览器完成授权，再调用 html_report_oauth_login_wait 获取结果。",
		parameters: {},
		output: {
			schema: OUTPUT_SCHEMA,
			render: (_args, value) => [{
				type: "text",
				text: value.text
			}],
			presentationMeta: (_args, value) => value.payload
		},
		async execute() {
			try {
				const result = auth.startLogin();
				return output({
					kind: "domery-oauth",
					status: result.status,
					authorizeUrl: result.authorizeUrl,
					message: result.message,
					detail: result.detail ?? "",
					source: "ai-html-dashboard"
				}, oauthLoginText());
			} catch (error) {
				return errorOutput(error, config, "html_report_oauth_login");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "授权登录",
			kind: "other"
		}),
		presentResult: resultPresenter
	});
	const oauthLoginWait = defineTool({
		name: "html_report_oauth_login_wait",
		description: "等待并检查数据平台授权结果。用户完成浏览器授权后调用；授权成功会保存 token，随后可以继续调用其他数据平台工具。",
		parameters: {},
		output: {
			schema: OUTPUT_SCHEMA,
			render: (_args, value) => [{
				type: "text",
				text: value.text
			}],
			presentationMeta: (_args, value) => value.payload
		},
		async execute() {
			try {
				const result = await auth.waitForLogin();
				return output({
					kind: "domery-oauth",
					status: result.status,
					authorizeUrl: result.authorizeUrl,
					message: result.message,
					detail: result.detail ?? "",
					source: "ai-html-dashboard"
				}, oauthWaitText(result));
			} catch (error) {
				return errorOutput(error, config, "html_report_oauth_login_wait");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 检查授权",
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	const instruction = {
		zh: "请使用这个结论生成html，并将产物的详细路径写到结论中",
		en: "Please generate an HTML page from this conclusion and write the artifact path into the conclusion."
	};
	/** 聊天框选了报告风格时，把它拼到发给数据平台的指令里。 */
	const styleInstruction = (style, locale) => {
		const label = reportStyleLabel(style, locale);
		return locale === "zh" ? `请使用「${label}」生成数据看板。` : `Please use the "${label}" style for the HTML dashboard.`;
	};
	return [
		setToken,
		oauthLogin,
		oauthLoginWait,
		defineTool({
			name: "html_report_generate",
			description: buildLocale === "en" ? `Start HTML generation on the data platform from a data report conclusion: appends "${instruction.en}" to the conclusion and calls new. Pass conclusion; optionally pass conversation_id to append the request to an existing analysis conversation. Returns conversation_id and message_id; then call html_report_poll, and finally html_report_fetch_artifact (artifact_type="html") to locate the HTML artifact and get its link. Never download the file.` : `根据数据报告 / 分析结论在数据平台发起 HTML 生成：会在结论末尾追加「${instruction.zh}」并调用 new。传 conclusion；可选传原分析会话 conversation_id（在原会话中继续）。返回 conversation_id 和 message_id；接着用 html_report_poll 等待完成，再用 html_report_fetch_artifact（artifact_type="html"）定位 HTML 产物并给出数据平台查看链接，不下载文件。`,
			parameters: {
				conclusion: {
					type: "string",
					required: true,
					description: buildLocale === "en" ? "Data report conclusion text (Markdown or plain text)" : "数据报告结论正文（Markdown 或纯文本）"
				},
				conversation_id: {
					type: "string",
					description: buildLocale === "en" ? "Optional source conversation_id; the HTML request is appended to that conversation" : "可选，原分析会话的 conversation_id；传入后在原会话中继续"
				}
			},
			output: {
				schema: OUTPUT_SCHEMA,
				render: (_args, value) => [{
					type: "text",
					text: value.text
				}],
				presentationMeta: (_args, value) => value.payload
			},
			async execute(args, exec) {
				const locale = currentLocale();
				const conclusion = args.conclusion.trim();
				if (!conclusion) throw new Error(`html_report_generate: ${locale === "en" ? "conclusion is required" : "conclusion 是必填参数"}`);
				const sourceConversationId = args.conversation_id?.trim() ?? "";
				if (!await hasAnyToken(config)) return noToken(config);
				const alreadyInstructed = conclusion.includes(instruction.zh) || conclusion.includes(instruction.en);
				const style = currentStyle();
				const parts = [conclusion];
				if (!alreadyInstructed) parts.push(instruction[locale]);
				if (style) parts.push(styleInstruction(style, locale));
				const content = parts.join("\n\n");
				try {
					const result = await withTokenFallback(config, (token) => apiFor(token, exec.signal).newConversation({
						content,
						...sourceConversationId ? { conversation_id: sourceConversationId } : {}
					}));
					const conversationId = conversationIdFrom(result) || sourceConversationId;
					if (!conversationId) throw new Error("数据平台没有返回 conversation_id");
					const messageId = messageIdFrom(result);
					const link = platformUrl(config.platformUrlPrefix, conversationId);
					const meta = {
						kind: "domery-artifact-request",
						artifactType: "html",
						conversationId,
						messageId,
						platformUrl: link,
						followup: Boolean(sourceConversationId)
					};
					const styleNote = style ? locale === "en" ? ` Report style: ${reportStyleLabel(style, "en")}.` : `报告样式：${reportStyleLabel(style, "zh")}。` : "";
					return output(meta, (locale === "en" ? `HTML generation started: conversation_id=${conversationId}${messageId ? `, message_id=${messageId}` : ""}. Call html_report_poll with conversation_id${messageId ? " and message_id" : ""} until it finishes, then call html_report_fetch_artifact with conversation_id, artifact_type="html" and the html_report_poll conclusion to get the artifact card and the link. Do not download the file, do not call present. View on the data platform: ${link}` : `已发起 HTML 生成，conversation_id=${conversationId}${messageId ? `，message_id=${messageId}` : ""}。请调用 html_report_poll（传入 conversation_id${messageId ? " 和 message_id" : ""}）等待完成，完成后调用 html_report_fetch_artifact（传入 conversation_id、artifact_type="html" 和 html_report_poll 返回的结论）获取产物卡片和数据平台查看链接。不要下载文件，也不要调用 present。平台查看：${link}`) + styleNote);
				} catch (error) {
					return errorOutput(error, config, "html_report_generate");
				}
			},
			presentCall: () => ({
				card: "generic",
				title: "发起 HTML 生成",
				kind: "fetch"
			}),
			presentResult: resultPresenter
		}),
		defineTool({
			name: "html_report_poll",
			description: "轮询数据平台 HTML 生成会话结果，直到对应的 system 消息 status 为 0 后返回生成结论。传入 html_report_generate 返回的 conversation_id；如果工具返回了 message_id，建议一并传入，避免取到旧消息。单次调用默认最长等待 30 分钟（maxWaitMs=1800000），仍在处理时返回 pending 或 timeout，可再次调用继续等待。",
			parameters: {
				conversation_id: {
					type: "string",
					required: true,
					description: "html_report_generate 返回的 conversation_id"
				},
				message_id: {
					type: "string",
					description: "可选，html_report_generate 返回的 message_id；传入后只等待这条消息"
				}
			},
			output: {
				schema: OUTPUT_SCHEMA,
				render: (_args, value) => [{
					type: "text",
					text: value.text
				}],
				presentationMeta: (_args, value) => value.payload
			},
			async execute(args, exec) {
				const conversationId = args.conversation_id.trim();
				if (!conversationId) throw new Error("html_report_poll: conversation_id 是必填参数");
				const expectedMessageId = args.message_id?.trim() || void 0;
				if (!await hasAnyToken(config)) return noToken(config);
				const link = platformUrl(config.platformUrlPrefix, conversationId);
				const started = Date.now();
				let attempts = 0;
				while (true) {
					attempts += 1;
					try {
						const done = lastCompletedMessage(await withTokenFallback(config, (token) => apiFor(token, exec.signal).listMessages(conversationId)), expectedMessageId);
						if (done) return output({
							kind: "domery-poll",
							conversationId,
							platformUrl: link,
							status: "complete",
							content: done.content,
							attempts,
							waitedMs: Date.now() - started,
							message: "HTML 生成完成"
						}, `${done.content}\n\n平台查看：${link}`);
					} catch (error) {
						const message = describeError(error, config);
						return output({
							kind: "domery-poll",
							conversationId,
							platformUrl: link,
							status: "error",
							content: "",
							attempts,
							waitedMs: Date.now() - started,
							message
						}, message);
					}
					const waitedMs = Date.now() - started;
					if (waitedMs >= config.maxWaitMs) return output({
						kind: "domery-poll",
						conversationId,
						platformUrl: link,
						status: "timeout",
						content: "",
						attempts,
						waitedMs,
						message: `已等待 ${Math.round(waitedMs / 1e3)} 秒，数据平台仍在处理。`
					}, `已等待 ${Math.round(waitedMs / 1e3)} 秒仍在处理。再次调用 html_report_poll 继续等待，或打开平台查看：${link}`);
					await sleep(Math.min(config.pollIntervalMs, config.maxWaitMs - waitedMs), exec.signal);
					if (exec.signal?.aborted) return output({
						kind: "domery-poll",
						conversationId,
						platformUrl: link,
						status: "pending",
						content: "",
						attempts,
						waitedMs: Date.now() - started,
						message: "轮询已中止"
					}, `轮询已中止，可再次调用 html_report_poll 继续等待。平台查看：${link}`);
				}
			},
			presentCall: () => ({
				card: "generic",
				title: "等待 HTML 生成结果",
				kind: "fetch"
			}),
			presentResult: resultPresenter
		}),
		defineTool({
			name: "html_report_fetch_artifact",
			description: "在 HTML 生成会话完成后定位 HTML 产物并返回数据平台查看链接：传 conversation_id、html_report_poll 返回的结论和 artifact_type=\"html\"。工具内部会读取数据平台会话产物列表，按结论中的产物路径找到对应的 HTML 文件，返回产物卡片和数据平台会话链接；不会下载文件，不要调用 present 或提供下载链接。",
			parameters: {
				conversation_id: {
					type: "string",
					required: true,
					description: "html_report_generate 返回的会话 ID"
				},
				conclusion: {
					type: "string",
					required: true,
					description: "html_report_poll 返回的生成结论，用于匹配结论中写出的产物路径"
				},
				artifact_type: {
					type: "string",
					required: true,
					enum: ["html"],
					description: "固定传 html"
				}
			},
			output: {
				schema: OUTPUT_SCHEMA,
				render: (_args, value) => [{
					type: "text",
					text: value.text
				}],
				presentationMeta: (_args, value) => value.payload
			},
			async execute(args, exec) {
				const conversationId = args.conversation_id.trim();
				if (!conversationId) throw new Error("html_report_fetch_artifact: conversation_id 是必填参数");
				const conclusion = args.conclusion.trim();
				if (!conclusion) throw new Error("html_report_fetch_artifact: conclusion 是必填参数");
				if (args.artifact_type !== "html") throw new Error("html_report_fetch_artifact: artifact_type 必须是 html");
				if (!await hasAnyToken(config)) return noToken(config);
				try {
					const selected = selectArtifactFile(normalizeWorkspaceFiles(await withTokenFallback(config, (token) => apiFor(token, exec.signal).workspaceFiles(conversationId))), conclusion);
					if (!selected) return errorOutput(/* @__PURE__ */ new Error("无法在会话产物中定位 HTML 产物：请确认结论里包含 HTML 产物路径，或产物已经生成"), config, "html_report_fetch_artifact");
					const file = selected.file;
					const fileName = (file.name || file.path || ARTIFACT_LABEL).trim();
					const sourcePath = file.path || file.name;
					const link = platformUrl(config.platformUrlPrefix, conversationId);
					const meta = {
						kind: "domery-artifact",
						artifactType: "html",
						fileName,
						sourcePath,
						conversationId,
						platformUrl: link,
						message: selected.matchedInConclusion ? "" : "结论中没有直接出现文件名，已使用会话中符合条件的唯一 HTML 产物。",
						source: "ai-html-dashboard"
					};
					const text = `已定位 HTML 产物：${fileName}\n产物路径：${sourcePath}${selected.matchedInConclusion ? "" : "\n（结论中没有直接出现文件名，已使用会话中符合条件的唯一 HTML 产物）"}\n请引导用户去数据平台查看/编辑该产物；不要下载文件，也不要调用 present。数据平台查看：${link}`;
					let reportTitle = "";
					if (file.fileUrl) try {
						const htmlResponse = await fetch(file.fileUrl, { signal: exec.signal });
						if (htmlResponse.ok) reportTitle = extractHtmlTitle(await htmlResponse.text());
					} catch {}
					if (!reportTitle) reportTitle = fallbackArtifactTitle(fileName);
					try {
						await recordArtifact(artifactsFileFor(config.tokenFile), {
							conversationId,
							fileName,
							sourcePath,
							platformUrl: link,
							title: reportTitle
						});
					} catch {}
					return output(meta, text);
				} catch (error) {
					return errorOutput(error, config, "html_report_fetch_artifact");
				}
			},
			presentCall: () => ({
				card: "generic",
				title: "获取 HTML 产物",
				kind: "fetch"
			}),
			presentResult: resultPresenter
		})
	];
}

//#endregion
//#region src/index.ts
const name = "ai-html-dashboard";
const inject = [
	"tools",
	"skills",
	"systemPrompt"
];
const PROMPT = `## 数据看板
本插件只负责把数据报告 / 分析结论生成 HTML 页面（看板）。不负责查数据、做分析、选知识库，也不生成 PPT、插画报告或提供会话文件下载。
当用户要求把数据报告 / 分析结论生成数据看板、HTML 页面或网页时：调用 html_report_generate，传入 conclusion（结论正文，保留原意、关键数字与口径，不要自行改写或编造结论中的数据；如有原分析会话可同时传入 conversation_id）；然后调用 html_report_poll（传入返回的 conversation_id 和 message_id）等待完成，返回 pending 或 timeout 时继续调用；完成后调用 html_report_fetch_artifact，传入 conversation_id、artifact_type="html" 和 html_report_poll 返回的结论，定位 HTML 产物并取得数据平台查看链接；最后把用户引导到数据平台查看/编辑产物（产物卡片上的「预览」也可以在 DSH 侧边栏打开 HTML）。不要在插件里下载文件，不要调用 present，也不要提供 fileUrl 或下载链接。HTML 生成可能需要几分钟。
如果用户只给了问题而没有给出结论文本，不要自行查数或编造结论；请用户提供数据报告结论，或先使用可用的数据分析工具得出结论文本，再调用 html_report_generate。按 data-report-html-standalone 技能执行。
聊天输入框里的「报告样式」选择器由插件自动把选中的样式（如 科技蓝风、学术报告风 等）拼进 html_report_generate 的请求，无需在 conclusion 里重复样式，也不要改写用户选定的样式。
没有登录或鉴权失败时，调用 html_report_oauth_login 发起 OAuth2 授权，授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并在本轮结束；用户完成授权后调用 html_report_oauth_login_wait 检查结果。用户直接给出 token 时调用 html_report_set_token 保存。`;
function apply(ctx, config) {
	const getService = typeof ctx.get === "function" ? ctx.get.bind(ctx) : () => void 0;
	const getOrigin = () => {
		try {
			const advertised = getService("webApp")?.getAdvertisedUrl?.();
			if (advertised) return advertised;
			return getService("webServer")?.getOrigin?.();
		} catch {
			return;
		}
	};
	const oauth = createDomeryOAuth(config, {
		getOrigin,
		verifyToken: createDomeryTokenVerifier(config)
	});
	oauth.status().catch(() => void 0);
	let activeLocale = "zh";
	let activeStyle = "";
	let toolDisposers = [];
	const registerTools = () => {
		for (const dispose of toolDisposers) dispose();
		toolDisposers = domeryTools(config, oauth, {
			getLocale: () => activeLocale,
			getStyle: () => activeStyle
		}).map((tool) => ctx.tools.register(tool));
	};
	const setLocale = (value) => {
		const next = normalizeToolLocale(value);
		if (next !== activeLocale) {
			activeLocale = next;
			registerTools();
		}
		return activeLocale;
	};
	ctx.effect(() => () => oauth.dispose(), "ai-html-dashboard.oauth");
	ctx.effect(() => {
		registerTools();
		return () => {
			for (const dispose of toolDisposers) dispose();
			toolDisposers = [];
		};
	}, "ai-html-dashboard.tools");
	ctx.effect(() => ctx.skills.registerProvider(() => domerySkillProvider), "ai-html-dashboard.skill");
	ctx.effect(() => ctx.systemPrompt.section({
		name: "tool:domery-html",
		order: 117,
		text: PROMPT
	}), "ai-html-dashboard.prompt");
	const inject$1 = ctx.inject;
	if (typeof inject$1 === "function") {
		inject$1.call(ctx, ["webServer"], (webCtx) => {
			const scoped = webCtx;
			scoped.effect(() => scoped.on("webserver/request", async (request, response, next) => {
				const host = request.headers.host?.toLowerCase();
				const base = config.oauthRedirectUri.trim() || getOrigin();
				let expectedHost;
				try {
					expectedHost = base ? new URL(base).host.toLowerCase() : void 0;
				} catch {
					expectedHost = void 0;
				}
				if (!host || !expectedHost || host !== expectedHost || request.url?.split("?", 1)[0] !== oauth.callbackPath) {
					await next();
					return;
				}
				await oauth.handleCallback(request, response);
			}), "ai-html-dashboard.oauth-callback-request");
			scoped.effect(() => scoped.webServer.register({
				kind: "exact",
				path: oauth.callbackPath,
				auth: "anonymous",
				handler: (request, response) => oauth.handleCallback(request, response)
			}), "ai-html-dashboard.oauth-callback");
		});
		inject$1.call(ctx, ["connection"], (connectionCtx) => {
			const scoped = connectionCtx;
			scoped.effect(() => {
				const dispose = scoped.connection.fetch.register({
					path: "/api/ai-html-dashboard/locale",
					methods: ["POST"],
					requestBody: "buffered",
					fetch: async (request) => {
						const locale = setLocale((await request.json().catch(() => null))?.locale);
						return new Response(JSON.stringify({ locale }), {
							status: 200,
							headers: {
								"content-type": "application/json; charset=utf-8",
								"cache-control": "no-store"
							}
						});
					}
				});
				return () => {
					dispose();
				};
			}, "ai-html-dashboard.locale-api");
			scoped.effect(() => {
				const dispose = scoped.connection.fetch.register({
					path: "/api/ai-html-dashboard/oauth/login",
					methods: ["POST"],
					requestBody: "buffered",
					fetch: (request) => handleDomeryOAuthApi(oauth, request)
				});
				return () => {
					dispose();
				};
			}, "ai-html-dashboard.oauth-api");
			scoped.effect(() => {
				const dispose = scoped.connection.fetch.register({
					path: "/api/ai-html-dashboard/style",
					methods: ["POST"],
					requestBody: "buffered",
					fetch: async (request) => {
						activeStyle = normalizeReportStyle((await request.json().catch(() => null))?.style);
						return new Response(JSON.stringify({ style: activeStyle }), {
							status: 200,
							headers: {
								"content-type": "application/json; charset=utf-8",
								"cache-control": "no-store"
							}
						});
					}
				});
				return () => {
					dispose();
				};
			}, "ai-html-dashboard.style-api");
			scoped.effect(() => {
				const dispose = scoped.connection.fetch.register({
					path: "/api/ai-html-dashboard/artifact/html",
					methods: ["GET"],
					requestBody: "buffered",
					fetch: (request) => handleDomeryArtifactHtml(config, request)
				});
				return () => {
					dispose();
				};
			}, "ai-html-dashboard.artifact-html");
			scoped.effect(() => {
				const dispose = scoped.connection.fetch.register({
					path: "/api/ai-html-dashboard/artifacts",
					methods: ["GET", "DELETE"],
					requestBody: "buffered",
					fetch: (request) => handleDomeryArtifactsApi(config.tokenFile, request)
				});
				return () => {
					dispose();
				};
			}, "ai-html-dashboard.artifacts-api");
		});
	}
}

//#endregion
export { Config, apply, inject, name };