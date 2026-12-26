window.__ModuleLoader__.load({ id: "dsh-ai-html-report", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
let react = require("react");
let react_jsx_runtime = require("react/jsx-runtime");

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
function asRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function asString(value) {
	if (typeof value === "string") return value.trim();
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return "";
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

//#endregion
//#region locale/zh.json
var messages$1 = {
	"titleToken": "Token",
	"titleOAuth": "授权登录",
	"titleOAuthPending": "授权登录 · 待授权",
	"titleOAuthAuthorized": "授权登录 · 已授权",
	"titleOAuthFailed": "授权登录 · 失败",
	"titleOAuthExpired": "授权登录 · 已过期",
	"titleArtifactRequest": "HTML · 已发起",
	"titleArtifact": "HTML · {name}",
	"titleArtifacts": "HTML 产物 · {total} 个",
	"titlePoll": "HTML 生成结果 · {status}",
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
	"viewOnPlatform": "查看 →",
	"artifactTypeHtml": "HTML",
	"artifactRequestMessage": "已发起 HTML 生成请求，结果会在完成后的产物卡片中展示。",
	"artifactSourcePath": "产物路径",
	"artifactNoDownloadHint": "请在数据平台查看/编辑该产物；插件不提供下载。",
	"artifactPreview": "预览",
	"previewReopen": "预览已失效，请从产物卡片重新打开。",
	"previewLoading": "正在加载预览…",
	"previewAuthTitle": "需要重新登录数据平台",
	"previewAuthMessage": "保存的数据平台登录已失效，预览无法读取这个 HTML 产物；HTML 文件本身没有问题。重新登录后会自动加载。",
	"previewAuthWaiting": "正在等待授权完成…",
	"previewLoadError": "预览加载失败",
	"previewRetry": "重试",
	"pollComplete": "生成完成",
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
	"toolMakeHtml": "发起 HTML 生成",
	"toolPoll": "等待 HTML 生成结果",
	"toolFetchArtifact": "获取 HTML 产物",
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
	"loginNoAuthorizeUrl": "没有生成授权链接，请稍后重试。",
	"loginStartError": "无法发起登录。",
	"loginApiHttpError": "登录接口返回 HTTP {status}",
	"loginApiInvalidRequest": "请从 DSH 插件页发起登录。",
	"loginApiInvalidAction": "无效的登录操作。",
	"loginApiFailed": "无法发起登录，请稍后重试。",
	"loginPromptTitle": "登录账号",
	"loginPromptBody": "这个插件需要登录数据平台账号才能把结论生成数据看板。点下面的「登录」完成授权，token 会自动保存。",
	"loginLater": "稍后",
	"artifactOpenInPlatform": "查看/编辑",
	"panelLabel": "数据看板",
	"artifactsPageTitle": "数据看板产物",
	"artifactsPageHint": "这里列出本插件生成并定位过的 HTML 页面；点击「预览」可在右侧栏打开。",
	"artifactsRefresh": "刷新",
	"artifactsLoading": "正在加载…",
	"artifactsEmpty": "还没有生成过数据看板。在对话里把分析结论生成 HTML 后，产物会出现在这里。",
	"artifactsLoadError": "加载产物列表失败",
	"artifactsRemove": "从列表移除",
	"artifactsCount": "{total} 个",
	"artifactsTabOverview": "总览",
	"styleLabel": "报告样式",
	"styleDefault": "默认",
	"styleSelectHint": "选择数据看板的报告样式",
	"styleTechBlue": "科技蓝风",
	"styleAcademicReport": "学术报告风",
	"styleBlackGoldBusiness": "黑金商务风",
	"styleDataDashboard": "数据看板风",
	"styleComic": "漫画风",
	"styleIvoryBusiness": "象牙白商务风",
	"styleCyberpunk": "赛博朋克风"
};

//#endregion
//#region locale/en.json
var messages = {
	"titleToken": "Token",
	"titleOAuth": "Sign-in",
	"titleOAuthPending": "Sign-in · Awaiting authorization",
	"titleOAuthAuthorized": "Sign-in · Authorized",
	"titleOAuthFailed": "Sign-in · Failed",
	"titleOAuthExpired": "Sign-in · Expired",
	"titleArtifactRequest": "HTML · Requested",
	"titleArtifact": "HTML · {name}",
	"titleArtifacts": "HTML artifacts · {total}",
	"titlePoll": "HTML generation · {status}",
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
	"viewOnPlatform": "View →",
	"artifactTypeHtml": "HTML",
	"artifactRequestMessage": "HTML generation requested. The result will appear in an artifact card when ready.",
	"artifactSourcePath": "Artifact path",
	"artifactNoDownloadHint": "View or edit this HTML artifact in Data platform; download is not available here.",
	"artifactPreview": "Preview",
	"previewReopen": "This preview expired. Reopen it from the artifact card.",
	"previewLoading": "Loading preview…",
	"previewAuthTitle": "Sign in to the data platform again",
	"previewAuthMessage": "The saved data platform login has expired, so the preview cannot read this HTML artifact. The HTML file itself is fine. It will load automatically after you sign in again.",
	"previewAuthWaiting": "Waiting for authorization to finish…",
	"previewLoadError": "Could not load the preview",
	"previewRetry": "Retry",
	"pollComplete": "HTML ready",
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
	"toolMakeHtml": "Start HTML generation",
	"toolPoll": "Wait for HTML generation",
	"toolFetchArtifact": "Get HTML artifact",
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
	"loginNoAuthorizeUrl": "No authorization link was created; try again.",
	"loginStartError": "Could not start signing in.",
	"loginApiHttpError": "The sign-in endpoint returned HTTP {status}",
	"loginApiInvalidRequest": "Start signing in from the DSH plugin page.",
	"loginApiInvalidAction": "Invalid sign-in operation.",
	"loginApiFailed": "Could not start signing in; try again.",
	"loginPromptTitle": "Sign in to your account",
	"loginPromptBody": "This plugin needs your data platform account to turn conclusions into HTML dashboards. Use “Sign in” below; the token is saved automatically.",
	"loginLater": "Later",
	"artifactOpenInPlatform": "View / edit",
	"panelLabel": "HTML Dashboards",
	"artifactsPageTitle": "HTML dashboard artifacts",
	"artifactsPageHint": "HTML pages generated and located by this plugin. Click Preview to open one in the right sidebar.",
	"artifactsRefresh": "Refresh",
	"artifactsLoading": "Loading…",
	"artifactsEmpty": "No HTML dashboards yet. Generate one from a conclusion in a chat and it will appear here.",
	"artifactsLoadError": "Could not load artifacts",
	"artifactsRemove": "Remove from list",
	"artifactsCount": "{total} total",
	"artifactsTabOverview": "Overview",
	"styleLabel": "Report style",
	"styleDefault": "Default",
	"styleSelectHint": "Choose the report style for HTML dashboards",
	"styleTechBlue": "Tech Blue",
	"styleAcademicReport": "Academic Report",
	"styleBlackGoldBusiness": "Black Gold Business",
	"styleDataDashboard": "Data Dashboard",
	"styleComic": "Comic",
	"styleIvoryBusiness": "Ivory Business",
	"styleCyberpunk": "Cyberpunk"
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
const primaryButton = {
	display: "inline-flex",
	alignItems: "center",
	justifyContent: "center",
	height: 28,
	padding: "0 12px",
	border: "none",
	borderRadius: "var(--dsw-radius-sm, 8px)",
	background: "var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary))",
	color: "var(--dsw-alias-label-primary-foreground, #fff)",
	fontFamily: "inherit",
	fontSize: 12,
	lineHeight: "18px",
	fontWeight: 500,
	textDecoration: "none",
	cursor: "pointer"
};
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
function MetaBody({ meta, t, onPreview }) {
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
		case "domery-artifact-request": return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			style: muted,
			children: t("artifactRequestMessage")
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
					children: t("artifactTypeHtml")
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
						artifactType: "html",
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
		case "domery-artifact-request": return t("titleArtifactRequest");
		case "domery-artifact": return t("titleArtifact", {
			type: t("artifactTypeHtml"),
			name: meta.fileName || meta.sourcePath
		});
		case "domery-poll": return t("titlePoll", { status: pollStatusText(meta.status, t) });
		case "domery-error": return t("titleError");
	}
}
function fallbackText(block) {
	if (!("content" in block)) return "";
	return block.content[0]?.text ?? "";
}
function makeView(titleKey, openPreview) {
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
				onPreview: openPreview
			})
		});
	};
}
const VIEWS = [
	{
		key: "html_report_set_token",
		titleKey: "toolSetToken"
	},
	{
		key: "html_report_oauth_login",
		titleKey: "toolOAuthLogin"
	},
	{
		key: "html_report_oauth_login_wait",
		titleKey: "toolOAuthWait"
	},
	{
		key: "html_report_generate",
		titleKey: "toolMakeHtml"
	},
	{
		key: "html_report_poll",
		titleKey: "toolPoll"
	},
	{
		key: "html_report_fetch_artifact",
		titleKey: "toolFetchArtifact"
	}
];
/** 从本轮 Chat 节点里找到最后一次 OAuth 结果 meta。 */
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
function allMetasOfKind(snapshot, turnNumber, kind, toolNames) {
	const keys = snapshot.locations.getTurn(turnNumber);
	const found = [];
	for (const key of keys) {
		const node = snapshot.nodes.get(key);
		if (node?.kind !== "tool-call") continue;
		const root = node.data?.root;
		const raw = root?.meta;
		if (toolNames && !(root?.name && toolNames.includes(root.name))) continue;
		if (raw !== null && typeof raw === "object" && raw.kind === kind) found.push(raw);
	}
	return found;
}
/** 回答结束后补充 OAuth 卡片，不受工作步骤折叠影响。 */
function AuthTurnTail({ turn, useChat, t }) {
	const oauth = domeryMetaFrom(useChat((snapshot) => latestMeta(snapshot, turn.turn, "domery-oauth")));
	if (oauth?.kind !== "domery-oauth" || oauth.source !== "ai-html-dashboard") return null;
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shell, {
		title: titleFor(oauth, t),
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MetaBody, {
			meta: oauth,
			t
		})
	});
}
function artifactsOfTurn(snapshot, turnNumber) {
	const raws = allMetasOfKind(snapshot, turnNumber, "domery-artifact", ["html_report_fetch_artifact"]);
	const seen = /* @__PURE__ */ new Set();
	const items = [];
	for (const raw of raws) {
		const meta = domeryMetaFrom(raw);
		if (meta?.kind !== "domery-artifact") continue;
		if (meta.source && meta.source !== "ai-html-dashboard") continue;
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
						children: t("artifactTypeHtml")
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
						artifactType: "html",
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
const ARTIFACT_TAB_KIND = "ai-html-dashboard-artifact-preview";
const ARTIFACT_RESOURCE_PREFIX = "dsh-resource://ai-html-dashboard-artifact/";
function artifactTargetFromTab(info) {
	const params = info.tab.navigation.params;
	if (!params) return void 0;
	const { conversationId, fileName, artifactType } = params;
	if (typeof conversationId !== "string" || !conversationId) return void 0;
	if (typeof fileName !== "string" || !fileName) return void 0;
	if (artifactType !== "html") return void 0;
	return {
		conversationId,
		artifactType: "html",
		fileName
	};
}
/**
* 先探测预览接口，再由同源 iframe 加载 HTML（保留服务端为产物设置的 CSP）：
* - 数据平台登录失效（401）时展示可重新登录的面板，而不是把“code=131202…”直接渲染成页面；
* - 重新登录成功后自动重试并加载原 HTML。
*/
function ArtifactPreviewFrame({ src, title, t }) {
	const [state, setState] = (0, react.useState)({ kind: "loading" });
	const [reload, setReload] = (0, react.useState)(0);
	const [login, setLogin] = (0, react.useState)();
	const [loginError, setLoginError] = (0, react.useState)();
	(0, react.useEffect)(() => {
		const controller = new AbortController();
		setState({ kind: "loading" });
		const probeSrc = `${src}${src.includes("?") ? "&" : "?"}probe=1`;
		fetch(probeSrc, {
			signal: controller.signal,
			cache: "no-store"
		}).then(async (response) => {
			if (response.status === 401) {
				if (!controller.signal.aborted) setState({ kind: "auth" });
				return;
			}
			if (!response.ok) {
				const detail = (await response.text().catch(() => "")).trim();
				throw new Error(detail || `HTTP ${response.status}`);
			}
			if (controller.signal.aborted) return;
			setState({ kind: "ready" });
		}).catch((reason) => {
			if (controller.signal.aborted) return;
			setState({
				kind: "error",
				message: reason instanceof Error ? reason.message : String(reason)
			});
		});
		return () => controller.abort();
	}, [src, reload]);
	(0, react.useEffect)(() => {
		if (state.kind !== "auth") return void 0;
		const controller = new AbortController();
		setLoginError(void 0);
		domeryLoginApi("start", controller.signal).then((result) => {
			if (controller.signal.aborted) return;
			setLogin(result);
		}).catch((reason) => {
			if (controller.signal.aborted) return;
			setLoginError(loginFailureState(reason, "loginStartError"));
		});
		return () => controller.abort();
	}, [state.kind]);
	(0, react.useEffect)(() => {
		if (state.kind !== "auth") return void 0;
		const controller = new AbortController();
		const timer = window.setInterval(() => {
			domeryLoginApi("check", controller.signal).then((result) => {
				if (controller.signal.aborted) return;
				setLogin(result);
				if (result.signedIn || result.status === "signed_in") {
					setLoginError(void 0);
					setReload((value) => value + 1);
				}
			}).catch(() => void 0);
		}, 2e3);
		return () => {
			window.clearInterval(timer);
			controller.abort();
		};
	}, [state.kind]);
	if (state.kind === "ready") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("iframe", {
		title,
		src,
		sandbox: "allow-scripts allow-popups allow-forms",
		referrerPolicy: "no-referrer",
		style: {
			flex: 1,
			width: "100%",
			height: "100%",
			minHeight: 0,
			border: 0,
			display: "block",
			background: "#fff"
		}
	});
	if (state.kind === "loading") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		style: {
			flex: 1,
			width: "100%",
			height: "100%",
			minHeight: 0,
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			...muted
		},
		children: t("previewLoading")
	});
	if (state.kind === "error") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		style: {
			flex: 1,
			width: "100%",
			height: "100%",
			minHeight: 0,
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			padding: 24
		},
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				...card,
				maxWidth: 460,
				textAlign: "center"
			},
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						fontWeight: 600,
						marginBottom: 6
					},
					children: t("previewLoadError")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						...muted,
						whiteSpace: "pre-wrap",
						wordBreak: "break-word"
					},
					children: state.message
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: {
						...outlineButton,
						marginTop: 12
					},
					onClick: () => setReload((value) => value + 1),
					children: t("previewRetry")
				})
			]
		})
	});
	const authorizeUrl = login?.authorizeUrl;
	const errorText = loginErrorText(loginError, t);
	const waiting = login?.status === "pending";
	return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
		style: {
			flex: 1,
			width: "100%",
			height: "100%",
			minHeight: 0,
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			padding: 24
		},
		children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				...card,
				maxWidth: 460,
				textAlign: "center"
			},
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						fontWeight: 600,
						marginBottom: 6
					},
					children: t("previewAuthTitle")
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						...muted,
						lineHeight: 1.7
					},
					children: t("previewAuthMessage")
				}),
				authorizeUrl && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: { marginTop: 14 },
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
						style: primaryButton,
						href: authorizeUrl,
						target: "_blank",
						rel: "noopener noreferrer",
						children: t("loginOpenAuthorize")
					})
				}),
				!authorizeUrl && !errorText && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						...muted,
						marginTop: 12
					},
					children: t("loginStarting")
				}),
				waiting && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						...muted,
						marginTop: 8
					},
					children: t("previewAuthWaiting")
				}),
				errorText && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						marginTop: 8,
						color: "var(--dsw-alias-state-error-primary, #dc2626)"
					},
					children: errorText
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: { marginTop: 12 },
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						style: outlineButton,
						onClick: () => setReload((value) => value + 1),
						children: t("previewRetry")
					})
				})
			]
		})
	});
}
function ArtifactTabBody({ useTabInfo, t }) {
	const target = artifactTargetFromTab(useTabInfo());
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
		}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			style: {
				flex: 1,
				minHeight: 0,
				position: "relative"
			},
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ArtifactPreviewFrame, {
				src: htmlSrc,
				title: target.fileName,
				t
			})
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
const PANEL_ID = "ai-html-dashboard";
function isStoredArtifact(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
	const item = value;
	return typeof item.conversationId === "string" && item.conversationId !== "" && typeof item.fileName === "string" && item.fileName !== "";
}
async function fetchStoredArtifacts(signal) {
	const response = await fetch("/api/ai-html-dashboard/artifacts", { signal });
	const payload = await response.json().catch(() => null);
	if (!response.ok) throw new Error(typeof payload?.message === "string" ? payload.message : `HTTP ${response.status}`);
	if (!Array.isArray(payload?.artifacts)) return [];
	return payload.artifacts.filter(isStoredArtifact).map((item) => ({
		conversationId: item.conversationId,
		fileName: item.fileName,
		sourcePath: typeof item.sourcePath === "string" ? item.sourcePath : "",
		platformUrl: typeof item.platformUrl === "string" ? item.platformUrl : "",
		title: typeof item.title === "string" ? item.title : "",
		createdAt: typeof item.createdAt === "string" ? item.createdAt : ""
	}));
}
async function removeStoredArtifact(item) {
	const query = `conversationId=${encodeURIComponent(item.conversationId)}&fileName=${encodeURIComponent(item.fileName)}`;
	const response = await fetch(`/api/ai-html-dashboard/artifacts?${query}`, { method: "DELETE" });
	if (!response.ok) {
		const payload = await response.json().catch(() => null);
		throw new Error(typeof payload?.message === "string" ? payload.message : `HTTP ${response.status}`);
	}
}
function formatArtifactTime(value) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	try {
		return date.toLocaleString();
	} catch {
		return value;
	}
}
const OVERVIEW_TAB = "__overview__";
function artifactTabKey(item) {
	return `${item.conversationId}:${item.fileName}`;
}
function artifactTitle(item) {
	return item.title.trim() || item.fileName;
}
function artifactsTabStyle(isActive) {
	return {
		border: "none",
		borderBottom: isActive ? "2px solid var(--dsw-alias-brand-primary)" : "2px solid transparent",
		borderRadius: 0,
		background: "transparent",
		color: isActive ? "var(--dsw-alias-label-primary, #1f2329)" : "var(--dsw-alias-label-secondary, #6b7280)",
		cursor: "pointer",
		fontFamily: "inherit",
		fontSize: 13,
		fontWeight: isActive ? 600 : 400,
		lineHeight: "20px",
		padding: "8px 12px",
		whiteSpace: "nowrap",
		maxWidth: 260,
		overflow: "hidden",
		textOverflow: "ellipsis",
		flex: "none"
	};
}
/** 左侧「数据看板」面板：顶部为「总览 + 每个产物一个 tab」，点开 tab 直接内嵌预览。 */
function ArtifactsPage({ t, usePanelInfo }) {
	const active = usePanelInfo ? usePanelInfo((info) => info.activePanelId === PANEL_ID) : true;
	const [artifacts, setArtifacts] = (0, react.useState)([]);
	const [loading, setLoading] = (0, react.useState)(true);
	const [error, setError] = (0, react.useState)("");
	const [reload, setReload] = (0, react.useState)(0);
	const [activeTab, setActiveTab] = (0, react.useState)(OVERVIEW_TAB);
	(0, react.useEffect)(() => {
		if (!active) return void 0;
		const controller = new AbortController();
		setLoading(true);
		setError("");
		fetchStoredArtifacts(controller.signal).then((list) => {
			if (controller.signal.aborted) return;
			setArtifacts(list);
			setLoading(false);
		}).catch((reason) => {
			if (controller.signal.aborted) return;
			setError(reason instanceof Error ? reason.message : String(reason));
			setLoading(false);
		});
		return () => controller.abort();
	}, [active, reload]);
	(0, react.useEffect)(() => {
		if (activeTab !== OVERVIEW_TAB && !artifacts.some((item) => artifactTabKey(item) === activeTab)) setActiveTab(OVERVIEW_TAB);
	}, [artifacts, activeTab]);
	async function remove(item) {
		setError("");
		try {
			await removeStoredArtifact(item);
			setArtifacts((current$1) => current$1.filter((entry) => !(entry.conversationId === item.conversationId && entry.fileName === item.fileName)));
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : String(reason));
		}
	}
	const current = activeTab === OVERVIEW_TAB ? void 0 : artifacts.find((item) => artifactTabKey(item) === activeTab);
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
		style: {
			boxSizing: "border-box",
			height: "100%",
			display: "flex",
			flexDirection: "column",
			color: "var(--dsw-alias-label-primary, #1f2329)"
		},
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				display: "flex",
				alignItems: "center",
				gap: 2,
				padding: "8px 14px 0",
				borderBottom: "1px solid var(--dsw-alias-border-l1)",
				overflowX: "auto",
				flex: "none"
			},
			children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: artifactsTabStyle(activeTab === OVERVIEW_TAB),
					onClick: () => setActiveTab(OVERVIEW_TAB),
					children: t("artifactsTabOverview")
				}),
				artifacts.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					title: artifactTitle(item),
					style: artifactsTabStyle(activeTab === artifactTabKey(item)),
					onClick: () => setActiveTab(artifactTabKey(item)),
					children: artifactTitle(item)
				}, artifactTabKey(item))),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: {
						...button,
						marginInlineStart: "auto",
						flex: "none"
					},
					disabled: loading,
					onClick: () => setReload((value) => value + 1),
					children: loading ? t("artifactsLoading") : t("artifactsRefresh")
				})
			]
		}), current ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
			style: {
				flex: 1,
				minHeight: 0,
				display: "flex",
				flexDirection: "column"
			},
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					display: "flex",
					alignItems: "center",
					gap: 10,
					padding: "8px 14px",
					borderBottom: "1px solid var(--dsw-alias-border-l1)",
					flex: "none"
				},
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: {
							fontWeight: 600,
							minWidth: 0,
							overflow: "hidden",
							textOverflow: "ellipsis",
							whiteSpace: "nowrap"
						},
						children: artifactTitle(current)
					}),
					current.sourcePath && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						style: {
							...mono,
							...muted,
							minWidth: 0,
							overflow: "hidden",
							textOverflow: "ellipsis",
							whiteSpace: "nowrap"
						},
						children: current.sourcePath
					}),
					current.platformUrl && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
						style: {
							...outlineButton,
							marginInlineStart: "auto"
						},
						href: current.platformUrl,
						target: "_blank",
						rel: "noreferrer",
						children: t("artifactOpenInPlatform")
					})
				]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ArtifactPreviewFrame, {
				src: `/api/ai-html-dashboard/artifact/html?conversationId=${encodeURIComponent(current.conversationId)}&fileName=${encodeURIComponent(current.fileName)}`,
				title: artifactTitle(current),
				t
			}, artifactTabKey(current))]
		}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
			style: {
				flex: 1,
				minHeight: 0,
				overflowY: "auto",
				padding: "24px 32px"
			},
			children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					maxWidth: 880,
					margin: "0 auto"
				},
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h1", {
						style: {
							margin: "0 0 6px",
							fontSize: 20,
							fontWeight: 600
						},
						children: t("artifactsPageTitle")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: {
							...muted,
							marginBottom: 14
						},
						children: [t("artifactsPageHint"), artifacts.length > 0 ? ` · ${t("artifactsCount", { total: artifacts.length })}` : ""]
					}),
					error && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: {
							...card,
							marginBottom: 10,
							color: "var(--dsw-alias-state-error-primary, #dc2626)"
						},
						children: [
							t("artifactsLoadError"),
							": ",
							error
						]
					}),
					!loading && !error && artifacts.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						style: card,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							style: muted,
							children: t("artifactsEmpty")
						})
					}),
					artifacts.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						style: {
							...card,
							marginBottom: 10
						},
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								style: {
									display: "flex",
									alignItems: "center",
									gap: 8,
									flexWrap: "wrap"
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: badge,
									children: t("artifactTypeHtml")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									style: {
										fontWeight: 600,
										wordBreak: "break-all"
									},
									children: artifactTitle(item)
								})]
							}),
							item.fileName && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								style: {
									...muted,
									marginTop: 4
								},
								children: item.fileName
							}),
							item.sourcePath && item.sourcePath !== item.fileName && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								style: {
									...mono,
									...muted,
									marginTop: 4
								},
								children: item.sourcePath
							}),
							item.createdAt && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								style: {
									...muted,
									marginTop: 4
								},
								children: formatArtifactTime(item.createdAt)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								style: {
									display: "flex",
									gap: 8,
									flexWrap: "wrap",
									marginTop: 10
								},
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										style: button,
										onClick: () => setActiveTab(artifactTabKey(item)),
										children: t("artifactPreview")
									}),
									item.platformUrl && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
										style: outlineButton,
										href: item.platformUrl,
										target: "_blank",
										rel: "noreferrer",
										children: t("artifactOpenInPlatform")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										style: {
											...button,
											marginInlineStart: "auto"
										},
										onClick: () => void remove(item),
										children: t("artifactsRemove")
									})
								]
							})
						]
					}, artifactTabKey(item)))
				]
			})
		})]
	});
}
function ArtifactsPanelIcon({ size }) {
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
		width: size,
		height: size,
		viewBox: "0 0 24 24",
		fill: "none",
		"aria-hidden": "true",
		children: [
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
				x: "3",
				y: "4",
				width: "18",
				height: "16",
				rx: "3",
				stroke: "currentColor",
				strokeWidth: "1.6"
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
				d: "M3 9h18",
				stroke: "currentColor",
				strokeWidth: "1.6"
			}),
			/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
				d: "M8 16v-3M12 16v-5M16 16v-2",
				stroke: "currentColor",
				strokeWidth: "1.6",
				strokeLinecap: "round"
			})
		]
	});
}
const REPORT_STYLE_STORAGE_KEY = "ai-html-dashboard.report-style.v1";
function readStoredReportStyle() {
	try {
		if (typeof localStorage === "undefined") return "";
		return normalizeReportStyle(localStorage.getItem(REPORT_STYLE_STORAGE_KEY));
	} catch {
		return "";
	}
}
async function reportStyleToHost(style) {
	try {
		await fetch("/api/ai-html-dashboard/style", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ style })
		});
	} catch {}
}
/** 聊天输入框工具行里的「报告风格」选择器：选中值会随 html_report_generate 拼进请求。 */
function ReportStyleSelect({ t }) {
	const [style, setStyle] = (0, react.useState)(readStoredReportStyle);
	(0, react.useEffect)(() => {
		reportStyleToHost(style);
	}, [style]);
	function change(next) {
		const normalized = normalizeReportStyle(next);
		setStyle(normalized);
		try {
			if (typeof localStorage !== "undefined") localStorage.setItem(REPORT_STYLE_STORAGE_KEY, normalized);
		} catch {}
	}
	return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
		title: t("styleSelectHint"),
		style: {
			display: "inline-flex",
			alignItems: "center",
			gap: 4,
			height: 24,
			padding: "0 4px 0 8px",
			borderRadius: 999,
			border: "0.5px solid var(--dsw-alias-border-l2)",
			background: "var(--dsw-alias-bg-layer-2)",
			color: "var(--dsw-alias-label-secondary, #5c6572)",
			fontSize: 12,
			lineHeight: "20px",
			whiteSpace: "nowrap",
			flex: "none"
		},
		children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("styleLabel") }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
			"aria-label": t("styleLabel"),
			title: t("styleSelectHint"),
			value: style,
			onChange: (event) => change(event.target.value),
			style: {
				border: "none",
				outline: "none",
				background: "transparent",
				color: "var(--dsw-alias-label-primary, #1f2329)",
				fontFamily: "inherit",
				fontSize: 12,
				lineHeight: "20px",
				cursor: "pointer",
				maxWidth: 180
			},
			children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
				value: "",
				children: t("styleDefault")
			}), REPORT_STYLES.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
				value: item.id,
				children: t(item.id)
			}, item.id))]
		})]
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
			locale: LOCALE_NAMESPACE,
			priority: -1
		}, makeView(view.titleKey, openPreview));
	});
	const slots = ctx.slots;
	slots.inject("conversation.chat.turnTail", () => slots.register({
		name: "conversation.chat.turnTail",
		id: "ai-html-dashboard/auth",
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AuthTurnTail, { ...props })));
	slots.inject("conversation.chat.turnTail", () => slots.register({
		name: "conversation.chat.turnTail",
		id: "ai-html-dashboard/artifacts",
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ArtifactsTurnTail, {
		...props,
		openPreview
	})));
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
		key: ARTIFACT_TAB_ID,
		locale: LOCALE_NAMESPACE
	}, ArtifactTabBody));
	sidebarSlots.inject("sidebar.right.pane.tab.title", () => sidebarSlots.register({
		name: "sidebar.right.pane.tab.title",
		key: ARTIFACT_TAB_ID,
		locale: LOCALE_NAMESPACE
	}, ArtifactTabTitle));
	const composerInputSlots = ctx.slots;
	composerInputSlots.inject("conversation.input.left", () => composerInputSlots.register({
		name: "conversation.input.left",
		id: "ai-html-dashboard-report-style",
		order: 20,
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ReportStyleSelect, { t: props.t })));
	const mainSlots = ctx.slots;
	mainSlots.inject("main", () => mainSlots.register({
		name: "main",
		key: PANEL_ID,
		locale: LOCALE_NAMESPACE
	}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ArtifactsPage, { ...props })));
	const panelListSlots = ctx.slots;
	panelListSlots.inject("sidebar.panellist", () => panelListSlots.register({
		name: "sidebar.panellist",
		id: PANEL_ID,
		order: 20,
		locale: LOCALE_NAMESPACE,
		label: () => boundT("panelLabel")
	}, ArtifactsPanelIcon));
	const pluginConfigSlots = ctx.slots;
	pluginConfigSlots.inject("plugins.bundle.config", () => pluginConfigSlots.register({
		name: "plugins.bundle.config",
		key: "dsh-ai-html-report",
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
		key: "dsh-ai-html-report",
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