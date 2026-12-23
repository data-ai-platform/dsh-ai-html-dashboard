import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill';
import { PLATFORM_URL_PREFIX, TOKEN_PAGE_URL } from './fragment.ts';

const PROVIDER_NAME = 'ai-html-dashboard';
const SKILL_NAME = 'data-report-html';
const INVOCATION = { modelInvocable: true, userInvocable: true } as const;

const DESCRIPTION = '用户要把数据报告或分析结论生成 HTML 看板 / HTML 页面，或提到将结论做成 html、预览或定位已生成的 HTML 产物时使用：按「准备结论 → html_dashboard_generate → html_dashboard_poll → html_dashboard_fetch_artifact」执行。本插件只做结论转 HTML，不负责查数、分析、PPT 或插画报告。';

const CANDIDATES: SkillCandidate[] = [{
  name: SKILL_NAME,
  description: DESCRIPTION,
  invocation: INVOCATION,
  provider: PROVIDER_NAME,
  source: 'bundled',
  rank: BUNDLED_SKILL_RANK,
  locator: SKILL_NAME,
}];

const BODY = `# 数据报告结论生成 HTML

这个插件只做一件事：把**已有的数据报告 / 分析结论**转成 HTML 页面（看板）。它不负责查数据、做分析、选择知识库，也不生成 PPT / 插画报告，不提供分析产物文件下载。

## 报告风格

聊天输入框工具行里的「报告风格」选择器提供：Tech Blue、Academic Report Style、Black Gold Business Style、Data Dashboard Style、Comic Style、Ivory Business Style、Cyberpunk Style（默认不指定）。用户选中后，插件会把它拼进 \`html_dashboard_generate\` 发给数据平台的指令里（如「请使用「Tech Blue」报告风格（styleTechBlue）生成 HTML 看板」）；你不需要自己再拼，也不要在 \`conclusion\` 里改写风格。

## 工作流

### 1. 准备结论
\`html_dashboard_generate\` 的 \`conclusion\` 必须是用户提供或上游分析工具给出的结论正文（Markdown 或纯文本）。保留原意、关键数字、口径和表格结构，不要自行改写数据或编造结论。

如果用户只给了问题、没有给出结论：说明本插件只负责把结论转成 HTML，请用户提供数据报告结论；或者先使用可用的数据分析工具得出结论文本，再调用本插件。

### 2. 发起 HTML 生成
调用 \`html_dashboard_generate\`：

- \`conclusion\`：数据报告结论正文（必填）。
- \`conversation_id\`：可选。如果结论来自数据平台上的某个会话，传入可以在原会话中继续。

工具会在结论末尾追加「请使用这个结论生成html，并将产物的详细路径写到结论中」并调用 \`new\`；DSH 界面为英文时自动追加英文指令。返回 \`conversation_id\`、\`message_id\` 和平台链接：

\`\`\`
${PLATFORM_URL_PREFIX}<conversation_id>
\`\`\`

### 3. 等待生成
调用 \`html_dashboard_poll\`，传入 \`conversation_id\` 和 \`html_dashboard_generate\` 返回的 \`message_id\`。工具会按配置的间隔轮询，直到对应的 system 消息 \`status == 0\`。HTML 生成可能需要几分钟；返回 \`pending\` 或 \`timeout\` 时再次调用 \`html_dashboard_poll\` 继续等待。

### 4. 定位 HTML 产物
调用 \`html_dashboard_fetch_artifact\`，传入：

- \`conversation_id\`：生成会话 ID。
- \`conclusion\`：\`html_dashboard_poll\` 返回的生成结论（用于匹配结论里写出的产物路径）。
- \`artifact_type\`：固定传 \`"html"\`。

工具会在内部调用数据平台的会话产物接口，按结论中的路径找到 HTML 文件，返回产物卡片和数据平台查看链接。不会下载文件；不要调用 \`present\`，也不要向用户提供 fileUrl 或下载链接。

### 5. 交付
简洁展示 \`html_dashboard_poll\` 返回的结论要点，并把用户引导到数据平台查看/编辑 HTML。用户在 DSH 里也可以通过产物卡片或产物列表里的「预览」在右侧栏打开 HTML。

不要跳过 \`html_dashboard_fetch_artifact\` 就直接结束；生成是异步的，必须先等 \`html_dashboard_poll\` 完成。不要把结论当普通回答发出去而不生成 HTML，除非用户明确只要文字结论。

## 登录

需要登录时，优先调用 \`html_dashboard_oauth_login\` 发起 OAuth2 授权。授权按钮由卡片展示，不要向用户展开回调地址或链接参数，并结束本轮；用户完成浏览器授权后调用 \`html_dashboard_oauth_login_wait\` 检查结果，成功后 token 会自动保存，继续原请求。
也可以打开 ${TOKEN_PAGE_URL} 复制个人 token 交给助手，助手调用 \`html_dashboard_set_token\` 保存。
工具返回鉴权失败时，重新走上述登录流程。

## 异常处理

- 工具提示「还没有登录」或鉴权失败 → 走登录流程。
- 提示鉴权服务暂时不可用、网络失败或超时 → 稍后重试当前工具。
- 提示 HTTPS 证书校验失败 → 检查本机企业根证书链、系统时间与网络链路后重试。
- 无法定位 HTML 产物 → 确认 \`html_dashboard_poll\` 已完成且结论中包含 HTML 产物路径，再用 \`html_dashboard_poll\` 的结论调用 \`html_dashboard_fetch_artifact\`。
- 业务接口返回 code != 0 → 把工具返回的 message 原样告知用户。
`;

export const domerySkillProvider: SkillProvider = {
  name: PROVIDER_NAME,
  list: () => Promise.resolve(CANDIDATES),
  get: (candidate): Promise<SkillDefinition> => Promise.resolve({
    name: candidate.name,
    description: candidate.description,
    invocation: candidate.invocation,
    provider: PROVIDER_NAME,
    source: 'bundled',
    content: BODY,
  }),
};
