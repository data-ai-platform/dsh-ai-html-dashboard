import z from "@deepseek-ai/schemastery";
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { BUNDLED_SKILL_RANK } from "@deepseek-ai/dsh-skill";
import { defineTool } from "@deepseek-ai/dsh-tools";

//#region src/fragment.ts
/**
* 数据平台插件的共享契约层：Node 端、浏览器端、测试三方共用的纯函数。
* 这里不 import 任何 Node 内置模块，保证浏览器沙箱可直接打包。
*/
/**
* 环境域名：默认生产域名 https://domery.ai，构建时可通过 DOMERY_BASE_URL 注入（tsdown define）。
*/
const DOMERY_BASE_URL = "https://domery.ai".replace(/\/+$/, "");
const TOKEN_PAGE_URL = `${DOMERY_BASE_URL}/skills-token`;
const KNOWLEDGE_PAGE_URL = `${DOMERY_BASE_URL}/knowledge`;
const PLATFORM_URL_PREFIX = `${DOMERY_BASE_URL}/ai-chat?conversation=`;
const GROUP_LABEL = {
	user: "自有",
	shared: "共享",
	market: "广场"
};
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
function normalizeItems(raw) {
	return asArray(raw).map((entry) => {
		const item = asRecord(entry);
		return {
			id: firstString(item, [
				"item_id",
				"itemId",
				"knowledge_id",
				"id",
				"uuid",
				"value"
			]),
			name: firstString(item, [
				"item_name",
				"name",
				"title",
				"label",
				"knowledge_name"
			]) || "未命名知识项"
		};
	}).filter((item) => item.id !== "");
}
function repoFrom(entry, group) {
	const repo = asRecord(entry);
	const id = firstString(repo, [
		"repo_id",
		"repoId",
		"id",
		"uuid",
		"value"
	]);
	if (!id) return void 0;
	return {
		id,
		name: firstString(repo, [
			"repo_name",
			"name",
			"title",
			"label"
		]) || "未命名知识库",
		description: firstString(repo, [
			"description",
			"desc",
			"repo_desc",
			"remark"
		]),
		group,
		items: normalizeItems(firstArray(repo, [
			"items",
			"item_list",
			"knowledge_list",
			"knowledge",
			"children"
		]))
	};
}
function normalizeRepos(raw) {
	const root = asRecord(raw);
	const data = asRecord(root.data ?? root);
	const groups = [
		{
			group: "user",
			value: data.user ?? data.own ?? data.self
		},
		{
			group: "shared",
			value: data.shared ?? data.share
		},
		{
			group: "market",
			value: data.market
		}
	];
	const repos = [];
	for (const { group, value } of groups) for (const entry of asArray(value)) {
		const repo = repoFrom(entry, group);
		if (repo) repos.push(repo);
	}
	if (repos.length === 0 && Array.isArray(root.data)) for (const entry of root.data) {
		const repo = repoFrom(entry, "user");
		if (repo) repos.push(repo);
	}
	return repos;
}
function filterRepos(repos, keyword) {
	const needle = keyword.trim().toLowerCase();
	if (!needle) return repos;
	return repos.filter((repo) => `${repo.name} ${repo.description} ${repo.id} ${repo.items.map((i) => `${i.name} ${i.id}`).join(" ")}`.toLowerCase().includes(needle));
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
function workspaceFilesDigest(files, total, conversationId, limit) {
	if (total === 0) return `会话 ${conversationId} 没有产物文件。`;
	const lines = files.slice(0, limit).map((file) => `- ${file.path}${file.fileUrl ? `：${file.fileUrl}` : "（无下载链接）"}`);
	const tail = files.length > limit ? `已列出前 ${limit} 个；更多文件请按需再次调用 workspace_files。` : "以上为全部文件。";
	return `会话 ${conversationId} 共有 ${total} 个产物文件：\n${lines.join("\n")}\n${tail}\n链接是预签名地址，默认 20 分钟内有效；使用前请重新调用 workspace_files 获取最新链接。`;
}
function groupSummary(repos) {
	return [
		"user",
		"shared",
		"market"
	].map((group) => ({
		group,
		count: repos.filter((r) => r.group === group).length
	})).filter(({ count }) => count > 0).map(({ group, count }) => `${GROUP_LABEL[group]} ${count}`).join(" / ");
}
function repoDigest(repos, total, keyword, limit) {
	if (total === 0) return `知识库列表为空。可打开 ${KNOWLEDGE_PAGE_URL} 创建知识库。`;
	const lines = repos.slice(0, limit).map((repo) => {
		const items = repo.items.map((item) => `${item.id}:${item.name}`).join("、") || "无知识项";
		const desc = repo.description ? `（${repo.description}）` : "";
		return `[${repo.id}] ${repo.name}${desc} [${GROUP_LABEL[repo.group]}] | 知识项：${items}`;
	});
	const summary = groupSummary(repos);
	const counts = summary ? `（${summary}）` : "";
	const head = keyword ? `按关键词「${keyword}」命中 ${repos.length}/${total} 个知识库${counts}。` : `共 ${total} 个知识库${counts}。`;
	const tail = repos.length > limit ? `已列出前 ${limit} 个，继续用 keyword 缩小范围。` : "完整列表已渲染在卡片中。";
	return `${head}\n${lines.join("\n")}\n${tail}`;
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
const ARTIFACT_EXTENSIONS = {
	ppt: [[".pptx", ".ppt"]],
	html: [[".html", ".htm"]],
	illustration: [[".html", ".htm"], [
		".png",
		".jpg",
		".jpeg",
		".webp",
		".svg"
	]]
};
function artifactExtensionOf(name$1) {
	const base = basenameOfPath(name$1).toLowerCase();
	const index = base.lastIndexOf(".");
	return index < 0 ? "" : base.slice(index);
}
function fileHasArtifactExtension(file, extensions) {
	return [file.name, file.path].some((name$1) => {
		const extension = artifactExtensionOf(name$1);
		return extension !== "" && extensions.includes(extension);
	});
}
const VIEW_ONLY_ARTIFACT_EXTENSIONS = new Set([
	".ppt",
	".pptx",
	".html",
	".htm"
]);
/** 生成类视觉产物（PPT / HTML）不在插件里提供下载，统一引导到数据平台查看。 */
function isViewOnlyArtifactName(name$1) {
	return VIEW_ONLY_ARTIFACT_EXTENSIONS.has(artifactExtensionOf(name$1));
}
function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/**
* 在 workspace_files 结果里按产物类型找文件：优先选文件名出现在结论里的那个，
* 多个候选时取结论里最后出现的文件；只有一个候选时直接使用。
* 插画报告以 HTML 报告为主产物，只有没有 HTML 时才回退到图片。
*/
function selectArtifactFile(files, conclusion, artifactType) {
	const haystack = conclusion.toLowerCase();
	for (const extensions of ARTIFACT_EXTENSIONS[artifactType]) {
		const candidates = files.filter((file) => fileHasArtifactExtension(file, extensions));
		if (candidates.length === 0) continue;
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
		return;
	}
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
function artifactTypeFrom(value) {
	return value === "ppt" || value === "html" || value === "illustration" ? value : void 0;
}
function domeryMetaFrom(meta) {
	const root = asRecord(meta);
	const rawKind = asString(root.kind);
	const legacyArtifact = rawKind === "domery-ppt-request" || rawKind === "domery-ppt";
	const kind = rawKind === "domery-ppt-request" ? "domery-artifact-request" : rawKind === "domery-ppt" ? "domery-artifact" : rawKind;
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
		detail: asString(root.detail)
	};
	if (kind === "domery-repos") return {
		kind,
		repos: normalizeReposFromMeta(root.repos),
		total: typeof root.total === "number" ? root.total : 0,
		userCount: typeof root.userCount === "number" ? root.userCount : 0,
		sharedCount: typeof root.sharedCount === "number" ? root.sharedCount : 0,
		marketCount: typeof root.marketCount === "number" ? root.marketCount : 0,
		truncated: root.truncated === true,
		keyword: asString(root.keyword)
	};
	if (kind === "domery-ask") return {
		kind,
		question: asString(root.question),
		conversationId: asString(root.conversationId),
		messageId: asString(root.messageId),
		platformUrl: asString(root.platformUrl),
		repoIds: asArray(root.repoIds).map(asString).filter(Boolean),
		itemIds: asArray(root.itemIds).map(asString).filter(Boolean),
		followup: root.followup === true
	};
	if (kind === "domery-artifact-request") {
		const artifactType = legacyArtifact ? "ppt" : artifactTypeFrom(root.artifactType);
		if (!artifactType) return void 0;
		return {
			kind,
			artifactType,
			conversationId: asString(root.conversationId),
			messageId: asString(root.messageId),
			platformUrl: asString(root.platformUrl),
			followup: root.followup === true
		};
	}
	if (kind === "domery-artifact") {
		const artifactType = legacyArtifact ? "ppt" : artifactTypeFrom(root.artifactType);
		if (!artifactType) return void 0;
		return {
			kind,
			artifactType,
			fileName: asString(root.fileName),
			sourcePath: asString(root.sourcePath),
			conversationId: asString(root.conversationId),
			platformUrl: asString(root.platformUrl),
			message: asString(root.message)
		};
	}
	if (kind === "domery-files") return {
		kind,
		conversationId: asString(root.conversationId),
		platformUrl: asString(root.platformUrl),
		files: asArray(root.files).map((entry) => {
			const file = asRecord(entry);
			return {
				path: asString(file.path),
				name: asString(file.name) || "未命名文件",
				fileUrl: asString(file.fileUrl)
			};
		}).filter((file) => file.path !== "" || file.fileUrl !== ""),
		total: typeof root.total === "number" ? root.total : 0,
		truncated: root.truncated === true
	};
	if (kind === "domery-upload") return {
		kind,
		fileName: asString(root.fileName),
		itemId: asString(root.itemId),
		repoId: asString(root.repoId),
		name: asString(root.name) || "未命名知识项",
		description: asString(root.description),
		sourceType: asString(root.sourceType),
		sourceUrl: asString(root.sourceUrl),
		targetRepoSpecified: root.targetRepoSpecified === true
	};
	if (kind === "domery-datasource") return {
		kind,
		repoId: asString(root.repoId),
		successList: asArray(root.successList).map((entry) => {
			const item = asRecord(entry);
			return {
				tableId: asString(item.tableId),
				itemId: asString(item.itemId)
			};
		}).filter((item) => item.tableId !== "" || item.itemId !== ""),
		failList: asArray(root.failList).map((entry) => {
			const item = asRecord(entry);
			return {
				tableId: asString(item.tableId),
				errorMsg: asString(item.errorMsg)
			};
		}).filter((item) => item.tableId !== "" || item.errorMsg !== ""),
		successCount: typeof root.successCount === "number" ? root.successCount : 0,
		failCount: typeof root.failCount === "number" ? root.failCount : 0
	};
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
function normalizeReposFromMeta(raw) {
	return asArray(raw).map((entry) => {
		const repo = asRecord(entry);
		return {
			id: asString(repo.id),
			name: asString(repo.name) || "未命名知识库",
			description: asString(repo.description),
			group: repo.group === "shared" || repo.group === "market" ? repo.group : "user",
			items: asArray(repo.items).map((i) => {
				const item = asRecord(i);
				return {
					id: asString(item.id),
					name: asString(item.name) || "未命名知识项"
				};
			})
		};
	});
}

//#endregion
//#region src/config.ts
const API_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/openapi/open/skills`;
const FILE_UPLOAD_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/openapi/open/file_upload`;
const OAUTH_AUTHORIZE_URL = `${DOMERY_BASE_URL}/connect/authorize`;
const OAUTH_TOKEN_URL = `${DOMERY_BASE_URL}/external/abi_shakespeare/oauth/token`;
/** 插件配置：profile / 补丁层可覆盖，凭据本身只落在 tokenFile。 */
const Config = z.object({
	apiUrl: z.string().default(API_URL),
	fileUploadUrl: z.string().default(FILE_UPLOAD_URL),
	oauthAuthorizeUrl: z.string().default(OAUTH_AUTHORIZE_URL),
	oauthTokenUrl: z.string().default(OAUTH_TOKEN_URL),
	oauthClientId: z.string().default("deepseek-harness"),
	oauthScope: z.string().default("skills"),
	oauthRedirectUri: z.string().default(""),
	tokenPageUrl: z.string().default(TOKEN_PAGE_URL),
	knowledgeUrl: z.string().default(KNOWLEDGE_PAGE_URL),
	platformUrlPrefix: z.string().default(PLATFORM_URL_PREFIX),
	tokenFile: z.string().default("~/.dsh/ai-html-dashboard/token"),
	pollIntervalMs: z.number().default(5e3),
	maxWaitMs: z.number().default(18e5),
	requestTimeoutMs: z.number().default(3e4),
	fileUploadTimeoutMs: z.number().default(12e4),
	repoPreviewLimit: z.number().default(20),
	workspaceFilePreviewLimit: z.number().default(30),
	datasourceRegisterTimeoutMs: z.number().default(18e4)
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
	function uploadFile(file, params = {}) {
		const form = new FormData();
		form.append("file", new Blob([file.bytes], { type: file.contentType ?? "application/octet-stream" }), file.fileName);
		if (params.repoId) form.append("repoId", params.repoId);
		if (params.name) form.append("name", params.name);
		if (params.description) form.append("description", params.description);
		return post(config.fileUploadUrl || config.apiUrl, {
			method: "POST",
			headers: { Authorization: `Bearer ${config.token}` },
			body: form
		}, config.fileUploadTimeoutMs ?? config.timeoutMs);
	}
	return {
		repoList: () => request("repo_list", {}),
		newConversation: (params) => request("new", params),
		listMessages: (conversationId) => request("list", {
			conversation_id: conversationId,
			only_summary: true
		}),
		workspaceFiles: (conversationId) => request("workspace_files", { conversation_id: conversationId }),
		datasourceRegister: (params) => request("datasource_register", params),
		uploadFile
	};
}

//#endregion
//#region src/account.ts
/**
* 数据平台 token 校验：启动与插件页状态检查共用同一份校验逻辑。
* 只判断 token 是否还能调通数据平台，不保存状态、不注册 UI。
*/
/**
* 用最轻的接口（repoList）确认 token 仍然可用。
* 鉴权失败会抛 DomeryApiError('auth')，网络问题抛 network/timeout/ssl，
* 由调用方决定如何展示（见 oauth.ts 的 status()）。
*/
function createDomeryTokenVerifier(config) {
	return async (token) => {
		await makeDomeryApi({
			apiUrl: config.apiUrl,
			fileUploadUrl: config.fileUploadUrl,
			token,
			timeoutMs: config.requestTimeoutMs,
			fileUploadTimeoutMs: config.fileUploadTimeoutMs
		}).repoList();
	};
}

//#endregion
//#region src/oauth.ts
/** 数据平台授权（授权码 + PKCE）登录流程。 */
const DEFAULT_CALLBACK_PATH = "/domery/oauth/callback";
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
function expandHome$2(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return resolve(path);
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
async function writeTokenFile(path, token) {
	const file = expandHome$2(path);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, token, {
		encoding: "utf8",
		mode: 384
	});
	await chmod(file, 384);
}
async function readTokenFile(path) {
	try {
		return (await readFile(expandHome$2(path), "utf8")).trim();
	} catch {
		return "";
	}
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
			message: "当前没有进行中的授权，请先调用 oauth_login。"
		};
		if ((active.status === "pending" || active.status === "exchanging") && active.expiresAt <= Date.now()) {
			active.status = "expired";
			active.message = "授权已过期，请重新调用 oauth_login。";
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
				if (verdict.verdict === "invalid") return {
					signedIn: false,
					status: "expired",
					message: "登录已失效，请重新登录。",
					...verdict.detail ? { detail: verdict.detail } : {}
				};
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
function jsonResponse$1(status, body) {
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
	if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return jsonResponse$1(415, {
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
	if (action !== "start" && action !== "check") return jsonResponse$1(400, {
		error: "invalid_action",
		message: "无效的登录操作。"
	});
	try {
		if (action === "start") oauth.startLogin(typeof locale === "string" ? locale : void 0);
		return jsonResponse$1(200, await oauth.status());
	} catch (error) {
		return jsonResponse$1(502, {
			error: "start_failed",
			message: "无法发起登录，请稍后重试。",
			detail: error instanceof Error ? error.message : String(error)
		});
	}
}

//#endregion
//#region src/artifact-preview.ts
const PREVIEW_CACHE_TTL_MS = 600 * 1e3;
const MAX_ARTIFACT_BYTES = 40 * 1024 * 1024;
/** Host officeKit 的 maxPixels 上限是 16,777,216；超了会直接报错。 */
const OFFICE_KIT_MAX_PIXELS = 16777216;
const OFFICE_KIT_MAX_DIMENSION = 2048;
/** 依次尝试：先高清少页，再降 DPI 多页；都放不下时提示去数据平台查看。 */
const SLIDE_ATTEMPTS = [
	{
		dpi: 96,
		maxImages: 16
	},
	{
		dpi: 72,
		maxImages: 24
	},
	{
		dpi: 56,
		maxImages: 40
	}
];
const htmlCache = /* @__PURE__ */ new Map();
const slideCache = /* @__PURE__ */ new Map();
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
function expandHome$1(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return resolve(path);
}
async function readToken$1(config) {
	try {
		return (await readFile(expandHome$1(config.tokenFile), "utf8")).trim();
	} catch {
		return "";
	}
}
function isArtifactType(value) {
	return value === "ppt" || value === "html" || value === "illustration";
}
function pickFile(files, fileName) {
	const wanted = fileName.trim();
	const byName = files.find((file) => file.name === wanted || basenameOfPath(file.path) === wanted);
	if (byName) return byName;
	const lowered = wanted.toLowerCase();
	return files.find((file) => (file.name || file.path).toLowerCase() === lowered);
}
async function loadArtifactBytes(config, conversationId, fileName, signal) {
	const token = await readToken$1(config);
	if (!token) throw new Error("还没有登录，请先登录后重试。");
	const file = pickFile(normalizeWorkspaceFiles(await makeDomeryApi({
		apiUrl: config.apiUrl,
		fileUploadUrl: config.fileUploadUrl,
		token,
		timeoutMs: config.requestTimeoutMs,
		fileUploadTimeoutMs: config.fileUploadTimeoutMs
	}, fetch, signal).workspaceFiles(conversationId)), fileName);
	if (!file) throw new Error(`会话里没有找到产物「${fileName}」。`);
	if (!file.fileUrl) throw new Error(`产物「${fileName}」没有可用的预览链接。`);
	const response = await fetch(file.fileUrl, { signal });
	if (!response.ok) throw new Error(`读取产物失败：HTTP ${response.status}`);
	if (Number(response.headers.get("content-length") ?? "0") > MAX_ARTIFACT_BYTES) throw new Error("产物过大，请在数据平台中查看。");
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength === 0) throw new Error("产物内容为空。");
	if (bytes.byteLength > MAX_ARTIFACT_BYTES) throw new Error("产物过大，请在数据平台中查看。");
	return {
		file,
		bytes,
		version: file.fileUrl
	};
}
function dataUrl(png) {
	return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}
/** 生成 PPT 每页的 PNG data URL；Host 没有 officeKit 时返回 undefined。 */
async function renderSlides(config, getOfficeKit, conversationId, fileName, signal) {
	const officeKit = getOfficeKit();
	if (!officeKit) return "unavailable";
	const { bytes, version } = await loadArtifactBytes(config, conversationId, fileName, signal);
	const extension = fileName.toLowerCase().endsWith(".ppt") ? "ppt" : "pptx";
	let lastError;
	for (const attempt of SLIDE_ATTEMPTS) try {
		const result = await officeKit.renderImages({
			extension,
			source: {
				key: `${conversationId}:${fileName}`,
				version,
				bytes: bytes.byteLength,
				read: async () => ({
					bytes,
					version
				})
			},
			dpi: attempt.dpi,
			maxImages: attempt.maxImages,
			maxPixels: OFFICE_KIT_MAX_PIXELS,
			maxDimension: OFFICE_KIT_MAX_DIMENSION,
			maxBytes: 6 * 1024 * 1024
		}, signal);
		return {
			slides: result.images.map((image) => dataUrl(image.png)),
			pageCount: result.pageCount
		};
	} catch (error) {
		lastError = error;
		const message = error instanceof Error ? error.message : String(error);
		if (!/too-large|too large|maxPixels|maxImages|exceed/i.test(message)) throw error;
	}
	throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
/**
* POST /api/ai-html-dashboard/artifact/preview
* 返回 { mode: 'html' } 或 { mode: 'slides', slides, pageCount }；
* HTML 由 GET /api/ai-html-dashboard/artifact/html 提供，避免把产物链接暴露给浏览器。
*/
async function handleDomeryArtifactPreviewApi(config, getOfficeKit, request) {
	if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return jsonResponse(415, {
		error: "invalid_request",
		message: "请通过 DSH 产物卡片打开预览。"
	});
	let body;
	try {
		body = await request.json();
	} catch {
		body = void 0;
	}
	const record = body !== null && typeof body === "object" ? body : {};
	const conversationId = typeof record.conversationId === "string" ? record.conversationId.trim() : "";
	const fileName = typeof record.fileName === "string" ? record.fileName.trim() : "";
	const artifactType = record.artifactType;
	if (!conversationId || !fileName || !isArtifactType(artifactType)) return jsonResponse(400, {
		error: "invalid_request",
		message: "缺少产物会话、文件名或类型。"
	});
	try {
		if (artifactType === "html" || artifactType === "illustration") return jsonResponse(200, { mode: "html" });
		const key = `${conversationId}:${fileName}`;
		const cached = cacheGet(slideCache, key);
		if (cached) return jsonResponse(200, {
			mode: "slides",
			slides: cached,
			pageCount: cached.length,
			cached: true
		});
		const rendered = await renderSlides(config, getOfficeKit, conversationId, fileName, request.signal);
		if (rendered === "unavailable") return jsonResponse(200, { mode: "unavailable" });
		cacheSet(slideCache, key, rendered.slides);
		return jsonResponse(200, {
			mode: "slides",
			slides: rendered.slides,
			pageCount: rendered.pageCount
		});
	} catch (error) {
		return jsonResponse(502, {
			error: "preview_failed",
			message: error instanceof Error ? error.message : String(error)
		});
	}
}
/** GET /api/ai-html-dashboard/artifact/html：返回产物 HTML 原文，供同源 iframe 加载。 */
async function handleDomeryArtifactHtml(config, request) {
	const query = new URL(request.url).searchParams;
	const conversationId = (query.get("conversationId") ?? "").trim();
	const fileName = (query.get("fileName") ?? "").trim();
	if (!conversationId || !fileName) return jsonResponse(400, {
		error: "invalid_request",
		message: "缺少产物会话或文件名。"
	});
	try {
		const key = `${conversationId}:${fileName}`;
		const html = cacheGet(htmlCache, key) ?? await (async () => {
			const { bytes } = await loadArtifactBytes(config, conversationId, fileName, request.signal);
			const text = new TextDecoder("utf-8").decode(bytes);
			cacheSet(htmlCache, key, text);
			return text;
		})();
		return new Response(html, {
			status: 200,
			headers: {
				"content-type": "text/html; charset=utf-8",
				"cache-control": "private, max-age=300",
				"content-security-policy": "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'"
			}
		});
	} catch (error) {
		return new Response(error instanceof Error ? error.message : String(error), {
			status: 502,
			headers: { "content-type": "text/plain; charset=utf-8" }
		});
	}
}

//#endregion
//#region src/skill.ts
const PROVIDER_NAME = "ai-html-dashboard";
const SKILL_NAME = "data-analysis";
const CANDIDATES = [{
	name: SKILL_NAME,
	description: "用户要查数据、分析数据、跑数、查知识库、分析美股 / 股票行情 / 交易数据，或问 DAU/MAU/留存/转化/GMV/趋势/归因等指标，或提到数据平台、会话产物文件，或要把分析结论生成 PPT / HTML / 插画报告时使用：按「列知识库 → 推荐确认 → 发起分析 → 轮询 → 展示 Markdown 结论」执行。",
	invocation: {
		modelInvocable: true,
		userInvocable: true
	},
	provider: PROVIDER_NAME,
	source: "bundled",
	rank: BUNDLED_SKILL_RANK,
	locator: SKILL_NAME
}];
const BODY = `# 数据分析

这是一个 AI 数据分析助手。分析时先选定知识库（repo_id）与知识项（item_id），再创建会话并取回 Markdown 结论。

## 工作流

### 1. 获取知识库列表
调用 \`list_repos\`。知识库数量较多时传 \`keyword\` 按名称、描述或 ID 过滤。返回文本里每行是一个候选：

\`[repo_id] 知识库名称（描述） [自有/共享/广场] | 知识项：item_id:名称、…\`

完整列表以卡片形式呈现给用户。

> **默认美股知识库**：每个用户默认安装了「US Equity Daily Trading Data」（广场分组），含知识项「US Equities Adjusted Daily Quotes (EOD)」。用户问美股、股票行情、交易数据时，用 \`keyword="US Equity"\` 定位它，直接推荐并用自己的 \`repo_id\` / \`item_id\` 发起 \`ask\`，不要让用户先自建知识库。

### 2. 推荐并确认
从清单里挑出与问题最相关的知识库和知识项，按下面的格式推荐，等用户确认：

\`\`\`
根据你的问题，我推荐使用以下知识库：
📚 知识库：<name>（<description>）
   - 知识项：<item_name>

确认使用这个知识库，还是要换一个？
\`\`\`

### 3. 发起分析
调用 \`ask\`：\`question\` 保持用户原意，\`repo_ids\` / \`item_ids\` 用第 2 步确认的 ID。返回 \`conversation_id\` 后告诉用户：

\`\`\`
💡 你也可以在数据平台直接查看分析过程和结果：
${PLATFORM_URL_PREFIX}<conversation_id>
\`\`\`

### 4. 轮询结果
调用 \`poll\` 并传入 \`conversation_id\`；如果工具返回了 \`message_id\`，一并传入。工具按配置的间隔轮询，直到对应的 system 消息 \`status == 0\`。
单次 \`poll\` 默认最长等待 30 分钟；返回 \`pending\` 或 \`timeout\` 时再次调用 \`poll\` 继续等待，并把平台链接一并给用户。

### 5. 展示结论
\`poll\` 返回的 \`content\` 是 Markdown，直接作为结论展示。回答严格依据工具返回的数值与口径，附平台查看链接。

### 6. 多轮追问
复用同一个 \`conversation_id\`，回到第 3 步传入新问题即可。

## 可选能力

### 把分析结论做成 PPT / HTML / 插画报告
用户要把分析结论做成视觉产物时，按目标类型选择工具：

- PPT：\`make_ppt\`，\`artifact_type="ppt"\`
- HTML 页面：\`make_html\`，\`artifact_type="html"\`
- 插画报告：\`make_illustration_report\`，\`artifact_type="illustration"\`

按以下顺序执行：

1. 调用对应 make 工具，\`conclusion\` 传分析结论正文；如有原分析会话，同时传 \`conversation_id\`（在原会话里追问）；需要关联知识库时可选传 \`repo_ids\` / \`item_ids\`。工具会在结论后追加对应指令并调用 \`new\`：PPT / HTML 追加「请使用这个结论生成ppt|html，并将产物的详细路径写到结论中」，插画报告追加「请使用这个结论生成插画报告（使用画图工具），并将产物的详细路径写到结论中」。DSH 界面是英文时，追加的指令与工具描述自动切换为英文。
2. 工具返回 \`conversation_id\` 和 \`message_id\` 后，调用 \`poll\`，传入 \`conversation_id\` 和 \`message_id\`，直到生成完成。HTML / 插画报告可能耗时数分钟，\`pending\` / \`timeout\` 时继续轮询。
3. 调用 \`fetch_artifact\`，传入 \`conversation_id\`、\`artifact_type\` 和 \`poll\` 返回的结论。它会调用 \`workspace_files\`，按结论中的产物路径定位产物，返回产物卡片和数据平台查看链接。
4. 把用户引导到数据平台查看/编辑该产物；不要下载文件，不要调用 \`present\`，也不要把 \`workspace_files\` 的预签名链接提供给用户。

不要把结论直接当普通分析发出去，也不要跳过 \`fetch_artifact\`；生成是异步的，必须等待 \`poll\` 完成。

### 会话产物文件
分析完成后，用户要图表、Excel 等其他产物文件时，调用 \`workspace_files\` 并传入 \`conversation_id\`。返回文件路径与预签名下载链接；链接默认 20 分钟有效，每次提供给用户前重新调用获取最新链接，不要缓存旧链接。PPT / HTML / 插画报告等生成产物不要下载，使用上面的生成流程和 \`fetch_artifact\` 引导到数据平台查看。

## Token 流程

需要登录时，优先调用 \`oauth_login\` 发起 OAuth2 授权。授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并结束本轮；用户完成浏览器授权后调用 \`oauth_login_wait\` 检查结果，成功后 token 会自动保存，继续原问题。
也可以打开 ${TOKEN_PAGE_URL} 复制个人 token 交给助手，助手调用 \`set_token\` 保存。
工具返回鉴权失败时，重新走上述登录流程。

## 异常处理

- 工具提示「还没有登录」或鉴权失败 → 走 Token 流程。
- 提示鉴权服务暂时不可用、网络失败或超时 → 稍后重试当前工具。
- 提示 HTTPS 证书校验失败 → 检查本机企业根证书链、系统时间与网络链路后重试。
- 知识库列表为空 → 引导用户打开 ${KNOWLEDGE_PAGE_URL} 创建知识库。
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
const ARTIFACT_TYPE_VALUES = [
	"ppt",
	"html",
	"illustration"
];
const ARTIFACT_LABELS = {
	ppt: "PPT",
	html: "HTML",
	illustration: "插画报告"
};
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
async function readToken(config) {
	try {
		return (await readFile(expandHome(config.tokenFile), "utf8")).trim();
	} catch {
		return "";
	}
}
function noToken(config) {
	const file = expandHome(config.tokenFile);
	return output({
		kind: "domery-token",
		tokenFile: file,
		hasToken: false
	}, `还没有登录。请先调用 oauth_login 发起 OAuth2 登录，或打开 ${config.tokenPageUrl} 复制 token，交给助手调用 set_token 写入 ${file} 后重试。`);
}
function describeError(error, config) {
	if (error instanceof DomeryApiError) switch (error.kind) {
		case "auth": return `鉴权失败（${error.message}）。请调用 oauth_login 重新登录，或打开 ${config.tokenPageUrl} 重新取 token 后调用 set_token 保存。`;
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
		case "domery-repos": return `知识库 · ${meta.total} 个`;
		case "domery-ask": return `分析 · ${meta.followup ? "追问" : "新会话"}`;
		case "domery-artifact-request": return `${ARTIFACT_LABELS[meta.artifactType]} · 已发起`;
		case "domery-artifact": return `${ARTIFACT_LABELS[meta.artifactType]} · ${meta.fileName || "产物"}`;
		case "domery-files": return `数据平台会话文件 · ${meta.total} 个`;
		case "domery-upload": return `数据平台上传 · ${meta.name || meta.fileName}`;
		case "domery-datasource": return `数据平台数据源注册 · 成功 ${meta.successCount} / 失败 ${meta.failCount}`;
		case "domery-poll": return `数据平台结果 · ${meta.status}`;
		case "domery-error": return `数据平台 · ${meta.tool} 调用失败`;
	}
}
function oauthLoginText() {
	return "已生成数据平台授权链接。请在下方卡片中点击「打开数据平台授权页面」完成授权，完成后调用 oauth_login_wait 检查登录结果。";
}
function oauthWaitText(result) {
	switch (result.status) {
		case "authorized": return "数据平台授权成功，token 已保存。可以继续调用数据平台工具。";
		case "pending": return "授权尚未完成。请让用户点击卡片中的「打开数据平台授权页面」完成授权，然后再调用 oauth_login_wait。";
		case "failed": return `数据平台授权失败：${result.message}。请重新调用 oauth_login 发起授权。`;
		case "expired": return "数据平台授权已过期，请重新调用 oauth_login 发起授权。";
		default: return "当前没有进行中的数据平台授权，请先调用 oauth_login。";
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
	const buildLocale = currentLocale();
	const apiFor = (token, signal, timeoutMs = config.requestTimeoutMs) => makeDomeryApi({
		apiUrl: config.apiUrl,
		fileUploadUrl: config.fileUploadUrl,
		token,
		timeoutMs,
		fileUploadTimeoutMs: config.fileUploadTimeoutMs
	}, fetch, signal);
	const setToken = defineTool({
		name: "set_token",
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
			if (!token) throw new Error("set_token: token 是必填参数");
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
			}, `Token 已写入 ${file}（权限 600）。接下来可以调用 list_repos 查看知识库。`);
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 保存 Token",
			kind: "other"
		}),
		presentResult: resultPresenter
	});
	const oauthLogin = defineTool({
		name: "oauth_login",
		description: "发起数据平台授权登录（公开客户端 + PKCE）。授权链接显示在卡片中；没有 token 或鉴权失败时调用。让用户在浏览器完成授权，再调用 oauth_login_wait 获取结果。",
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
					detail: result.detail ?? ""
				}, oauthLoginText());
			} catch (error) {
				return errorOutput(error, config, "oauth_login");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 授权登录",
			kind: "other"
		}),
		presentResult: resultPresenter
	});
	const oauthLoginWait = defineTool({
		name: "oauth_login_wait",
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
					detail: result.detail ?? ""
				}, oauthWaitText(result));
			} catch (error) {
				return errorOutput(error, config, "oauth_login_wait");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 检查授权",
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	const listRepos = defineTool({
		name: "list_repos",
		description: "获取数据平台知识库与知识项列表（自有 / 共享 / 广场），返回带 repo_id / item_id 的候选清单。用户要查数据、查知识库、选数据源时先调用；知识库很多时传 keyword 按名称或 ID 缩小范围。默认已为每个用户安装美股知识库「US Equity Daily Trading Data」（知识项「US Equities Adjusted Daily Quotes (EOD)」），用户要分析美股 / 股票行情 / 交易数据时，用 keyword=\"US Equity\" 找到它并直接推荐使用。",
		parameters: { keyword: {
			type: "string",
			description: "按知识库名称、描述、ID 或知识项名称过滤的关键词"
		} },
		output: {
			schema: OUTPUT_SCHEMA,
			render: (_args, value) => [{
				type: "text",
				text: value.text
			}],
			presentationMeta: (_args, value) => value.payload
		},
		isConcurrencySafe: () => true,
		async execute(args, exec) {
			const token = await readToken(config);
			if (!token) return noToken(config);
			const keyword = args.keyword ?? "";
			try {
				const repos = normalizeRepos(await apiFor(token, exec.signal).repoList());
				const matched = filterRepos(repos, keyword);
				const limit = Math.max(1, Math.floor(config.repoPreviewLimit));
				return output({
					kind: "domery-repos",
					repos: matched,
					total: repos.length,
					userCount: repos.filter((r) => r.group === "user").length,
					sharedCount: repos.filter((r) => r.group === "shared").length,
					marketCount: repos.filter((r) => r.group === "market").length,
					truncated: matched.length > limit,
					keyword
				}, repoDigest(matched, repos.length, keyword, limit));
			} catch (error) {
				return errorOutput(error, config, "list_repos");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 获取知识库",
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	const ask = defineTool({
		name: "ask",
		description: "在数据平台发起一次数据分析或在同一会话内追问，返回 conversation_id 与平台查看链接。传 question；用 repo_ids / item_ids 指定知识库与知识项；追问时传已有 conversation_id。",
		parameters: {
			question: {
				type: "string",
				required: true,
				description: "要分析的问题，保持用户原意"
			},
			repo_ids: {
				type: "array",
				items: { type: "string" },
				description: "list_repos 返回的 repo_id 列表"
			},
			item_ids: {
				type: "array",
				items: { type: "string" },
				description: "list_repos 返回的知识项 item_id 列表"
			},
			conversation_id: {
				type: "string",
				description: "已有会话 ID，追问时传入"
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
			const question = args.question.trim();
			if (!question) throw new Error("ask: question 是必填参数");
			const token = await readToken(config);
			if (!token) return noToken(config);
			const repoIds = args.repo_ids ?? [];
			const itemIds = args.item_ids ?? [];
			const repoInfo = [];
			if (repoIds.length > 0) repoInfo.push({
				type: "table_repo",
				values: repoIds
			});
			if (itemIds.length > 0) repoInfo.push({
				type: "table_knowledge",
				values: itemIds
			});
			try {
				const result = await apiFor(token, exec.signal).newConversation({
					content: question,
					repo_info: repoInfo,
					...args.conversation_id ? { conversation_id: args.conversation_id } : {}
				});
				const conversationId = conversationIdFrom(result) || args.conversation_id || "";
				const messageId = messageIdFrom(result);
				const link = platformUrl(config.platformUrlPrefix, conversationId);
				return output({
					kind: "domery-ask",
					question,
					conversationId,
					messageId,
					platformUrl: link,
					repoIds,
					itemIds,
					followup: Boolean(args.conversation_id)
				}, conversationId ? `已发起分析，conversation_id=${conversationId}${messageId ? `，message_id=${messageId}` : ""}。调用 poll（传入 conversation_id${messageId ? " 和 message_id" : ""}）获取结果。平台查看：${link}` : `已提交分析请求。数据平台返回：${JSON.stringify(result).slice(0, 400)}`);
			} catch (error) {
				return errorOutput(error, config, "ask");
			}
		},
		presentCall: (args) => ({
			card: "generic",
			title: "数据平台 · 发起分析",
			kind: "fetch",
			rawInput: args.question
		}),
		presentResult: resultPresenter
	});
	const artifactSpecs = [
		{
			artifactType: "ppt",
			toolName: "make_ppt",
			label: {
				zh: "PPT",
				en: "PPT"
			},
			requestPhrase: {
				zh: "已发起 PPT 生成",
				en: "PPT generation started"
			},
			presentTitle: "数据平台 · 发起 PPT 生成",
			instruction: {
				zh: "请使用这个结论生成ppt，并将产物的详细路径写到结论中",
				en: "Please generate a PPT from this conclusion and write the artifact path into the conclusion."
			}
		},
		{
			artifactType: "html",
			toolName: "make_html",
			label: {
				zh: "HTML",
				en: "HTML"
			},
			requestPhrase: {
				zh: "已发起 HTML 生成",
				en: "HTML generation started"
			},
			presentTitle: "数据平台 · 发起 HTML 生成",
			instruction: {
				zh: "请使用这个结论生成html，并将产物的详细路径写到结论中",
				en: "Please generate an HTML page from this conclusion and write the artifact path into the conclusion."
			}
		},
		{
			artifactType: "illustration",
			toolName: "make_illustration_report",
			label: {
				zh: "插画报告",
				en: "illustration report"
			},
			requestPhrase: {
				zh: "已发起插画报告生成",
				en: "Illustration report generation started"
			},
			presentTitle: "数据平台 · 发起插画报告",
			instruction: {
				zh: "请使用这个结论生成插画报告（使用画图工具），并将产物的详细路径写到结论中",
				en: "Please generate an illustration report from this conclusion (use the drawing tool) and write the artifact path into the conclusion."
			}
		}
	];
	const artifactParameters = (locale) => ({
		conclusion: {
			type: "string",
			required: true,
			description: locale === "en" ? "Analysis conclusion text (Markdown or plain text)" : "分析结论正文（Markdown 或纯文本）"
		},
		conversation_id: {
			type: "string",
			description: locale === "en" ? "Optional source conversation_id; the new request is appended to that conversation" : "可选，原分析会话的 conversation_id；传入后在原会话中追问"
		},
		repo_ids: {
			type: "array",
			items: { type: "string" },
			description: locale === "en" ? "Optional knowledge-base repo_id list for a new conversation" : "可选，新建会话时使用的知识库 repo_id 列表"
		},
		item_ids: {
			type: "array",
			items: { type: "string" },
			description: locale === "en" ? "Optional knowledge-item item_id list for a new conversation" : "可选，新建会话时使用的知识项 item_id 列表"
		}
	});
	const makeArtifactTool = (spec) => defineTool({
		name: spec.toolName,
		description: buildLocale === "en" ? `Start ${spec.label.en} generation on the data platform from an analysis conclusion: appends "${spec.instruction.en}" to the conclusion and calls new. Pass conclusion; optionally conversation_id (append to an existing conversation), repo_ids or item_ids (knowledge base context for a new conversation). Returns conversation_id and message_id; then call poll, and finally fetch_artifact (artifact_type="${spec.artifactType}") to locate the artifact and get its link. Never download the file.` : `根据分析结论在数据平台发起 ${spec.label.zh} 生成：会在结论末尾追加「${spec.instruction.zh}」并调用 new。传 conclusion；可选传原分析会话 conversation_id（在原会话中追问），或 repo_ids / item_ids（新建会话时关联知识库）。返回 conversation_id 和 message_id；接着用 poll 等待完成，再用 fetch_artifact（artifact_type="${spec.artifactType}"）定位产物并给出数据平台查看链接，不下载文件。`,
		parameters: artifactParameters(buildLocale),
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
			const instruction = spec.instruction[locale];
			const conclusion = args.conclusion.trim();
			if (!conclusion) throw new Error(`${spec.toolName}: ${locale === "en" ? "conclusion is required" : "conclusion 是必填参数"}`);
			const sourceConversationId = args.conversation_id?.trim() ?? "";
			const repoIds = args.repo_ids ?? [];
			const itemIds = args.item_ids ?? [];
			const repoInfo = [];
			if (repoIds.length > 0) repoInfo.push({
				type: "table_repo",
				values: repoIds
			});
			if (itemIds.length > 0) repoInfo.push({
				type: "table_knowledge",
				values: itemIds
			});
			const token = await readToken(config);
			if (!token) return noToken(config);
			const content = conclusion.includes(spec.instruction.zh) || conclusion.includes(spec.instruction.en) ? conclusion : `${conclusion}\n\n${instruction}`;
			try {
				const result = await apiFor(token, exec.signal).newConversation({
					content,
					...sourceConversationId ? { conversation_id: sourceConversationId } : {},
					...repoInfo.length > 0 ? { repo_info: repoInfo } : {}
				});
				const conversationId = conversationIdFrom(result) || sourceConversationId;
				if (!conversationId) throw new Error("数据平台没有返回 conversation_id");
				const messageId = messageIdFrom(result);
				const link = platformUrl(config.platformUrlPrefix, conversationId);
				return output({
					kind: "domery-artifact-request",
					artifactType: spec.artifactType,
					conversationId,
					messageId,
					platformUrl: link,
					followup: Boolean(sourceConversationId)
				}, locale === "en" ? `${spec.requestPhrase.en}: conversation_id=${conversationId}${messageId ? `, message_id=${messageId}` : ""}. Call poll with conversation_id${messageId ? " and message_id" : ""} until it finishes, then call fetch_artifact with conversation_id, artifact_type="${spec.artifactType}" and the poll conclusion to get the artifact card and the link. Do not download the file, do not call present. View on the data platform: ${link}` : `${spec.requestPhrase.zh}，conversation_id=${conversationId}${messageId ? `，message_id=${messageId}` : ""}。请调用 poll（传入 conversation_id${messageId ? " 和 message_id" : ""}）等待完成，完成后调用 fetch_artifact（传入 conversation_id、artifact_type="${spec.artifactType}" 和 poll 返回的结论）获取产物卡片和数据平台查看链接。不要下载文件，也不要调用 present。平台查看：${link}`);
			} catch (error) {
				return errorOutput(error, config, spec.toolName);
			}
		},
		presentCall: () => ({
			card: "generic",
			title: spec.presentTitle,
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	const makeArtifactTools = artifactSpecs.map(makeArtifactTool);
	const poll = defineTool({
		name: "poll",
		description: "轮询数据平台会话结果，直到对应的 system 消息 status 为 0 后返回 Markdown 结论。传 ask / make_ppt / make_html / make_illustration_report 返回的 conversation_id；如果工具返回了 message_id，建议一并传入，避免取到旧消息。单次调用默认最长等待 30 分钟（maxWaitMs=1800000），仍在处理时返回 pending 或 timeout，可再次调用继续等待。",
		parameters: {
			conversation_id: {
				type: "string",
				required: true,
				description: "ask / make_* 返回的 conversation_id"
			},
			message_id: {
				type: "string",
				description: "可选，make_* / ask 返回的 message_id；传入后只等待这条消息"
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
			if (!conversationId) throw new Error("poll: conversation_id 是必填参数");
			const expectedMessageId = args.message_id?.trim() || void 0;
			const token = await readToken(config);
			if (!token) return noToken(config);
			const link = platformUrl(config.platformUrlPrefix, conversationId);
			const api = apiFor(token, exec.signal);
			const started = Date.now();
			let attempts = 0;
			while (true) {
				attempts += 1;
				try {
					const done = lastCompletedMessage(await api.listMessages(conversationId), expectedMessageId);
					if (done) return output({
						kind: "domery-poll",
						conversationId,
						platformUrl: link,
						status: "complete",
						content: done.content,
						attempts,
						waitedMs: Date.now() - started,
						message: "分析完成"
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
				}, `已等待 ${Math.round(waitedMs / 1e3)} 秒仍在处理。再次调用 poll 继续等待，或打开平台查看：${link}`);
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
				}, `轮询已中止，可再次调用 poll 继续等待。平台查看：${link}`);
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 等待分析结果",
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	const fetchArtifact = defineTool({
		name: "fetch_artifact",
		description: "在 PPT / HTML / 插画报告等生成会话完成后定位产物并返回数据平台查看链接：传 conversation_id、poll 返回的结论和 artifact_type。工具会调用 workspace_files，按结论中的产物路径找到对应文件，返回产物卡片和数据平台会话链接；不会下载文件，不要调用 present 或提供下载链接。",
		parameters: {
			conversation_id: {
				type: "string",
				required: true,
				description: "make_* 返回的会话 ID"
			},
			conclusion: {
				type: "string",
				required: true,
				description: "poll 返回的生成结论，用于匹配结论中写出的产物路径"
			},
			artifact_type: {
				type: "string",
				required: true,
				enum: [
					"ppt",
					"html",
					"illustration"
				],
				description: "产物类型：从 make_ppt / make_html / make_illustration_report 返回的 artifact_type 传入"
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
			if (!conversationId) throw new Error("fetch_artifact: conversation_id 是必填参数");
			const conclusion = args.conclusion.trim();
			if (!conclusion) throw new Error("fetch_artifact: conclusion 是必填参数");
			const artifactType = args.artifact_type;
			if (!ARTIFACT_TYPE_VALUES.includes(artifactType)) throw new Error("fetch_artifact: artifact_type 必须是 ppt / html / illustration");
			const token = await readToken(config);
			if (!token) return noToken(config);
			try {
				const selected = selectArtifactFile(normalizeWorkspaceFiles(await apiFor(token, exec.signal).workspaceFiles(conversationId)), conclusion, artifactType);
				const label = ARTIFACT_LABELS[artifactType];
				if (!selected) return errorOutput(/* @__PURE__ */ new Error(`无法在会话产物中定位${label}产物：请确认结论里包含产物路径，或产物已经生成`), config, "fetch_artifact");
				const file = selected.file;
				const fileName = (file.name || file.path || label).trim();
				const sourcePath = file.path || file.name;
				const link = platformUrl(config.platformUrlPrefix, conversationId);
				return output({
					kind: "domery-artifact",
					artifactType,
					fileName,
					sourcePath,
					conversationId,
					platformUrl: link,
					message: selected.matchedInConclusion ? "" : "结论中没有直接出现文件名，已使用会话中符合条件的唯一产物。"
				}, `已定位${label}产物：${fileName}\n产物路径：${sourcePath}${selected.matchedInConclusion ? "" : "\n（结论中没有直接出现文件名，已使用会话中符合条件的唯一产物）"}\n请引导用户去数据平台查看/编辑该产物；不要下载文件，也不要调用 present。数据平台查看：${link}`);
			} catch (error) {
				return errorOutput(error, config, "fetch_artifact");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 获取产物",
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	const workspaceFiles = defineTool({
		name: "workspace_files",
		description: "获取某次数据平台会话的分析产物文件列表与下载链接（图表、Excel 等）。传 conversation_id；返回文件路径与预签名链接，链接默认 20 分钟内有效，每次使用前重新调用。PPT、HTML、插画报告等生成产物请用 fetch_artifact 引导去数据平台查看，不要提供下载链接。",
		parameters: { conversation_id: {
			type: "string",
			required: true,
			description: "ask 返回的会话 ID"
		} },
		output: {
			schema: OUTPUT_SCHEMA,
			render: (_args, value) => [{
				type: "text",
				text: value.text
			}],
			presentationMeta: (_args, value) => value.payload
		},
		isConcurrencySafe: () => true,
		async execute(args, exec) {
			const conversationId = args.conversation_id.trim();
			if (!conversationId) throw new Error("workspace_files: conversation_id 是必填参数");
			const token = await readToken(config);
			if (!token) return noToken(config);
			try {
				const files = normalizeWorkspaceFiles(await apiFor(token, exec.signal).workspaceFiles(conversationId)).map((file) => isViewOnlyArtifactName(file.name) || isViewOnlyArtifactName(file.path) ? {
					...file,
					fileUrl: ""
				} : file);
				const total = files.length;
				const limit = Math.max(1, Math.floor(config.workspaceFilePreviewLimit));
				const link = platformUrl(config.platformUrlPrefix, conversationId);
				const text = workspaceFilesDigest(files, total, conversationId, limit) + (link ? `\n平台查看：${link}` : "") + "\nPPT / HTML 等生成产物不提供下载，请到数据平台查看。";
				return output({
					kind: "domery-files",
					conversationId,
					platformUrl: link,
					files,
					total,
					truncated: total > limit
				}, text);
			} catch (error) {
				return errorOutput(error, config, "workspace_files");
			}
		},
		presentCall: () => ({
			card: "generic",
			title: "数据平台 · 获取会话文件",
			kind: "fetch"
		}),
		presentResult: resultPresenter
	});
	return [
		setToken,
		oauthLogin,
		oauthLoginWait,
		listRepos,
		ask,
		...makeArtifactTools,
		poll,
		fetchArtifact,
		workspaceFiles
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
const PROMPT = `## 数据分析（数据平台）
用户询问业务数据、指标（DAU/MAU/留存/转化/GMV）、趋势、归因、数据洞察、知识库或提到数据平台、查数据、跑数时：
先调用 list_repos 选知识库，再 ask 发起分析，最后 poll 取回 Markdown 结论，按 data-analysis 技能的规范组织回答并附平台链接。
用户要分析美股 / 股票行情 / 交易数据时，优先使用默认安装的美股知识库「US Equity Daily Trading Data」（知识项「US Equities Adjusted Daily Quotes (EOD)」，广场分组）：先调用 list_repos 找到它（可传 keyword "US Equity"），推荐后直接用 ask 发起分析，不要因为用户没有自建知识库就拒绝或让用户先建库。
用户要非生成类的分析产物（图表、Excel 等）时，调用 workspace_files 获取最新下载链接；PPT、HTML、插画报告等生成产物不要下载，统一引导到数据平台查看。
用户要把分析结论做成 PPT / HTML / 插画报告时：按类型调用 make_ppt / make_html / make_illustration_report，传入 conclusion（如有原分析会话可同时传入 conversation_id）；然后调用 poll（传入返回的 conversation_id 和 message_id）等待完成；完成后调用 fetch_artifact，传入 conversation_id、artifact_type 和 poll 返回的结论，定位产物并取得数据平台查看链接；最后把用户引导到数据平台查看/编辑产物。不要在插件里下载文件，不要调用 present，也不要提供 fileUrl 或下载链接。HTML / 插画报告生成可能需要几分钟，poll 返回 pending 或 timeout 时继续调用。插画报告会在结论后追加「请使用这个结论生成插画报告（使用画图工具），并将产物的详细路径写到结论中」；界面语言为英文时，追加的指令和工具描述自动切换为英文。
没有登录或鉴权失败时，调用 oauth_login 发起 OAuth2 授权，授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并在本轮结束；用户完成授权后调用 oauth_login_wait 检查结果。用户直接给出 token 时调用 set_token 保存。`;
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
	let toolDisposers = [];
	const registerTools = () => {
		for (const dispose of toolDisposers) dispose();
		toolDisposers = domeryTools(config, oauth, { getLocale: () => activeLocale }).map((tool) => ctx.tools.register(tool));
	};
	const setLocale = (value) => {
		const next = normalizeToolLocale(value);
		if (next !== activeLocale) {
			activeLocale = next;
			registerTools();
		}
		return activeLocale;
	};
	const getOfficeKit = () => {
		try {
			return getService("officeKit");
		} catch {
			return;
		}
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
		name: "tool:domery",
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
					path: "/api/ai-html-dashboard/artifact/preview",
					methods: ["POST"],
					requestBody: "buffered",
					fetch: (request) => handleDomeryArtifactPreviewApi(config, getOfficeKit, request)
				});
				return () => {
					dispose();
				};
			}, "ai-html-dashboard.artifact-preview-api");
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
		});
	}
}

//#endregion
export { Config, apply, inject, name };