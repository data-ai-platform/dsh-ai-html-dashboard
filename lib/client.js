window.__ModuleLoader__.load({ id: "dsh-ai-html-dashboard", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
let react = require("react");
let react_jsx_runtime = require("react/jsx-runtime");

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
//#region locale/zh.json
var messages$1 = {
	"groupUser": "自有",
	"groupShared": "共享",
	"groupMarket": "广场",
	"titleToken": "Token",
	"titleOAuth": "授权登录",
	"titleOAuthPending": "授权登录 · 待授权",
	"titleOAuthAuthorized": "授权登录 · 已授权",
	"titleOAuthFailed": "授权登录 · 失败",
	"titleOAuthExpired": "授权登录 · 已过期",
	"titleRepos": "知识库 · {total} 个",
	"titleAskNew": "数据分析 · 新会话",
	"titleAskFollowup": "数据分析 · 追问",
	"titleArtifactRequest": "{type} · 已发起",
	"titleArtifact": "{type} · {name}",
	"titleArtifacts": "分析产物 · {total} 个",
	"titleFiles": "会话文件 · {total} 个",
	"titleUpload": "上传 · {name}",
	"titleDatasource": "数据源注册 · 成功 {success} / 失败 {fail}",
	"titlePoll": "数据分析结果 · {status}",
	"titleError": "调用失败",
	"tokenReady": "Token 已就绪",
	"tokenMissing": "等待用户从 Token 页面取 token",
	"openTokenPage": "打开 Token 页面 →",
	"openAuthorizePage": "打开授权页面",
	"oauthNone": "当前没有进行中的授权。",
	"oauthPending": "请在浏览器打开授权页面完成授权，然后返回 DSH。",
	"oauthAuthorized": "授权成功，token 已保存。",
	"oauthFailed": "授权失败，请重新发起授权。",
	"oauthExpired": "授权已过期，请重新发起授权。",
	"reposTotal": "共 {total} 个知识库",
	"reposCounts": "（{counts}）",
	"reposKeyword": " · 关键词「{keyword}」",
	"reposTruncated": " · 卡片仅展示筛选后列表",
	"reposListFallback": "知识库列表",
	"openInSidebar": "在右侧查看",
	"noItems": "无知识项",
	"itemSeparator": "、",
	"filesSession": "会话",
	"filesTotal": "共 {total} 个产物文件",
	"filesNone": "没有产物文件",
	"download": "下载",
	"noDownloadLink": "无下载链接",
	"filesLinkHint": "链接默认 20 分钟内有效，使用前请重新获取；PPT / HTML 等生成产物不提供下载，请到数据平台查看。",
	"viewOnPlatform": "在数据平台查看 →",
	"uploadToRepo": "已上传到指定知识库",
	"uploadToSkills": "已上传到 skills 容器库",
	"viewKnowledgeBase": "去数据平台查看你的知识库",
	"datasourceRepo": "知识库",
	"datasourceCounts": "成功 {success} 张 · 失败 {fail} 张",
	"unknownTable": "未知表",
	"itemIntroduced": "已引入为知识项",
	"registerFailed": "注册失败",
	"datasourceFailHint": "失败项请核对表名或连接信息；注册非幂等，不要直接重复提交。",
	"followup": "追问",
	"newConversation": "新会话",
	"pendingConversation": "待返回",
	"askContext": "知识库 {repos} 个 · 知识项 {items} 个",
	"artifactTypePpt": "PPT",
	"artifactTypeHtml": "HTML",
	"artifactTypeIllustration": "插画报告",
	"artifactRequestMessage": "已发起{type}生成请求，结果会在完成后的产物卡片中展示。",
	"artifactSourcePath": "产物路径",
	"artifactNoDownloadHint": "请在数据平台查看/编辑该产物；插件不提供下载。",
	"artifactPreview": "预览",
	"previewLoading": "正在加载产物预览…",
	"previewReopen": "预览已失效，请从产物卡片重新打开。",
	"previewUnavailable": "当前环境不支持直接预览该产物，请到数据平台查看。",
	"previewSlidesFailed": "没有可预览的页面，请到数据平台查看。",
	"previewSlideAlt": "第 {index} 页",
	"pollComplete": "分析完成",
	"pollPending": "处理中",
	"pollTimeout": "等待超时",
	"pollFailed": "调用失败",
	"pollProgress": "轮询 {attempts} 次 · {seconds}s",
	"pollNoResult": "结果尚未返回",
	"retryToken": "重新获取 Token →",
	"connecting": "正在连接…",
	"failed": "调用失败",
	"resultReturned": "结果已返回",
	"toolSetToken": "保存 Token",
	"toolOAuthLogin": "授权登录",
	"toolOAuthWait": "检查授权",
	"toolListRepos": "获取知识库",
	"toolAsk": "发起分析",
	"toolMakePpt": "发起 PPT 生成",
	"toolMakeHtml": "发起 HTML 生成",
	"toolMakeIllustrationReport": "发起插画报告生成",
	"toolPoll": "等待分析结果",
	"toolFetchArtifact": "获取产物",
	"toolUpload": "上传文件",
	"toolWorkspaceFiles": "获取会话文件",
	"toolDatasource": "注册数据源",
	"listStale": "列表数据已失效，请重新调用工具。",
	"listTitle": "知识库列表",
	"tabTitle": "知识库",
	"tabTitleCount": "知识库 · {total}",
	"loginCheckingStatus": "正在检查登录状态…",
	"loginReauthorizing": "已登录，正在重新授权…",
	"loginWaiting": "等待授权完成",
	"loginSignedIn": "已登录",
	"loginFailed": "登录失败，请重试",
	"loginExpired": "授权已过期，请重新登录",
	"loginSignedOut": "未登录",
	"loginOpenAuthorize": "打开授权页面",
	"loginChecking": "正在检查…",
	"loginStarting": "正在发起…",
	"loginReauthorize": "重新登录",
	"loginSignIn": "登录",
	"accountLabel": "账号",
	"loginStatusReadError": "无法读取登录状态。",
	"loginNoAuthorizeUrl": "没有生成授权链接，请稍后重试。",
	"loginStartError": "无法发起登录。",
	"loginApiHttpError": "登录接口返回 HTTP {status}",
	"loginApiInvalidRequest": "请从 DSH 插件页发起登录。",
	"loginApiInvalidAction": "无效的登录操作。",
	"loginApiFailed": "无法发起登录，请稍后重试。",
	"loginFailedHint": "请重新登录。",
	"loginExpiredHint": "授权已过期，请重新登录。",
	"loginPromptTitle": "登录账号",
	"loginPromptBody": "这个插件需要登录账号才能取数和生成报告。点下面的「登录」完成授权，token 会自动保存。",
	"loginLater": "稍后",
	"artifactOpenInPlatform": "去数据平台查看/编辑"
};

//#endregion
//#region locale/en.json
var messages = {
	"groupUser": "Owned",
	"groupShared": "Shared",
	"groupMarket": "Marketplace",
	"titleToken": "Token",
	"titleOAuth": "Sign-in",
	"titleOAuthPending": "Sign-in · Awaiting authorization",
	"titleOAuthAuthorized": "Sign-in · Authorized",
	"titleOAuthFailed": "Sign-in · Failed",
	"titleOAuthExpired": "Sign-in · Expired",
	"titleRepos": "Knowledge bases · {total}",
	"titleAskNew": "Data platform analysis · New conversation",
	"titleAskFollowup": "Data platform analysis · Follow-up",
	"titleArtifactRequest": "{type} · Requested",
	"titleArtifact": "{type} · {name}",
	"titleArtifacts": "Data platform artifacts · {total}",
	"titleFiles": "Session files · {total}",
	"titleUpload": "Upload · {name}",
	"titleDatasource": "Data platform data source registration · {success} succeeded / {fail} failed",
	"titlePoll": "Data platform analysis result · {status}",
	"titleError": "Request failed",
	"tokenReady": "Token is ready",
	"tokenMissing": "Waiting for a token from the token page",
	"openTokenPage": "Open token page →",
	"openAuthorizePage": "Open the authorization page",
	"oauthNone": "No authorization in progress.",
	"oauthPending": "Complete the authorization in your browser, then return to DSH.",
	"oauthAuthorized": "Authorized; the token is saved.",
	"oauthFailed": "Authorization failed; start it again.",
	"oauthExpired": "Authorization expired; start it again.",
	"reposTotal": "{total} knowledge bases",
	"reposCounts": " ({counts})",
	"reposKeyword": " · Keyword: “{keyword}”",
	"reposTruncated": " · Only filtered results are shown",
	"reposListFallback": "Knowledge bases",
	"openInSidebar": "View in sidebar",
	"noItems": "No items",
	"itemSeparator": ", ",
	"filesSession": "Conversation",
	"filesTotal": "{total} output files",
	"filesNone": "No output files",
	"download": "Download",
	"noDownloadLink": "No download link",
	"filesLinkHint": "Links expire after 20 minutes. Fetch a fresh link before use. Generated PPT / HTML artifacts are not downloadable here; view them in Data platform.",
	"viewOnPlatform": "View on Data platform →",
	"uploadToRepo": "Uploaded to the selected knowledge base",
	"uploadToSkills": "Uploaded to the skills container library",
	"viewKnowledgeBase": "View your knowledge bases in Data platform",
	"datasourceRepo": "Knowledge base",
	"datasourceCounts": "{success} succeeded · {fail} failed",
	"unknownTable": "Unknown table",
	"itemIntroduced": "Added as a knowledge item",
	"registerFailed": "Registration failed",
	"datasourceFailHint": "Check the table names or connection details for failures. Registration is not idempotent; do not resubmit blindly.",
	"followup": "Follow-up",
	"newConversation": "New conversation",
	"pendingConversation": "Pending",
	"askContext": "{repos} knowledge bases · {items} items",
	"artifactTypePpt": "PPT",
	"artifactTypeHtml": "HTML",
	"artifactTypeIllustration": "Illustration report",
	"artifactRequestMessage": "{type} generation request submitted. The result will appear in an artifact card when ready.",
	"artifactSourcePath": "Artifact path",
	"artifactNoDownloadHint": "View or edit this artifact in Data platform; download is not available here.",
	"artifactPreview": "Preview",
	"previewLoading": "Loading artifact preview…",
	"previewReopen": "This preview expired. Reopen it from the artifact card.",
	"previewUnavailable": "This artifact cannot be previewed here. Open it in Data platform.",
	"previewSlidesFailed": "No previewable slides. Open it in Data platform.",
	"previewSlideAlt": "Slide {index}",
	"pollComplete": "Analysis complete",
	"pollPending": "Processing",
	"pollTimeout": "Timed out",
	"pollFailed": "Request failed",
	"pollProgress": "Polled {attempts} times · {seconds}s",
	"pollNoResult": "No result yet",
	"retryToken": "Get a new token →",
	"connecting": "Connecting…",
	"failed": "Request failed",
	"resultReturned": "Result received",
	"toolSetToken": "Save token",
	"toolOAuthLogin": "Sign in",
	"toolOAuthWait": "Check authorization",
	"toolListRepos": "List knowledge bases",
	"toolAsk": "Start analysis",
	"toolMakePpt": "Start PPT generation",
	"toolMakeHtml": "Start HTML generation",
	"toolMakeIllustrationReport": "Start illustrated report",
	"toolPoll": "Wait for the analysis",
	"toolFetchArtifact": "Get artifact",
	"toolUpload": "Upload file",
	"toolWorkspaceFiles": "Get session files",
	"toolDatasource": "Register data source",
	"listStale": "The list is stale; call the tool again.",
	"listTitle": "Knowledge bases",
	"tabTitle": "Knowledge bases",
	"tabTitleCount": "Knowledge bases · {total}",
	"loginCheckingStatus": "Checking the sign-in state…",
	"loginReauthorizing": "Signed in; authorizing again…",
	"loginWaiting": "Waiting for authorization",
	"loginSignedIn": "Signed in",
	"loginFailed": "Sign-in failed; try again",
	"loginExpired": "Authorization expired; sign in again",
	"loginSignedOut": "Not signed in",
	"loginOpenAuthorize": "Open authorization page",
	"loginChecking": "Checking…",
	"loginStarting": "Starting…",
	"loginReauthorize": "Sign in again",
	"loginSignIn": "Sign in",
	"accountLabel": "Account",
	"loginStatusReadError": "Could not read the sign-in state.",
	"loginNoAuthorizeUrl": "No authorization link was created; try again.",
	"loginStartError": "Could not start signing in.",
	"loginApiHttpError": "The sign-in endpoint returned HTTP {status}",
	"loginApiInvalidRequest": "Start signing in from the DSH plugin page.",
	"loginApiInvalidAction": "Invalid sign-in operation.",
	"loginApiFailed": "Could not start signing in; try again.",
	"loginFailedHint": "Sign in again.",
	"loginExpiredHint": "Authorization expired; sign in again.",
	"loginPromptTitle": "Sign in to your account",
	"loginPromptBody": "This plugin needs your account to read data and build reports. Use “Sign in” below; the token is saved automatically.",
	"loginLater": "Later",
	"artifactOpenInPlatform": "View / edit on the data platform"
};

//#endregion
//#region src/client/index.tsx
const name = "ai-html-dashboard";
const inject = [
	"slots",
	"sidebarRight",
	"sidebarRightTabs",
	"locale"
];
const LOCALE_NAMESPACE = "ai-html-dashboard";
const ZH_MESSAGES = messages$1;
const EN_MESSAGES = messages;
const card = {
	border: "1px solid var(--dsw-alias-border-l2)",
	borderRadius: 12,
	background: "var(--dsw-alias-bg-layer-1)",
	color: "var(--dsw-alias-label-primary, #1f2329)",
	padding: "12px 14px",
	fontSize: 13,
	lineHeight: 1.6,
	fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"PingFang SC\", sans-serif",
	overflow: "hidden"
};
const header = {
	display: "flex",
	alignItems: "center",
	gap: 8,
	marginBottom: 8
};
const badge = {
	background: "var(--dsw-alias-bg-layer-2)",
	borderRadius: 6,
	padding: "1px 7px",
	fontSize: 11,
	color: "var(--dsw-alias-label-secondary, #5c6572)"
};
const muted = {
	color: "var(--dsw-alias-label-secondary, #8a929e)",
	fontSize: 12
};
const link = {
	color: "var(--dsw-alias-brand-primary)",
	textDecoration: "none"
};
const mono = {
	fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
	fontSize: 12,
	wordBreak: "break-all"
};
const row = {
	display: "flex",
	justifyContent: "space-between",
	gap: 10,
	padding: "6px 0",
	borderBottom: "1px solid var(--dsw-alias-border-l1)"
};
const table = {
	borderCollapse: "collapse",
	width: "100%",
	fontSize: 12,
	margin: "8px 0"
};
const cell = {
	border: "1px solid var(--dsw-alias-border-l1)",
	padding: "4px 8px",
	textAlign: "left"
};
const button = {
	border: "0.5px solid var(--dsw-alias-border-l2)",
	borderRadius: 999,
	background: "var(--dsw-alias-bg-layer-2)",
	color: "var(--dsw-alias-label-primary, #1f2329)",
	cursor: "pointer",
	fontFamily: "inherit",
	fontSize: 11,
	lineHeight: "18px",
	padding: "2px 9px",
	whiteSpace: "nowrap"
};
const outlineButton = {
	border: "0.5px solid var(--dsw-alias-border-l2)",
	background: "transparent",
	color: "inherit",
	borderRadius: 6,
	padding: "3px 8px",
	fontSize: 12,
	lineHeight: "18px",
	cursor: "pointer",
	textDecoration: "none",
	flex: "none",
	whiteSpace: "nowrap"
};
function groupLabel(group, t) {
	switch (group) {
		case "user": return t("groupUser");
		case "shared": return t("groupShared");
		case "market": return t("groupMarket");
	}
}
function oauthTitle(status, t) {
	switch (status) {
		case "pending": return t("titleOAuthPending");
		case "authorized": return t("titleOAuthAuthorized");
		case "failed": return t("titleOAuthFailed");
		case "expired": return t("titleOAuthExpired");
		default: return t("titleOAuth");
	}
}
function oauthMessage(status, t) {
	switch (status) {
		case "pending": return t("oauthPending");
		case "authorized": return t("oauthAuthorized");
		case "failed": return t("oauthFailed");
		case "expired": return t("oauthExpired");
		default: return t("oauthNone");
	}
}
function pollStatusText(status, t) {
	switch (status) {
		case "complete": return t("pollComplete");
		case "pending": return t("pollPending");
		case "timeout": return t("pollTimeout");
		default: return t("pollFailed");
	}
}
function Shell({ title, children }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		style: card,
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			style: header,
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				style: { fontWeight: 600 },
				children: title
			})
		}), children]
	});
}
function PlatformLink({ url, t }) {
	if (!url) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
		style: link,
		href: url,
		target: "_blank",
		rel: "noreferrer",
		children: t("viewOnPlatform")
	});
}
function PlatformButton({ url, label }) {
	if (!url) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
		style: outlineButton,
		href: url,
		target: "_blank",
		rel: "noreferrer",
		children: label
	});
}
function artifactTypeLabel(type, t) {
	switch (type) {
		case "ppt": return t("artifactTypePpt");
		case "html": return t("artifactTypeHtml");
		case "illustration": return t("artifactTypeIllustration");
	}
}
function inline(text) {
	const parts = [];
	const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
	let cursor = 0;
	let match;
	let key = 0;
	while ((match = pattern.exec(text)) !== null) {
		if (match.index > cursor) parts.push(text.slice(cursor, match.index));
		const token = match[0];
		if (token.startsWith("**")) parts.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: token.slice(2, -2) }, key++));
		else if (token.startsWith("`")) parts.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
			style: mono,
			children: token.slice(1, -1)
		}, key++));
		else {
			const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
			const href = linkMatch?.[2] ?? "";
			parts.push(href.startsWith("http") ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
				style: link,
				href,
				target: "_blank",
				rel: "noreferrer",
				children: linkMatch?.[1]
			}, key++) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: linkMatch?.[1] ?? token }, key++));
		}
		cursor = match.index + token.length;
	}
	if (cursor < text.length) parts.push(text.slice(cursor));
	return parts;
}
/** 轻量 Markdown 渲染：标题、列表、表格、代码块、段落，无第三方依赖。 */
function Markdown({ text }) {
	const nodes = [];
	const lines = text.split("\n");
	let key = 0;
	let index = 0;
	while (index < lines.length) {
		const line = lines[index];
		if (line.trim().startsWith("```")) {
			const code = [];
			index += 1;
			while (index < lines.length && !lines[index].trim().startsWith("```")) {
				code.push(lines[index]);
				index += 1;
			}
			index += 1;
			nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
				style: {
					...mono,
					overflowX: "auto",
					background: "var(--dsw-alias-bg-layer-2)",
					padding: 10,
					borderRadius: 8
				},
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: code.join("\n") })
			}, key++));
			continue;
		}
		const heading = /^(#{1,6})\s+(.*)$/.exec(line);
		if (heading) {
			const level = heading[1].length;
			const style = {
				margin: "10px 0 4px",
				fontSize: level <= 2 ? 16 : level <= 4 ? 14 : 13
			};
			nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...style,
					fontWeight: 600
				},
				children: inline(heading[2])
			}, key++));
			index += 1;
			continue;
		}
		if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
			const items = [];
			while (index < lines.length && (/^\s*[-*]\s+/.test(lines[index]) || /^\s*\d+\.\s+/.test(lines[index]))) {
				items.push(lines[index].replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));
				index += 1;
			}
			nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				style: {
					margin: "4px 0",
					paddingLeft: 20
				},
				children: items.map((item, i) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: inline(item) }, i))
			}, key++));
			continue;
		}
		if (line.trim().startsWith("|")) {
			const rows = [];
			while (index < lines.length && lines[index].trim().startsWith("|")) {
				rows.push(lines[index].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
				index += 1;
			}
			const [head, ...tail] = rows.filter((r) => !r.every((c) => /^[-: ]+$/.test(c)));
			nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
				style: table,
				children: [head && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tr", { children: head.map((c, i) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
					style: cell,
					children: inline(c)
				}, i)) }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: tail.map((r, i) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tr", { children: r.map((c, j) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
					style: cell,
					children: inline(c)
				}, j)) }, i)) })]
			}, key++));
			continue;
		}
		if (line.trim() === "") {
			index += 1;
			continue;
		}
		nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
			style: { margin: "4px 0" },
			children: inline(line)
		}, key++));
		index += 1;
	}
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: nodes });
}
function MetaBody({ meta, t, onOpen, onPreview }) {
	switch (meta.kind) {
		case "domery-token": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: meta.hasToken ? t("tokenReady") : t("tokenMissing")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: mono,
				children: meta.tokenFile
			}),
			!meta.hasToken && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 6 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					style: link,
					href: TOKEN_PAGE_URL,
					target: "_blank",
					rel: "noreferrer",
					children: t("openTokenPage")
				})
			})
		] });
		case "domery-oauth": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: oauthMessage(meta.status, t)
			}),
			meta.detail && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					marginTop: 4,
					wordBreak: "break-word"
				},
				children: meta.detail
			}),
			meta.status === "pending" && meta.authorizeUrl && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 8 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					style: outlineButton,
					href: meta.authorizeUrl,
					target: "_blank",
					rel: "noreferrer",
					children: t("openAuthorizePage")
				})
			})
		] });
		case "domery-repos": {
			const counts = [
				["user", meta.userCount],
				["shared", meta.sharedCount],
				["market", meta.marketCount ?? 0]
			].filter(([, count]) => count > 0).map(([group, count]) => `${groupLabel(group, t)} ${count}`).join(" / ");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					alignItems: "flex-start",
					justifyContent: "space-between",
					gap: 10
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: muted,
					children: [
						t("reposTotal", { total: meta.total }),
						counts ? t("reposCounts", { counts }) : "",
						meta.keyword ? t("reposKeyword", { keyword: meta.keyword }) : "",
						meta.truncated ? t("reposTruncated") : ""
					]
				}), onOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: button,
					onClick: onOpen,
					children: t("openInSidebar")
				})]
			}), meta.repos.map((repo) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: row,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: { fontWeight: 600 },
						children: [
							repo.name,
							" ",
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								style: badge,
								children: groupLabel(repo.group, t)
							})
						]
					}),
					repo.description && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: muted,
						children: repo.description
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: muted,
						children: repo.items.length ? repo.items.map((i) => i.name).join(t("itemSeparator")) : t("noItems")
					})
				] })
			}, repo.id))] });
		}
		case "domery-files": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: muted,
				children: [
					t("filesSession"),
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: mono,
						children: meta.conversationId
					}),
					" · ",
					t("filesTotal", { total: meta.total })
				]
			}),
			meta.files.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: t("filesNone")
			}),
			meta.files.map((file) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: { fontWeight: 600 },
					children: file.name
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: muted,
					children: file.path
				})] }), file.fileUrl ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					style: link,
					href: file.fileUrl,
					target: "_blank",
					rel: "noreferrer",
					children: t("download")
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: muted,
					children: t("noDownloadLink")
				})]
			}, `${file.path}:${file.fileUrl}`)),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					marginTop: 6
				},
				children: t("filesLinkHint")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 8 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlatformLink, {
					url: meta.platformUrl,
					t
				})
			})
		] });
		case "domery-upload": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { fontWeight: 600 },
				children: meta.name || meta.fileName
			}),
			meta.name !== meta.fileName && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: meta.fileName
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: muted,
				children: [meta.targetRepoSpecified ? t("uploadToRepo") : t("uploadToSkills"), meta.sourceType ? ` · ${meta.sourceType}` : ""]
			}),
			meta.description && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: meta.description
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 8 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					style: outlineButton,
					href: KNOWLEDGE_PAGE_URL,
					target: "_blank",
					rel: "noreferrer",
					children: t("viewKnowledgeBase")
				})
			})
		] });
		case "domery-datasource": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: muted,
				children: [
					t("datasourceRepo"),
					" ",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: mono,
						children: meta.repoId
					}),
					" · ",
					t("datasourceCounts", {
						success: meta.successCount,
						fail: meta.failCount
					})
				]
			}),
			meta.successList.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: { fontWeight: 600 },
					children: item.tableId || t("unknownTable")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: muted,
					children: t("itemIntroduced")
				})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						...mono,
						...muted,
						textAlign: "right"
					},
					children: item.itemId || "—"
				})]
			}, `${item.tableId}:${item.itemId}`)),
			meta.failList.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: row,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: { fontWeight: 600 },
					children: item.tableId || t("unknownTable")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: { color: "var(--dsw-alias-state-error-primary)" },
					children: item.errorMsg || t("registerFailed")
				})] })
			}, `${item.tableId}:${item.errorMsg}`)),
			meta.failCount > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					marginTop: 6
				},
				children: t("datasourceFailHint")
			})
		] });
		case "domery-ask": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginBottom: 6 },
				children: meta.question
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: muted,
					children: meta.followup ? t("followup") : t("newConversation")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: mono,
					children: meta.conversationId || t("pendingConversation")
				})]
			}),
			(meta.repoIds.length > 0 || meta.itemIds.length > 0) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: t("askContext", {
					repos: meta.repoIds.length,
					items: meta.itemIds.length
				})
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 8 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlatformLink, {
					url: meta.platformUrl,
					t
				})
			})
		] });
		case "domery-artifact-request": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			style: muted,
			children: t("artifactRequestMessage", { type: artifactTypeLabel(meta.artifactType, t) })
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			style: { marginTop: 8 },
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlatformLink, {
				url: meta.platformUrl,
				t
			})
		})] });
		case "domery-artifact": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					alignItems: "center",
					gap: 6,
					flexWrap: "wrap"
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: badge,
					children: artifactTypeLabel(meta.artifactType, t)
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: { fontWeight: 600 },
					children: meta.fileName || meta.sourcePath
				})]
			}),
			meta.sourcePath && meta.sourcePath !== meta.fileName && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					marginTop: 4
				},
				children: t("artifactSourcePath")
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: mono,
				children: meta.sourcePath
			})] }),
			meta.message && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					marginTop: 4,
					wordBreak: "break-word"
				},
				children: meta.message
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					gap: 8,
					flexWrap: "wrap",
					marginTop: 8
				},
				children: [onPreview && meta.fileName && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: button,
					onClick: () => onPreview({
						conversationId: meta.conversationId,
						artifactType: meta.artifactType,
						fileName: meta.fileName
					}),
					children: t("artifactPreview")
				}), meta.platformUrl && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlatformButton, {
					url: meta.platformUrl,
					label: t("artifactOpenInPlatform")
				})]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					marginTop: 6
				},
				children: t("artifactNoDownloadHint")
			})
		] });
		case "domery-poll": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: row,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: badge,
					children: pollStatusText(meta.status, t)
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					style: muted,
					children: t("pollProgress", {
						attempts: meta.attempts,
						seconds: Math.round(meta.waitedMs / 1e3)
					})
				})]
			}),
			meta.content ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Markdown, { text: meta.content }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: meta.message || t("pollNoResult")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 8 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlatformLink, {
					url: meta.platformUrl,
					t
				})
			})
		] });
		case "domery-error": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: meta.tool
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: meta.message }),
			meta.errorKind === "auth" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { marginTop: 8 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					style: link,
					href: meta.tokenPageUrl,
					target: "_blank",
					rel: "noreferrer",
					children: t("retryToken")
				})
			})
		] });
	}
}
function titleFor(meta, t) {
	switch (meta.kind) {
		case "domery-token": return t("titleToken");
		case "domery-oauth": return oauthTitle(meta.status, t);
		case "domery-repos": return t("titleRepos", { total: meta.total });
		case "domery-ask": return meta.followup ? t("titleAskFollowup") : t("titleAskNew");
		case "domery-artifact-request": return t("titleArtifactRequest", { type: artifactTypeLabel(meta.artifactType, t) });
		case "domery-artifact": return t("titleArtifact", {
			type: artifactTypeLabel(meta.artifactType, t),
			name: meta.fileName || meta.sourcePath
		});
		case "domery-files": return t("titleFiles", { total: meta.total });
		case "domery-upload": return t("titleUpload", { name: meta.name || meta.fileName });
		case "domery-datasource": return t("titleDatasource", {
			success: meta.successCount,
			fail: meta.failCount
		});
		case "domery-poll": return t("titlePoll", { status: pollStatusText(meta.status, t) });
		case "domery-error": return t("titleError");
	}
}
function fallbackText(block) {
	if (!("content" in block)) return "";
	return block.content[0]?.text ?? "";
}
function canOpenList(meta) {
	return meta.kind === "domery-repos";
}
function makeView(titleKey, openList, openPreview) {
	return function DomeryToolView({ block, t }) {
		if (!("kind" in block)) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Shell, {
			title: t(titleKey),
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: t("connecting")
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { style: {
				marginTop: 6,
				height: 4,
				borderRadius: 4,
				background: "linear-gradient(90deg, transparent, var(--dsw-alias-brand-primary), transparent)"
			} })]
		});
		const meta = domeryMetaFrom(block.meta);
		if (!meta) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
			title: t(titleKey),
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: muted,
				children: block.isError ? t("failed") : fallbackText(block) || t("resultReturned")
			})
		});
		return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
			title: titleFor(meta, t),
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MetaBody, {
				meta,
				t,
				onOpen: canOpenList(meta) ? () => openList(meta) : void 0,
				onPreview: openPreview
			})
		});
	};
}
const VIEWS = [
	{
		key: "set_token",
		titleKey: "toolSetToken"
	},
	{
		key: "oauth_login",
		titleKey: "toolOAuthLogin"
	},
	{
		key: "oauth_login_wait",
		titleKey: "toolOAuthWait"
	},
	{
		key: "list_repos",
		titleKey: "toolListRepos"
	},
	{
		key: "ask",
		titleKey: "toolAsk"
	},
	{
		key: "make_ppt",
		titleKey: "toolMakePpt"
	},
	{
		key: "make_html",
		titleKey: "toolMakeHtml"
	},
	{
		key: "make_illustration_report",
		titleKey: "toolMakeIllustrationReport"
	},
	{
		key: "poll",
		titleKey: "toolPoll"
	},
	{
		key: "fetch_artifact",
		titleKey: "toolFetchArtifact"
	},
	{
		key: "workspace_files",
		titleKey: "toolWorkspaceFiles"
	}
];
const LIST_TAB_ID = "ai-html-dashboard/list-preview";
const LIST_TAB_KIND = "domery-list-preview";
const LIST_RESOURCE_PREFIX = "dsh-resource://domery-list/";
const LIST_STORAGE_PREFIX = "ai-html-dashboard.list.v1:";
/** 从本轮 Chat 节点里找到最后一次指定类型的数据平台结果 meta。 */
function latestMeta(snapshot, turnNumber, kind) {
	const keys = snapshot.locations.getTurn(turnNumber);
	for (let index = keys.length - 1; index >= 0; index -= 1) {
		const node = snapshot.nodes.get(keys[index]);
		if (node?.kind !== "tool-call") continue;
		const root = node.data?.root;
		if (!root || root.kind === void 0) continue;
		const raw = root.meta;
		if (raw !== null && typeof raw === "object" && raw.kind === kind) return raw;
	}
}
/** 收集本轮所有指定类型的数据平台结果 meta（按出现顺序，已按文件名去重）。 */
function allMetasOfKind(snapshot, turnNumber, kind) {
	const keys = snapshot.locations.getTurn(turnNumber);
	const found = [];
	for (const key of keys) {
		const node = snapshot.nodes.get(key);
		if (node?.kind !== "tool-call") continue;
		const raw = node.data?.root?.meta;
		if (raw !== null && typeof raw === "object" && raw.kind === kind) found.push(raw);
	}
	return found;
}
/** 回答下方只显示摘要和右侧入口，具体条目放在右侧栏。 */
function ListSummary({ meta, t, onOpen }) {
	if (meta.kind === "domery-repos") return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		style: {
			display: "flex",
			alignItems: "center",
			justifyContent: "space-between",
			gap: 10
		},
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: muted,
			children: [[
				["user", meta.userCount],
				["shared", meta.sharedCount],
				["market", meta.marketCount ?? 0]
			].filter(([, count]) => count > 0).map(([group, count]) => `${groupLabel(group, t)} ${count}`).join(" / ") || t("reposListFallback"), meta.keyword ? t("reposKeyword", { keyword: meta.keyword }) : ""]
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
			type: "button",
			style: button,
			onClick: onOpen,
			children: t("openInSidebar")
		})]
	});
	return null;
}
/** 回答结束后补充知识库 / OAuth 卡片，不受工作步骤折叠影响。 */
function ListTurnTail({ turn, useChat, openList, t }) {
	const reposRaw = useChat((snapshot) => latestMeta(snapshot, turn.turn, "domery-repos"));
	const oauthRaw = useChat((snapshot) => latestMeta(snapshot, turn.turn, "domery-oauth"));
	const repos = domeryMetaFrom(reposRaw);
	const oauth = domeryMetaFrom(oauthRaw);
	if (repos?.kind !== "domery-repos" && oauth?.kind !== "domery-oauth") return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [repos?.kind === "domery-repos" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
		title: titleFor(repos, t),
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ListSummary, {
			meta: repos,
			t,
			onOpen: () => openList(repos)
		})
	}), oauth?.kind === "domery-oauth" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
		title: titleFor(oauth, t),
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MetaBody, {
			meta: oauth,
			t
		})
	})] });
}
function artifactsOfTurn(snapshot, turnNumber) {
	const raws = allMetasOfKind(snapshot, turnNumber, "domery-artifact");
	const seen = /* @__PURE__ */ new Set();
	const items = [];
	for (const raw of raws) {
		const meta = domeryMetaFrom(raw);
		if (meta?.kind !== "domery-artifact") continue;
		const key = `${meta.conversationId}:${meta.fileName}`;
		if (seen.has(key)) continue;
		seen.add(key);
		items.push(meta);
	}
	return items;
}
/** 回答结束后汇总本轮生成的产物：预览 + 去数据平台，不受工作步骤折叠影响。 */
function ArtifactsTurnTail({ turn, useChat, openPreview, t }) {
	const items = useChat((snapshot) => artifactsOfTurn(snapshot, turn.turn));
	if (items.length === 0) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
		title: t("titleArtifacts", { total: items.length }),
		children: items.map((meta) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: row,
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: { minWidth: 0 },
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: {
						display: "flex",
						alignItems: "center",
						gap: 6,
						flexWrap: "wrap"
					},
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: badge,
						children: artifactTypeLabel(meta.artifactType, t)
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: {
							fontWeight: 600,
							wordBreak: "break-all"
						},
						children: meta.fileName || meta.sourcePath
					})]
				}), meta.sourcePath && meta.sourcePath !== meta.fileName && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						...muted,
						wordBreak: "break-all"
					},
					children: meta.sourcePath
				})]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					alignItems: "center",
					gap: 8,
					flexShrink: 0
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: button,
					onClick: () => openPreview({
						conversationId: meta.conversationId,
						artifactType: meta.artifactType,
						fileName: meta.fileName
					}),
					children: t("artifactPreview")
				}), meta.platformUrl && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					style: link,
					href: meta.platformUrl,
					target: "_blank",
					rel: "noreferrer",
					children: t("artifactOpenInPlatform")
				})]
			})]
		}, `${meta.conversationId}:${meta.fileName}`))
	});
}
const ARTIFACT_TAB_ID = "ai-html-dashboard/artifact-preview";
const ARTIFACT_TAB_KIND = "domery-artifact-preview";
const ARTIFACT_RESOURCE_PREFIX = "dsh-resource://domery-artifact/";
function artifactTargetFromTab(info) {
	const params = info.tab.navigation.params;
	if (!params) return void 0;
	const { conversationId, fileName, artifactType } = params;
	if (typeof conversationId !== "string" || !conversationId) return void 0;
	if (typeof fileName !== "string" || !fileName) return void 0;
	if (artifactType !== "ppt" && artifactType !== "html" && artifactType !== "illustration") return void 0;
	return {
		conversationId,
		artifactType,
		fileName
	};
}
function ArtifactTabBody({ useTabInfo, t }) {
	const target = artifactTargetFromTab(useTabInfo());
	const [state, setState] = (0, react.useState)({ status: "loading" });
	(0, react.useEffect)(() => {
		if (!target) return void 0;
		const controller = new AbortController();
		setState({ status: "loading" });
		(async () => {
			try {
				const response = await fetch("/api/ai-html-dashboard/artifact/preview", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(target),
					signal: controller.signal
				});
				const payload = await response.json().catch(() => null);
				if (!response.ok) throw new Error(typeof payload?.message === "string" ? payload.message : `HTTP ${response.status}`);
				if (payload?.mode === "html") {
					setState({ status: "html" });
					return;
				}
				if (payload?.mode === "slides") {
					const slides = Array.isArray(payload.slides) ? payload.slides.filter((slide) => typeof slide === "string") : [];
					setState({
						status: "slides",
						slides,
						pageCount: typeof payload.pageCount === "number" ? payload.pageCount : slides.length
					});
					return;
				}
				setState({ status: "unavailable" });
			} catch (error) {
				if (controller.signal.aborted) return;
				setState({
					status: "error",
					message: error instanceof Error ? error.message : String(error)
				});
			}
		})();
		return () => controller.abort();
	}, [
		target?.conversationId,
		target?.fileName,
		target?.artifactType
	]);
	if (!target) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		style: {
			boxSizing: "border-box",
			height: "100%",
			padding: 16,
			...muted
		},
		children: t("previewReopen")
	});
	const platformUrl = `${PLATFORM_URL_PREFIX}${encodeURIComponent(target.conversationId)}`;
	const htmlSrc = `/api/ai-html-dashboard/artifact/html?conversationId=${encodeURIComponent(target.conversationId)}&fileName=${encodeURIComponent(target.fileName)}`;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		style: {
			boxSizing: "border-box",
			height: "100%",
			display: "flex",
			flexDirection: "column"
		},
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 10,
				padding: "10px 14px",
				borderBottom: "1px solid var(--dsw-alias-border-l1)"
			},
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				style: {
					fontWeight: 600,
					minWidth: 0,
					overflow: "hidden",
					textOverflow: "ellipsis",
					whiteSpace: "nowrap"
				},
				children: target.fileName
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
				style: outlineButton,
				href: platformUrl,
				target: "_blank",
				rel: "noreferrer",
				children: t("artifactOpenInPlatform")
			})]
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				flex: 1,
				minHeight: 0,
				position: "relative"
			},
			children: [
				state.status === "loading" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						padding: 16,
						...muted
					},
					children: t("previewLoading")
				}),
				state.status === "error" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						padding: 16,
						...muted
					},
					children: state.message
				}),
				state.status === "unavailable" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: {
						padding: 16,
						...muted
					},
					children: [t("previewUnavailable"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: { marginTop: 8 },
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
							style: outlineButton,
							href: platformUrl,
							target: "_blank",
							rel: "noreferrer",
							children: t("artifactOpenInPlatform")
						})
					})]
				}),
				state.status === "html" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("iframe", {
					title: target.fileName,
					src: htmlSrc,
					sandbox: "allow-scripts allow-popups allow-forms",
					referrerPolicy: "no-referrer",
					style: {
						width: "100%",
						height: "100%",
						border: 0,
						display: "block",
						background: "#fff"
					}
				}),
				state.status === "slides" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: {
						boxSizing: "border-box",
						height: "100%",
						overflowY: "auto",
						padding: 12
					},
					children: [state.slides.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: muted,
						children: t("previewSlidesFailed")
					}), state.slides.map((slide, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
						src: slide,
						alt: t("previewSlideAlt", { index: index + 1 }),
						style: {
							display: "block",
							width: "100%",
							height: "auto",
							marginBottom: 10,
							borderRadius: 8,
							border: "1px solid var(--dsw-alias-border-l1)"
						}
					}, `${index}:${slide.length}`))]
				})
			]
		})]
	});
}
function ArtifactTabTitle({ useTabInfo, t }) {
	const target = artifactTargetFromTab(useTabInfo());
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
		title: target?.fileName,
		children: target?.fileName || t("artifactPreview")
	});
}
function savedListMeta(address) {
	try {
		if (typeof localStorage === "undefined") return void 0;
		const raw = localStorage.getItem(LIST_STORAGE_PREFIX + address);
		return raw ? domeryMetaFrom(JSON.parse(raw)) : void 0;
	} catch {
		return;
	}
}
function listMetaFromTab(info) {
	const { address, params } = info.tab.navigation;
	return domeryMetaFrom(params) ?? savedListMeta(address);
}
function isRemovedAgentTab(info) {
	const isAgentMeta = (value) => value !== null && typeof value === "object" && value.kind === "domery-agents";
	if (isAgentMeta(info.tab.navigation.params)) return true;
	try {
		if (typeof localStorage === "undefined") return false;
		const raw = localStorage.getItem(LIST_STORAGE_PREFIX + info.tab.navigation.address);
		return raw !== null && isAgentMeta(JSON.parse(raw));
	} catch {
		return false;
	}
}
function ListTabBody({ useTabInfo, t }) {
	const info = useTabInfo();
	const removedAgentTab = isRemovedAgentTab(info);
	(0, react.useEffect)(() => {
		if (!removedAgentTab) return;
		try {
			if (typeof localStorage !== "undefined") localStorage.removeItem(LIST_STORAGE_PREFIX + info.tab.navigation.address);
		} catch {}
		info.tab.actions?.close();
	}, [
		removedAgentTab,
		info.tab.actions,
		info.tab.navigation.address
	]);
	if (removedAgentTab) return null;
	const meta = listMetaFromTab(info);
	if (meta?.kind !== "domery-repos") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		style: {
			boxSizing: "border-box",
			height: "100%",
			padding: 16,
			...muted
		},
		children: t("listStale")
	});
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		style: {
			boxSizing: "border-box",
			height: "100%",
			overflowY: "auto",
			padding: 16
		},
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				display: "flex",
				alignItems: "center",
				justifyContent: "space-between",
				gap: 12,
				marginBottom: 12
			},
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: { fontWeight: 600 },
				children: t("listTitle")
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
				style: outlineButton,
				href: KNOWLEDGE_PAGE_URL,
				target: "_blank",
				rel: "noreferrer",
				children: t("viewKnowledgeBase")
			})]
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
			title: titleFor(meta, t),
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MetaBody, {
				meta,
				t
			})
		})]
	});
}
function ListTabTitle({ useTabInfo, t }) {
	const meta = listMetaFromTab(useTabInfo());
	if (meta?.kind === "domery-repos") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("tabTitleCount", { total: meta.total }) });
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("tabTitle") });
}
var DomeryLoginApiError = class extends Error {
	code;
	constructor(code) {
		super(code);
		this.name = "DomeryLoginApiError";
		this.code = code;
	}
};
async function domeryLoginApi(action, signal, locale) {
	const response = await fetch("/api/ai-html-dashboard/oauth/login", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(locale ? {
			action,
			locale
		} : { action }),
		signal
	});
	const payload = await response.json().catch(() => null);
	if (!response.ok) throw new DomeryLoginApiError(typeof payload?.error === "string" ? payload.error : `http_${response.status}`);
	const status = payload?.status;
	return {
		signedIn: payload?.signedIn === true,
		status: status === "signed_in" || status === "signed_out" || status === "pending" || status === "failed" || status === "expired" ? status : "signed_out",
		authorizeUrl: typeof payload?.authorizeUrl === "string" ? payload.authorizeUrl : void 0,
		detail: typeof payload?.detail === "string" ? payload.detail : void 0
	};
}
function loginApiErrorCodeText(code, t) {
	switch (code) {
		case "invalid_request": return t("loginApiInvalidRequest");
		case "invalid_action": return t("loginApiInvalidAction");
		case "start_failed": return t("loginApiFailed");
		default: return code.startsWith("http_") ? t("loginApiHttpError", { status: code.slice(5) }) : t("loginApiFailed");
	}
}
function loginFailureState(reason, fallbackKey) {
	if (reason instanceof DomeryLoginApiError) return {
		kind: "api",
		code: reason.code
	};
	if (reason instanceof Error && reason.message) return {
		kind: "message",
		message: reason.message
	};
	return {
		kind: "key",
		key: fallbackKey
	};
}
function loginErrorText(error, t) {
	if (!error) return void 0;
	if (error.kind === "api") return loginApiErrorCodeText(error.code, t);
	if (error.kind === "message") return error.message;
	return t(error.key);
}
function loginStatusText(state, t) {
	if (!state) return t("loginCheckingStatus");
	if (state.status === "pending") return state.signedIn ? t("loginReauthorizing") : t("loginWaiting");
	if (state.status === "signed_in" || state.signedIn) return t("loginSignedIn");
	if (state.status === "failed") return t("loginFailed");
	if (state.status === "expired") return t("loginExpired");
	return t("loginSignedOut");
}
function loginStatusColor(state) {
	if (!state) return "var(--dsw-alias-state-idle-primary, #9ca3af)";
	if (state.status === "failed" || state.status === "expired") return "var(--dsw-alias-state-error-primary, #dc2626)";
	if (state.signedIn) return "var(--dsw-alias-state-success-primary, #16a34a)";
	return "var(--dsw-alias-state-idle-primary, #9ca3af)";
}
const DOMERY_ACCOUNT_STYLES = `
.domery-account-primary{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-inline-start:auto;height:28px;padding:0 12px;border:none;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));color:var(--dsw-alias-label-primary-foreground,#fff);font-family:inherit;font-size:12px;line-height:18px;font-weight:500;text-decoration:none;cursor:pointer}
.domery-account-primary:disabled{opacity:.6;cursor:default}
.domery-account-primary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
@media(hover:hover){.domery-account-primary:hover:not(:disabled){opacity:.9}}
`;
/** 插件首页上的数据平台账号状态与登录按钮。 */
function DomeryAccountSettings({ t, getLocaleId, onState }) {
	const [state, setState] = (0, react.useState)();
	const [error, setError] = (0, react.useState)();
	const [starting, setStarting] = (0, react.useState)(false);
	(0, react.useEffect)(() => {
		if (state) onState?.(state);
	}, [state, onState]);
	(0, react.useEffect)(() => {
		const controller = new AbortController();
		domeryLoginApi("check", controller.signal).then((result) => {
			if (controller.signal.aborted) return;
			setState(result);
			setError(void 0);
		}).catch((reason) => {
			if (controller.signal.aborted) return;
			setState({
				signedIn: false,
				status: "signed_out"
			});
			setError(loginFailureState(reason, "loginStatusReadError"));
		});
		return () => controller.abort();
	}, []);
	(0, react.useEffect)(() => {
		if (state?.status !== "pending") return;
		const controller = new AbortController();
		const timer = window.setInterval(() => {
			domeryLoginApi("check", controller.signal).then((result) => {
				if (controller.signal.aborted) return;
				setState(result);
				setError(void 0);
			}).catch((reason) => {
				if (controller.signal.aborted) return;
				setError(loginFailureState(reason, "loginStatusReadError"));
			});
		}, 2e3);
		return () => {
			window.clearInterval(timer);
			controller.abort();
		};
	}, [state?.status]);
	(0, react.useEffect)(() => {
		const controller = new AbortController();
		const recheck = () => {
			if (controller.signal.aborted) return;
			domeryLoginApi("check", controller.signal).then((result) => {
				if (controller.signal.aborted) return;
				setState(result);
				setError(void 0);
			}).catch((reason) => {
				if (controller.signal.aborted) return;
				setError(loginFailureState(reason, "loginStatusReadError"));
			});
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") recheck();
		};
		window.addEventListener("focus", recheck);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			controller.abort();
			window.removeEventListener("focus", recheck);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, []);
	async function startLogin() {
		const desktop = "dshDesktop" in window;
		const tab = desktop ? null : window.open("about:blank", "_blank");
		if (tab) tab.opener = null;
		setStarting(true);
		setError(void 0);
		try {
			const result = await domeryLoginApi("start", void 0, getLocaleId());
			setState(result);
			if (!result.authorizeUrl) {
				tab?.close();
				setError({
					kind: "key",
					key: "loginNoAuthorizeUrl"
				});
				return;
			}
			if (desktop) window.open(result.authorizeUrl, "_blank", "noopener,noreferrer");
			else if (tab && !tab.closed) tab.location.replace(result.authorizeUrl);
			else window.open(result.authorizeUrl, "_blank", "noopener,noreferrer");
		} catch (reason) {
			tab?.close();
			setError(loginFailureState(reason, "loginStartError"));
		} finally {
			setStarting(false);
		}
	}
	const statusText = loginStatusText(state, t);
	const statusColor = loginStatusColor(state);
	const pendingWithUrl = state?.status === "pending" && !!state.authorizeUrl;
	const statusErrorKey = state?.status === "failed" ? "loginFailedHint" : state?.status === "expired" ? "loginExpiredHint" : void 0;
	const errorText = loginErrorText(error, t) ?? (statusErrorKey ? t(statusErrorKey) : void 0);
	const detailText = state && (state.status === "failed" || state.status === "expired") ? state.detail : void 0;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("style", { children: DOMERY_ACCOUNT_STYLES }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		"aria-label": t("accountLabel"),
		style: {
			display: "grid",
			gap: 12,
			minWidth: 0
		},
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					alignItems: "center",
					gap: 8,
					minHeight: 28,
					flexWrap: "wrap"
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					role: "status",
					"aria-live": "polite",
					style: {
						display: "flex",
						alignItems: "center",
						gap: 8,
						flex: "1 1 auto",
						minWidth: 0,
						fontSize: 13,
						lineHeight: "20px",
						color: "var(--dsw-alias-label-primary, inherit)"
					},
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: {
						width: 8,
						height: 8,
						borderRadius: "50%",
						flex: "none",
						background: statusColor
					} }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: statusText })]
				}), pendingWithUrl ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					className: "domery-account-primary",
					href: state?.authorizeUrl,
					target: "_blank",
					rel: "noopener noreferrer",
					children: t("loginOpenAuthorize")
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "domery-account-primary",
					disabled: starting || !state,
					onClick: () => void startLogin(),
					children: !state ? t("loginChecking") : starting ? t("loginStarting") : state.signedIn ? t("loginReauthorize") : t("loginSignIn")
				})]
			}),
			errorText && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				role: "alert",
				style: {
					fontSize: 13,
					lineHeight: "20px",
					color: "var(--dsw-alias-state-error-primary, #dc2626)",
					whiteSpace: "pre-wrap",
					wordBreak: "break-word"
				},
				children: errorText
			}),
			detailText && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				style: {
					...muted,
					whiteSpace: "pre-wrap",
					wordBreak: "break-word"
				},
				children: detailText
			})
		]
	})] });
}
/**
* 启用插件后的登录引导：复用账号面板的状态与登录按钮，
* 已登录时自动收起，未登录时把“登录”摆在用户面前。
*/
function DomeryLoginPrompt({ t, getLocaleId, onDismiss, packageName }) {
	const [state, setState] = (0, react.useState)();
	(0, react.useEffect)(() => {
		const controller = new AbortController();
		domeryLoginApi("check", controller.signal).then((result) => {
			if (!controller.signal.aborted) setState(result);
		}).catch(() => {
			if (!controller.signal.aborted) setState({
				signedIn: false,
				status: "signed_out"
			});
		});
		return () => controller.abort();
	}, []);
	(0, react.useEffect)(() => {
		if (!state?.signedIn) return;
		const timer = window.setTimeout(onDismiss, 1e3);
		return () => window.clearTimeout(timer);
	}, [state?.signedIn, onDismiss]);
	if (!state || state.signedIn) return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
		"aria-label": t("loginPromptTitle"),
		style: {
			display: "grid",
			gap: 10,
			minWidth: 0,
			padding: "12px 14px",
			border: "1px solid var(--dsw-alias-border-l2)",
			borderRadius: "var(--dsw-radius-md, 10px)",
			background: "var(--dsw-alias-bg-layer-1)",
			color: "var(--dsw-alias-label-primary, inherit)"
		},
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					alignItems: "center",
					gap: 8,
					minWidth: 0
				},
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", {
						style: {
							fontSize: 13,
							lineHeight: "20px"
						},
						children: t("loginPromptTitle")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: {
							...muted,
							overflow: "hidden",
							textOverflow: "ellipsis",
							whiteSpace: "nowrap"
						},
						children: packageName
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: onDismiss,
						style: {
							...outlineButton,
							marginInlineStart: "auto"
						},
						children: t("loginLater")
					})
				]
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				style: {
					margin: 0,
					fontSize: 12,
					lineHeight: "18px",
					color: "var(--dsw-alias-label-secondary, inherit)"
				},
				children: t("loginPromptBody")
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)(DomeryAccountSettings, {
				t,
				getLocaleId,
				onState: setState
			})
		]
	});
}
function apply(ctx) {
	const sidebarRight = ctx.sidebarRight;
	const sidebarRightTabs = ctx.sidebarRightTabs;
	const locale = ctx.locale;
	ctx.effect(() => locale.register(LOCALE_NAMESPACE, {
		zh: ZH_MESSAGES,
		en: EN_MESSAGES
	}), "ai-html-dashboard.locale");
	const boundT = locale.bind(LOCALE_NAMESPACE);
	const reportLocale = () => {
		try {
			const active = (locale.getSnapshot?.() ?? locale.getLocale())?.active;
			if (!active) return;
			fetch("/api/ai-html-dashboard/locale", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ locale: active })
			}).catch(() => void 0);
		} catch {}
	};
	ctx.effect(() => {
		const unsubscribe = locale.subscribe?.(reportLocale);
		reportLocale();
		return () => {
			unsubscribe?.();
		};
	}, "ai-html-dashboard.locale-report");
	const openList = (meta) => {
		if (meta.kind !== "domery-repos") return;
		const sessionId = sidebarRight.mounted?.getSnapshot?.();
		if (!sessionId) return;
		const address = `${LIST_RESOURCE_PREFIX}repos/${encodeURIComponent(sessionId)}`;
		try {
			if (typeof localStorage !== "undefined") localStorage.setItem(LIST_STORAGE_PREFIX + address, JSON.stringify(meta));
		} catch {}
		sidebarRight.openResource(address, {
			kind: LIST_TAB_KIND,
			params: meta
		});
	};
	const openPreview = (target) => {
		if (!target.conversationId || !target.fileName) return;
		const address = `${ARTIFACT_RESOURCE_PREFIX}${encodeURIComponent(target.conversationId)}/${encodeURIComponent(target.fileName)}`;
		sidebarRight.openResource(address, {
			kind: ARTIFACT_TAB_KIND,
			params: target
		});
	};
	const toolViewSlots = ctx.slots;
	toolViewSlots.inject("tool.call.toolview", function* () {
		for (const view of VIEWS) yield toolViewSlots.register({
			name: "tool.call.toolview",
			key: view.key,
			locale: LOCALE_NAMESPACE
		}, makeView(view.titleKey, openList, openPreview));
	});
	const slots = ctx.slots;
	slots.inject("conversation.chat.turnTail", () => slots.register({
		name: "conversation.chat.turnTail",
		id: "ai-html-dashboard/lists",
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ListTurnTail, {
		...props,
		openList
	})));
	slots.inject("conversation.chat.turnTail", () => slots.register({
		name: "conversation.chat.turnTail",
		id: "ai-html-dashboard/artifacts",
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ArtifactsTurnTail, {
		...props,
		openPreview
	})));
	ctx.effect(() => sidebarRightTabs.register({
		id: LIST_TAB_ID,
		kind: LIST_TAB_KIND,
		patterns: [`${LIST_RESOURCE_PREFIX}**`],
		title: () => boundT("tabTitle")
	}), "ai-html-dashboard.sidebar-tabs");
	ctx.effect(() => sidebarRightTabs.register({
		id: ARTIFACT_TAB_ID,
		kind: ARTIFACT_TAB_KIND,
		patterns: [`${ARTIFACT_RESOURCE_PREFIX}**`],
		keepMounted: true,
		title: () => boundT("artifactPreview")
	}), "ai-html-dashboard.artifact-tab");
	const sidebarSlots = ctx.slots;
	sidebarSlots.inject("sidebar.right.pane.tab", () => sidebarSlots.register({
		name: "sidebar.right.pane.tab",
		key: LIST_TAB_ID,
		locale: LOCALE_NAMESPACE
	}, ListTabBody));
	sidebarSlots.inject("sidebar.right.pane.tab.title", () => sidebarSlots.register({
		name: "sidebar.right.pane.tab.title",
		key: LIST_TAB_ID,
		locale: LOCALE_NAMESPACE
	}, ListTabTitle));
	sidebarSlots.inject("sidebar.right.pane.tab", () => sidebarSlots.register({
		name: "sidebar.right.pane.tab",
		key: ARTIFACT_TAB_ID,
		locale: LOCALE_NAMESPACE
	}, ArtifactTabBody));
	sidebarSlots.inject("sidebar.right.pane.tab.title", () => sidebarSlots.register({
		name: "sidebar.right.pane.tab.title",
		key: ARTIFACT_TAB_ID,
		locale: LOCALE_NAMESPACE
	}, ArtifactTabTitle));
	const pluginConfigSlots = ctx.slots;
	pluginConfigSlots.inject("plugins.bundle.config", () => pluginConfigSlots.register({
		name: "plugins.bundle.config",
		key: "dsh-ai-html-dashboard",
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(DomeryAccountSettings, {
		t: props.t,
		getLocaleId: () => {
			try {
				return locale.getLocale().active;
			} catch {
				return;
			}
		}
	})));
	const activationSlots = ctx.slots;
	activationSlots.inject("plugins.bundle.activation", () => activationSlots.register({
		name: "plugins.bundle.activation",
		key: "dsh-ai-html-dashboard",
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(DomeryLoginPrompt, {
		t: props.t,
		onDismiss: props.onDismiss,
		packageName: props.packageName,
		getLocaleId: () => {
			try {
				return locale.getLocale().active;
			} catch {
				return;
			}
		}
	})));
}

//#endregion
exports.apply = apply;
exports.inject = inject;
exports.name = name;
return module.exports; } });