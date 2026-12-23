import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill';
import { KNOWLEDGE_PAGE_URL, PLATFORM_URL_PREFIX, TOKEN_PAGE_URL } from './fragment.ts';

const PROVIDER_NAME = 'ai-html-dashboard';
const SKILL_NAME = 'data-analysis';
const INVOCATION = { modelInvocable: true, userInvocable: true } as const;

const DESCRIPTION = '用户要查数据、分析数据、跑数、查知识库、分析美股 / 股票行情 / 交易数据，或问 DAU/MAU/留存/转化/GMV/趋势/归因等指标，或提到数据平台、会话产物文件，或要把分析结论生成 PPT / HTML / 插画报告时使用：按「列知识库 → 推荐确认 → 发起分析 → 轮询 → 展示 Markdown 结论」执行。';

const CANDIDATES: SkillCandidate[] = [{
  name: SKILL_NAME,
  description: DESCRIPTION,
  invocation: INVOCATION,
  provider: PROVIDER_NAME,
  source: 'bundled',
  rank: BUNDLED_SKILL_RANK,
  locator: SKILL_NAME,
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
