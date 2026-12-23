import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client';
import type {} from '@deepseek-ai/dsh-client-ui-tool/client';
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client';
import {
  domeryMetaFrom,
  KNOWLEDGE_PAGE_URL,
  PLATFORM_URL_PREFIX,
  TOKEN_PAGE_URL,
  type DomeryArtifactType,
  type DomeryMeta,
  type DomeryOAuthStatus,
  type DomeryRepoGroup,
} from '../fragment.ts';
import zhLocale from '../../locale/zh.json';
import enLocale from '../../locale/en.json';

export const name = 'ai-html-dashboard';
export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs', 'locale'];

const LOCALE_NAMESPACE = 'ai-html-dashboard';

type Translate = (key: string, params?: Record<string, unknown>) => string;

type ArtifactPreviewTarget = {
  conversationId: string;
  artifactType: DomeryArtifactType;
  fileName: string;
};

type LocaleService = {
  register(ns: string, dicts: Record<string, Record<string, string>>): () => void;
  register(ns: string, locale: string, dict: Record<string, string>): () => void;
  bind(ns: string): Translate;
  getLocale(): { active: string };
  getSnapshot?(): { active: string };
  subscribe?(listener: () => void): () => void;
};

const ZH_MESSAGES = zhLocale.messages as Record<string, string>;
const EN_MESSAGES = enLocale.messages as Record<string, string>;

const card: CSSProperties = {
  border: '1px solid var(--dsw-alias-border-l2)',
  borderRadius: 12,
  background: 'var(--dsw-alias-bg-layer-1)',
  color: 'var(--dsw-alias-label-primary, #1f2329)',
  padding: '12px 14px',
  fontSize: 13,
  lineHeight: 1.6,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif',
  overflow: 'hidden',
};
const header: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 };
const badge: CSSProperties = {
  background: 'var(--dsw-alias-bg-layer-2)',
  borderRadius: 6,
  padding: '1px 7px',
  fontSize: 11,
  color: 'var(--dsw-alias-label-secondary, #5c6572)',
};
const muted: CSSProperties = { color: 'var(--dsw-alias-label-secondary, #8a929e)', fontSize: 12 };
const link: CSSProperties = { color: 'var(--dsw-alias-brand-primary)', textDecoration: 'none' };
const mono: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 12,
  wordBreak: 'break-all',
};
const row: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 10,
  padding: '6px 0',
  borderBottom: '1px solid var(--dsw-alias-border-l1)',
};
const table: CSSProperties = { borderCollapse: 'collapse', width: '100%', fontSize: 12, margin: '8px 0' };
const cell: CSSProperties = {
  border: '1px solid var(--dsw-alias-border-l1)',
  padding: '4px 8px',
  textAlign: 'left',
};
const button: CSSProperties = {
  border: '0.5px solid var(--dsw-alias-border-l2)',
  borderRadius: 999,
  background: 'var(--dsw-alias-bg-layer-2)',
  color: 'var(--dsw-alias-label-primary, #1f2329)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 11,
  lineHeight: '18px',
  padding: '2px 9px',
  whiteSpace: 'nowrap',
};
const outlineButton: CSSProperties = {
  border: '0.5px solid var(--dsw-alias-border-l2)',
  background: 'transparent',
  color: 'inherit',
  borderRadius: 6,
  padding: '3px 8px',
  fontSize: 12,
  lineHeight: '18px',
  cursor: 'pointer',
  textDecoration: 'none',
  flex: 'none',
  whiteSpace: 'nowrap',
};

function groupLabel(group: DomeryRepoGroup, t: Translate): string {
  switch (group) {
    case 'user': return t('groupUser');
    case 'shared': return t('groupShared');
    case 'market': return t('groupMarket');
  }
}

function oauthTitle(status: DomeryOAuthStatus, t: Translate): string {
  switch (status) {
    case 'pending': return t('titleOAuthPending');
    case 'authorized': return t('titleOAuthAuthorized');
    case 'failed': return t('titleOAuthFailed');
    case 'expired': return t('titleOAuthExpired');
    default: return t('titleOAuth');
  }
}

function oauthMessage(status: DomeryOAuthStatus, t: Translate): string {
  switch (status) {
    case 'pending': return t('oauthPending');
    case 'authorized': return t('oauthAuthorized');
    case 'failed': return t('oauthFailed');
    case 'expired': return t('oauthExpired');
    default: return t('oauthNone');
  }
}

function pollStatusText(status: string, t: Translate): string {
  switch (status) {
    case 'complete': return t('pollComplete');
    case 'pending': return t('pollPending');
    case 'timeout': return t('pollTimeout');
    default: return t('pollFailed');
  }
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={card}>
      <div style={header}>
        <span style={{ fontWeight: 600 }}>{title}</span>
      </div>
      {children}
    </div>
  );
}

function PlatformLink({ url, t }: { url: string; t: Translate }) {
  if (!url) return null;
  return <a style={link} href={url} target="_blank" rel="noreferrer">{t('viewOnPlatform')}</a>;
}

function PlatformButton({ url, label }: { url: string; label: string }) {
  if (!url) return null;
  return <a style={outlineButton} href={url} target="_blank" rel="noreferrer">{label}</a>;
}

function artifactTypeLabel(type: DomeryArtifactType, t: Translate): string {
  switch (type) {
    case 'ppt': return t('artifactTypePpt');
    case 'html': return t('artifactTypeHtml');
    case 'illustration': return t('artifactTypeIllustration');
  }
}

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) parts.push(text.slice(cursor, match.index));
    const token = match[0];
    if (token.startsWith('**')) parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) parts.push(<code key={key++} style={mono}>{token.slice(1, -1)}</code>);
    else {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const href = linkMatch?.[2] ?? '';
      parts.push(href.startsWith('http')
        ? <a key={key++} style={link} href={href} target="_blank" rel="noreferrer">{linkMatch?.[1]}</a>
        : <span key={key++}>{linkMatch?.[1] ?? token}</span>);
    }
    cursor = match.index + token.length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

/** 轻量 Markdown 渲染：标题、列表、表格、代码块、段落，无第三方依赖。 */
function Markdown({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  const lines = text.split('\n');
  let key = 0;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      nodes.push(<pre key={key++} style={{ ...mono, overflowX: 'auto', background: 'var(--dsw-alias-bg-layer-2)', padding: 10, borderRadius: 8 }}>
        <code>{code.join('\n')}</code>
      </pre>);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const style = { margin: '10px 0 4px', fontSize: level <= 2 ? 16 : level <= 4 ? 14 : 13 };
      nodes.push(<div key={key++} style={{ ...style, fontWeight: 600 }}>{inline(heading[2])}</div>);
      index += 1;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && (/^\s*[-*]\s+/.test(lines[index]) || /^\s*\d+\.\s+/.test(lines[index]))) {
        items.push(lines[index].replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
        index += 1;
      }
      nodes.push(<ul key={key++} style={{ margin: '4px 0', paddingLeft: 20 }}>
        {items.map((item, i) => <li key={i}>{inline(item)}</li>)}
      </ul>);
      continue;
    }
    if (line.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        rows.push(lines[index].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        index += 1;
      }
      const body = rows.filter((r) => !r.every((c) => /^[-: ]+$/.test(c)));
      const [head, ...tail] = body;
      nodes.push(<table key={key++} style={table}>
        {head && <thead><tr>{head.map((c, i) => <th key={i} style={cell}>{inline(c)}</th>)}</tr></thead>}
        <tbody>{tail.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={cell}>{inline(c)}</td>)}</tr>)}</tbody>
      </table>);
      continue;
    }
    if (line.trim() === '') {
      index += 1;
      continue;
    }
    nodes.push(<p key={key++} style={{ margin: '4px 0' }}>{inline(line)}</p>);
    index += 1;
  }
  return <div>{nodes}</div>;
}

function MetaBody({
  meta,
  t,
  onOpen,
  onPreview,
}: {
  meta: DomeryMeta;
  t: Translate;
  onOpen?: () => void;
  onPreview?: (target: ArtifactPreviewTarget) => void;
}) {
  switch (meta.kind) {
    case 'domery-token':
      return <div>
        <div style={muted}>{meta.hasToken ? t('tokenReady') : t('tokenMissing')}</div>
        <div style={mono}>{meta.tokenFile}</div>
        {!meta.hasToken && <div style={{ marginTop: 6 }}>
          <a style={link} href={TOKEN_PAGE_URL} target="_blank" rel="noreferrer">{t('openTokenPage')}</a>
        </div>}
      </div>;

    case 'domery-oauth':
      return <div>
        <div style={muted}>{oauthMessage(meta.status, t)}</div>
        {meta.detail && <div style={{ ...muted, marginTop: 4, wordBreak: 'break-word' }}>
          {meta.detail}
        </div>}
        {meta.status === 'pending' && meta.authorizeUrl && <div style={{ marginTop: 8 }}>
          <a style={outlineButton} href={meta.authorizeUrl} target="_blank" rel="noreferrer">{t('openAuthorizePage')}</a>
        </div>}
      </div>;

    case 'domery-repos': {
      const counts = ([
        ['user', meta.userCount],
        ['shared', meta.sharedCount],
        ['market', meta.marketCount ?? 0],
      ] as const)
        .filter(([, count]) => count > 0)
        .map(([group, count]) => `${groupLabel(group, t)} ${count}`)
        .join(' / ');
      return <div>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <div style={muted}>
            {t('reposTotal', { total: meta.total })}
            {counts ? t('reposCounts', { counts }) : ''}
            {meta.keyword ? t('reposKeyword', { keyword: meta.keyword }) : ''}
            {meta.truncated ? t('reposTruncated') : ''}
          </div>
          {onOpen && <button type="button" style={button} onClick={onOpen}>{t('openInSidebar')}</button>}
        </div>
        {meta.repos.map((repo) => <div key={repo.id} style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>{repo.name} <span style={badge}>{groupLabel(repo.group, t)}</span></div>
            {repo.description && <div style={muted}>{repo.description}</div>}
            <div style={muted}>
              {repo.items.length
                ? repo.items.map((i) => i.name).join(t('itemSeparator'))
                : t('noItems')}
            </div>
          </div>
        </div>)}
      </div>;
    }

    case 'domery-files':
      return <div>
        <div style={muted}>
          {t('filesSession')} <span style={mono}>{meta.conversationId}</span>
          {' · '}{t('filesTotal', { total: meta.total })}
        </div>
        {meta.files.length === 0 && <div style={muted}>{t('filesNone')}</div>}
        {meta.files.map((file) => <div key={`${file.path}:${file.fileUrl}`} style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>{file.name}</div>
            <div style={muted}>{file.path}</div>
          </div>
          {file.fileUrl
            ? <a style={link} href={file.fileUrl} target="_blank" rel="noreferrer">{t('download')}</a>
            : <span style={muted}>{t('noDownloadLink')}</span>}
        </div>)}
        <div style={{ ...muted, marginTop: 6 }}>{t('filesLinkHint')}</div>
        <div style={{ marginTop: 8 }}><PlatformLink url={meta.platformUrl} t={t} /></div>
      </div>;

    case 'domery-upload':
      return <div>
        <div style={{ fontWeight: 600 }}>{meta.name || meta.fileName}</div>
        {meta.name !== meta.fileName && <div style={muted}>{meta.fileName}</div>}
        <div style={muted}>
          {meta.targetRepoSpecified ? t('uploadToRepo') : t('uploadToSkills')}
          {meta.sourceType ? ` · ${meta.sourceType}` : ''}
        </div>
        {meta.description && <div style={muted}>{meta.description}</div>}
        <div style={{ marginTop: 8 }}>
          <a style={outlineButton} href={KNOWLEDGE_PAGE_URL} target="_blank" rel="noreferrer">{t('viewKnowledgeBase')}</a>
        </div>
      </div>;

    case 'domery-datasource':
      return <div>
        <div style={muted}>
          {t('datasourceRepo')} <span style={mono}>{meta.repoId}</span>
          {' · '}{t('datasourceCounts', { success: meta.successCount, fail: meta.failCount })}
        </div>
        {meta.successList.map((item) => <div key={`${item.tableId}:${item.itemId}`} style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>{item.tableId || t('unknownTable')}</div>
            <div style={muted}>{t('itemIntroduced')}</div>
          </div>
          <div style={{ ...mono, ...muted, textAlign: 'right' }}>{item.itemId || '—'}</div>
        </div>)}
        {meta.failList.map((item) => <div key={`${item.tableId}:${item.errorMsg}`} style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>{item.tableId || t('unknownTable')}</div>
            <div style={{ color: 'var(--dsw-alias-state-error-primary)' }}>{item.errorMsg || t('registerFailed')}</div>
          </div>
        </div>)}
        {meta.failCount > 0 && <div style={{ ...muted, marginTop: 6 }}>
          {t('datasourceFailHint')}
        </div>}
      </div>;

    case 'domery-ask':
      return <div>
        <div style={{ marginBottom: 6 }}>{meta.question}</div>
        <div style={row}>
          <span style={muted}>{meta.followup ? t('followup') : t('newConversation')}</span>
          <span style={mono}>{meta.conversationId || t('pendingConversation')}</span>
        </div>
        {(meta.repoIds.length > 0 || meta.itemIds.length > 0) &&
          <div style={muted}>
            {t('askContext', { repos: meta.repoIds.length, items: meta.itemIds.length })}
          </div>}
        <div style={{ marginTop: 8 }}><PlatformLink url={meta.platformUrl} t={t} /></div>
      </div>;

    case 'domery-artifact-request':
      return <div>
        <div style={muted}>{t('artifactRequestMessage', { type: artifactTypeLabel(meta.artifactType, t) })}</div>
        <div style={{ marginTop: 8 }}><PlatformLink url={meta.platformUrl} t={t} /></div>
      </div>;

    case 'domery-artifact':
      return <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={badge}>{artifactTypeLabel(meta.artifactType, t)}</span>
          <span style={{ fontWeight: 600 }}>{meta.fileName || meta.sourcePath}</span>
        </div>
        {meta.sourcePath && meta.sourcePath !== meta.fileName && <>
          <div style={{ ...muted, marginTop: 4 }}>{t('artifactSourcePath')}</div>
          <div style={mono}>{meta.sourcePath}</div>
        </>}
        {meta.message && <div style={{ ...muted, marginTop: 4, wordBreak: 'break-word' }}>
          {meta.message}
        </div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {onPreview && meta.fileName && <button type="button" style={button} onClick={() => onPreview({
            conversationId: meta.conversationId,
            artifactType: meta.artifactType,
            fileName: meta.fileName,
          })}>{t('artifactPreview')}</button>}
          {meta.platformUrl && <PlatformButton url={meta.platformUrl} label={t('artifactOpenInPlatform')} />}
        </div>
        <div style={{ ...muted, marginTop: 6 }}>{t('artifactNoDownloadHint')}</div>
      </div>;

    case 'domery-poll':
      return <div>
        <div style={row}>
          <span style={badge}>{pollStatusText(meta.status, t)}</span>
          <span style={muted}>
            {t('pollProgress', { attempts: meta.attempts, seconds: Math.round(meta.waitedMs / 1000) })}
          </span>
        </div>
        {meta.content
          ? <Markdown text={meta.content} />
          : <div style={muted}>{meta.message || t('pollNoResult')}</div>}
        <div style={{ marginTop: 8 }}><PlatformLink url={meta.platformUrl} t={t} /></div>
      </div>;

    case 'domery-error':
      return <div>
        <div style={muted}>{meta.tool}</div>
        <div>{meta.message}</div>
        {meta.errorKind === 'auth' && <div style={{ marginTop: 8 }}>
          <a style={link} href={meta.tokenPageUrl} target="_blank" rel="noreferrer">{t('retryToken')}</a>
        </div>}
      </div>;
  }
}

function titleFor(meta: DomeryMeta, t: Translate): string {
  switch (meta.kind) {
    case 'domery-token': return t('titleToken');
    case 'domery-oauth': return oauthTitle(meta.status, t);
    case 'domery-repos': return t('titleRepos', { total: meta.total });
    case 'domery-ask': return meta.followup ? t('titleAskFollowup') : t('titleAskNew');
    case 'domery-artifact-request':
      return t('titleArtifactRequest', { type: artifactTypeLabel(meta.artifactType, t) });
    case 'domery-artifact':
      return t('titleArtifact', {
        type: artifactTypeLabel(meta.artifactType, t),
        name: meta.fileName || meta.sourcePath,
      });
    case 'domery-files': return t('titleFiles', { total: meta.total });
    case 'domery-upload': return t('titleUpload', { name: meta.name || meta.fileName });
    case 'domery-datasource': return t('titleDatasource', {
      success: meta.successCount,
      fail: meta.failCount,
    });
    case 'domery-poll': return t('titlePoll', { status: pollStatusText(meta.status, t) });
    case 'domery-error': return t('titleError');
  }
}

function fallbackText(block: ToolCallViewProps['block']): string {
  if (!('content' in block)) return '';
  const first = block.content[0] as { text?: string } | undefined;
  return first?.text ?? '';
}

function canOpenList(meta: DomeryMeta): boolean {
  return meta.kind === 'domery-repos';
}

type LocalizedToolCallViewProps = ToolCallViewProps & { t: Translate };

type ToolViewSlots = {
  inject(name: string, callback: () => Iterable<() => void>): () => void;
  register(
    options: { name: string; key: string; locale: string },
    component: (props: LocalizedToolCallViewProps) => ReactNode,
  ): () => void;
};

function makeView(
  titleKey: string,
  openList: (meta: DomeryMeta) => void,
  openPreview: (target: ArtifactPreviewTarget) => void,
) {
  return function DomeryToolView({ block, t }: LocalizedToolCallViewProps) {
    if (!('kind' in block)) {
      return <Shell title={t(titleKey)}>
        <div style={muted}>{t('connecting')}</div>
        <div style={{ marginTop: 6, height: 4, borderRadius: 4, background: 'linear-gradient(90deg, transparent, var(--dsw-alias-brand-primary), transparent)' }} />
      </Shell>;
    }
    const meta = domeryMetaFrom(block.meta);
    if (!meta) {
      return <Shell title={t(titleKey)}>
        <div style={muted}>
          {block.isError ? t('failed') : fallbackText(block) || t('resultReturned')}
        </div>
      </Shell>;
    }
    return <Shell title={titleFor(meta, t)}>
      <MetaBody
        meta={meta}
        t={t}
        onOpen={canOpenList(meta) ? () => openList(meta) : undefined}
        onPreview={openPreview}
      />
    </Shell>;
  };
}

const VIEWS: { key: string; titleKey: string }[] = [
  { key: 'set_token', titleKey: 'toolSetToken' },
  { key: 'oauth_login', titleKey: 'toolOAuthLogin' },
  { key: 'oauth_login_wait', titleKey: 'toolOAuthWait' },
  { key: 'list_repos', titleKey: 'toolListRepos' },
  { key: 'ask', titleKey: 'toolAsk' },
  { key: 'make_ppt', titleKey: 'toolMakePpt' },
  { key: 'make_html', titleKey: 'toolMakeHtml' },
  { key: 'make_illustration_report', titleKey: 'toolMakeIllustrationReport' },
  { key: 'poll', titleKey: 'toolPoll' },
  { key: 'fetch_artifact', titleKey: 'toolFetchArtifact' },
  { key: 'workspace_files', titleKey: 'toolWorkspaceFiles' },
];

type ChatSnapshotLike = {
  locations: { getTurn(turn: number): readonly string[] };
  nodes: { get(key: string): {
    kind?: string;
    data?: { root?: { kind?: string; meta?: unknown } };
  } | undefined };
};

type KnowledgeTailProps = {
  turn: { turn: number };
  useChat: <T>(selector: (snapshot: ChatSnapshotLike) => T) => T;
  t: Translate;
};

type ListTurnTailProps = KnowledgeTailProps & {
  openList: (meta: DomeryMeta) => void;
};

type TurnTailSlots = {
  inject(name: string, callback: () => () => void): () => void;
  register(
    options: { name: string; id: string; locale: string },
    component: (props: KnowledgeTailProps) => ReactNode,
  ): () => void;
};

type SidebarRightService = {
  readonly mounted?: { getSnapshot(): string | undefined };
  openResource(address: string, options?: { kind?: string; params?: unknown }): void;
};

type SidebarRightTabsService = {
  register(definition: {
    id: string;
    kind: string;
    patterns?: readonly string[];
    keepMounted?: boolean;
    title: (address: string) => string;
  }): () => void;
};

type SidebarTabInfo = {
  tab: {
    navigation: { address: string; params?: unknown };
    actions?: { close(): void };
  };
};

type SidebarTabProps = {
  useTabInfo: () => SidebarTabInfo;
  t: Translate;
};

type SidebarSlots = {
  inject(name: string, callback: () => () => void): () => void;
  register(
    options: { name: string; key: string; locale: string },
    component: (props: SidebarTabProps) => ReactNode,
  ): () => void;
};

type PluginConfigSlots = {
  inject(name: string, callback: () => () => void): () => void;
  register(
    options: { name: string; key: string; locale: string },
    component: (props: { t: Translate }) => ReactNode,
  ): () => void;
};

type PluginActivationSlots = {
  inject(name: string, callback: () => () => void): () => void;
  register(
    options: { name: string; key: string; locale: string },
    component: (props: {
      t: Translate;
      packageName: string;
      onDismiss: () => void;
      onOpenDetails: () => void;
    }) => ReactNode,
  ): () => void;
};

const LIST_TAB_ID = 'ai-html-dashboard/list-preview';
const LIST_TAB_KIND = 'domery-list-preview';
const LIST_RESOURCE_PREFIX = 'dsh-resource://domery-list/';
const LIST_STORAGE_PREFIX = 'ai-html-dashboard.list.v1:';

/** 从本轮 Chat 节点里找到最后一次指定类型的数据平台结果 meta。 */
function latestMeta(
  snapshot: ChatSnapshotLike,
  turnNumber: number,
  kind: 'domery-repos' | 'domery-oauth',
): unknown {
  const keys = snapshot.locations.getTurn(turnNumber);
  for (let index = keys.length - 1; index >= 0; index -= 1) {
    const node = snapshot.nodes.get(keys[index] as string);
    if (node?.kind !== 'tool-call') continue;
    const root = node.data?.root;
    if (!root || root.kind === undefined) continue;
    const raw = root.meta;
    if (raw !== null && typeof raw === 'object' && (raw as { kind?: unknown }).kind === kind) {
      return raw;
    }
  }
  return undefined;
}

/** 收集本轮所有指定类型的数据平台结果 meta（按出现顺序，已按文件名去重）。 */
function allMetasOfKind(
  snapshot: ChatSnapshotLike,
  turnNumber: number,
  kind: DomeryMeta['kind'],
): unknown[] {
  const keys = snapshot.locations.getTurn(turnNumber);
  const found: unknown[] = [];
  for (const key of keys) {
    const node = snapshot.nodes.get(key as string);
    if (node?.kind !== 'tool-call') continue;
    const raw = node.data?.root?.meta;
    if (raw !== null && typeof raw === 'object' && (raw as { kind?: unknown }).kind === kind) {
      found.push(raw);
    }
  }
  return found;
}

/** 回答下方只显示摘要和右侧入口，具体条目放在右侧栏。 */
function ListSummary({ meta, t, onOpen }: { meta: DomeryMeta; t: Translate; onOpen: () => void }) {
  if (meta.kind === 'domery-repos') {
    const counts = ([
      ['user', meta.userCount],
      ['shared', meta.sharedCount],
      ['market', meta.marketCount ?? 0],
      ] as const)
        .filter(([, count]) => count > 0)
        .map(([group, count]) => `${groupLabel(group, t)} ${count}`)
        .join(' / ');
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div style={muted}>
        {counts || t('reposListFallback')}
        {meta.keyword ? t('reposKeyword', { keyword: meta.keyword }) : ''}
      </div>
      <button type="button" style={button} onClick={onOpen}>{t('openInSidebar')}</button>
    </div>;
  }
  return null;
}

/** 回答结束后补充知识库 / OAuth 卡片，不受工作步骤折叠影响。 */
function ListTurnTail({ turn, useChat, openList, t }: ListTurnTailProps) {
  const reposRaw = useChat((snapshot) => latestMeta(snapshot, turn.turn, 'domery-repos'));
  const oauthRaw = useChat((snapshot) => latestMeta(snapshot, turn.turn, 'domery-oauth'));
  const repos = domeryMetaFrom(reposRaw);
  const oauth = domeryMetaFrom(oauthRaw);
  if (repos?.kind !== 'domery-repos' && oauth?.kind !== 'domery-oauth') return null;
  return <>
    {repos?.kind === 'domery-repos' && <Shell title={titleFor(repos, t)}>
      <ListSummary meta={repos} t={t} onOpen={() => openList(repos)} />
    </Shell>}
    {oauth?.kind === 'domery-oauth' && <Shell title={titleFor(oauth, t)}>
      <MetaBody meta={oauth} t={t} />
    </Shell>}
  </>;
}

type ArtifactMeta = Extract<DomeryMeta, { kind: 'domery-artifact' }>;

type ArtifactsTailProps = KnowledgeTailProps & {
  openPreview: (target: ArtifactPreviewTarget) => void;
};

function artifactsOfTurn(
  snapshot: ChatSnapshotLike,
  turnNumber: number,
): ArtifactMeta[] {
  const raws = allMetasOfKind(snapshot, turnNumber, 'domery-artifact');
  const seen = new Set<string>();
  const items: ArtifactMeta[] = [];
  for (const raw of raws) {
    const meta = domeryMetaFrom(raw);
    if (meta?.kind !== 'domery-artifact') continue;
    const key = `${meta.conversationId}:${meta.fileName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(meta);
  }
  return items;
}

/** 回答结束后汇总本轮生成的产物：预览 + 去数据平台，不受工作步骤折叠影响。 */
function ArtifactsTurnTail({ turn, useChat, openPreview, t }: ArtifactsTailProps) {
  const items = useChat((snapshot) => artifactsOfTurn(snapshot, turn.turn));
  if (items.length === 0) return null;
  return <Shell title={t('titleArtifacts', { total: items.length })}>
    {items.map((meta) => <div key={`${meta.conversationId}:${meta.fileName}`} style={row}>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={badge}>{artifactTypeLabel(meta.artifactType, t)}</span>
          <span style={{ fontWeight: 600, wordBreak: 'break-all' }}>{meta.fileName || meta.sourcePath}</span>
        </div>
        {meta.sourcePath && meta.sourcePath !== meta.fileName &&
          <div style={{ ...muted, wordBreak: 'break-all' }}>{meta.sourcePath}</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <button type="button" style={button} onClick={() => openPreview({
          conversationId: meta.conversationId,
          artifactType: meta.artifactType,
          fileName: meta.fileName,
        })}>{t('artifactPreview')}</button>
        {meta.platformUrl &&
          <a style={link} href={meta.platformUrl} target="_blank" rel="noreferrer">{t('artifactOpenInPlatform')}</a>}
      </div>
    </div>)}
  </Shell>;
}

const ARTIFACT_TAB_ID = 'ai-html-dashboard/artifact-preview';
const ARTIFACT_TAB_KIND = 'domery-artifact-preview';
const ARTIFACT_RESOURCE_PREFIX = 'dsh-resource://domery-artifact/';

function artifactTargetFromTab(info: SidebarTabInfo): ArtifactPreviewTarget | undefined {
  const params = info.tab.navigation.params as Partial<ArtifactPreviewTarget> | undefined;
  if (!params) return undefined;
  const { conversationId, fileName, artifactType } = params;
  if (typeof conversationId !== 'string' || !conversationId) return undefined;
  if (typeof fileName !== 'string' || !fileName) return undefined;
  if (artifactType !== 'ppt' && artifactType !== 'html' && artifactType !== 'illustration') return undefined;
  return { conversationId, artifactType, fileName };
}

type ArtifactPreviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable' }
  | { status: 'html' }
  | { status: 'slides'; slides: string[]; pageCount: number };

type ArtifactPreviewPayload = {
  mode?: unknown;
  slides?: unknown;
  pageCount?: unknown;
  message?: unknown;
};

function ArtifactTabBody({ useTabInfo, t }: SidebarTabProps) {
  const info = useTabInfo();
  const target = artifactTargetFromTab(info);
  const [state, setState] = useState<ArtifactPreviewState>({ status: 'loading' });

  useEffect(() => {
    if (!target) return undefined;
    const controller = new AbortController();
    setState({ status: 'loading' });
    void (async () => {
      try {
        const response = await fetch('/api/ai-html-dashboard/artifact/preview', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(target),
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null) as ArtifactPreviewPayload | null;
        if (!response.ok) {
          throw new Error(typeof payload?.message === 'string' ? payload.message : `HTTP ${response.status}`);
        }
        if (payload?.mode === 'html') {
          setState({ status: 'html' });
          return;
        }
        if (payload?.mode === 'slides') {
          const slides = Array.isArray(payload.slides)
            ? payload.slides.filter((slide): slide is string => typeof slide === 'string')
            : [];
          setState({
            status: 'slides',
            slides,
            pageCount: typeof payload.pageCount === 'number' ? payload.pageCount : slides.length,
          });
          return;
        }
        setState({ status: 'unavailable' });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return () => controller.abort();
  }, [target?.conversationId, target?.fileName, target?.artifactType]);

  if (!target) {
    return <div style={{ boxSizing: 'border-box', height: '100%', padding: 16, ...muted }}>
      {t('previewReopen')}
    </div>;
  }

  const platformUrl = `${PLATFORM_URL_PREFIX}${encodeURIComponent(target.conversationId)}`;
  const htmlSrc = `/api/ai-html-dashboard/artifact/html?conversationId=${encodeURIComponent(target.conversationId)}`
    + `&fileName=${encodeURIComponent(target.fileName)}`;

  return <div style={{ boxSizing: 'border-box', height: '100%', display: 'flex', flexDirection: 'column' }}>
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      padding: '10px 14px',
      borderBottom: '1px solid var(--dsw-alias-border-l1)',
    }}>
      <span style={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {target.fileName}
      </span>
      <a style={outlineButton} href={platformUrl} target="_blank" rel="noreferrer">{t('artifactOpenInPlatform')}</a>
    </div>
    <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
      {state.status === 'loading' && <div style={{ padding: 16, ...muted }}>{t('previewLoading')}</div>}
      {state.status === 'error' && <div style={{ padding: 16, ...muted }}>{state.message}</div>}
      {state.status === 'unavailable' && <div style={{ padding: 16, ...muted }}>
        {t('previewUnavailable')}
        <div style={{ marginTop: 8 }}>
          <a style={outlineButton} href={platformUrl} target="_blank" rel="noreferrer">{t('artifactOpenInPlatform')}</a>
        </div>
      </div>}
      {state.status === 'html' && <iframe
        title={target.fileName}
        src={htmlSrc}
        sandbox="allow-scripts allow-popups allow-forms"
        referrerPolicy="no-referrer"
        style={{ width: '100%', height: '100%', border: 0, display: 'block', background: '#fff' }}
      />}
      {state.status === 'slides' && <div style={{ boxSizing: 'border-box', height: '100%', overflowY: 'auto', padding: 12 }}>
        {state.slides.length === 0 && <div style={muted}>{t('previewSlidesFailed')}</div>}
        {state.slides.map((slide, index) => <img
          key={`${index}:${slide.length}`}
          src={slide}
          alt={t('previewSlideAlt', { index: index + 1 })}
          style={{ display: 'block', width: '100%', height: 'auto', marginBottom: 10, borderRadius: 8, border: '1px solid var(--dsw-alias-border-l1)' }}
        />)}
      </div>}
    </div>
  </div>;
}

function ArtifactTabTitle({ useTabInfo, t }: SidebarTabProps) {
  const target = artifactTargetFromTab(useTabInfo());
  return <span title={target?.fileName}>{target?.fileName || t('artifactPreview')}</span>;
}

function savedListMeta(address: string): DomeryMeta | undefined {
  try {
    if (typeof localStorage === 'undefined') return undefined;
    const raw = localStorage.getItem(LIST_STORAGE_PREFIX + address);
    return raw ? domeryMetaFrom(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

function listMetaFromTab(info: SidebarTabInfo): DomeryMeta | undefined {
  const { address, params } = info.tab.navigation;
  return domeryMetaFrom(params) ?? savedListMeta(address);
}

function isRemovedAgentTab(info: SidebarTabInfo): boolean {
  const isAgentMeta = (value: unknown): boolean =>
    value !== null && typeof value === 'object' && (value as { kind?: unknown }).kind === 'domery-agents';
  if (isAgentMeta(info.tab.navigation.params)) return true;
  try {
    if (typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(LIST_STORAGE_PREFIX + info.tab.navigation.address);
    return raw !== null && isAgentMeta(JSON.parse(raw));
  } catch {
    return false;
  }
}

function ListTabBody({ useTabInfo, t }: SidebarTabProps) {
  const info = useTabInfo();
  const removedAgentTab = isRemovedAgentTab(info);
  useEffect(() => {
    if (!removedAgentTab) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LIST_STORAGE_PREFIX + info.tab.navigation.address);
      }
    } catch {
      // 忽略清理失败，标签仍会关闭。
    }
    info.tab.actions?.close();
  }, [removedAgentTab, info.tab.actions, info.tab.navigation.address]);
  if (removedAgentTab) return null;
  const meta = listMetaFromTab(info);
  if (meta?.kind !== 'domery-repos') {
    return <div style={{ boxSizing: 'border-box', height: '100%', padding: 16, ...muted }}>
      {t('listStale')}
    </div>;
  }
  return <div style={{ boxSizing: 'border-box', height: '100%', overflowY: 'auto', padding: 16 }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
      <div style={{ fontWeight: 600 }}>{t('listTitle')}</div>
      <a style={outlineButton} href={KNOWLEDGE_PAGE_URL} target="_blank" rel="noreferrer">{t('viewKnowledgeBase')}</a>
    </div>
    <Shell title={titleFor(meta, t)}>
      <MetaBody meta={meta} t={t} />
    </Shell>
  </div>;
}

function ListTabTitle({ useTabInfo, t }: SidebarTabProps) {
  const meta = listMetaFromTab(useTabInfo());
  if (meta?.kind === 'domery-repos') return <span>{t('tabTitleCount', { total: meta.total })}</span>;
  return <span>{t('tabTitle')}</span>;
}

type DomeryLoginStatus = 'signed_in' | 'signed_out' | 'pending' | 'failed' | 'expired';

type DomeryLoginState = {
  signedIn: boolean;
  status: DomeryLoginStatus;
  authorizeUrl?: string;
  detail?: string;
};

type DomeryLoginPayload = {
  signedIn?: unknown;
  status?: unknown;
  authorizeUrl?: unknown;
  message?: unknown;
  detail?: unknown;
  error?: unknown;
};

class DomeryLoginApiError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'DomeryLoginApiError';
    this.code = code;
  }
}

async function domeryLoginApi(
  action: 'start' | 'check',
  signal?: AbortSignal,
  locale?: string,
): Promise<DomeryLoginState> {
  const response = await fetch('/api/ai-html-dashboard/oauth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(locale ? { action, locale } : { action }),
    signal,
  });
  const payload = await response.json().catch(() => null) as DomeryLoginPayload | null;
  if (!response.ok) {
    throw new DomeryLoginApiError(
      typeof payload?.error === 'string' ? payload.error : `http_${response.status}`,
    );
  }
  const status = payload?.status;
  return {
    signedIn: payload?.signedIn === true,
    status: status === 'signed_in'
      || status === 'signed_out'
      || status === 'pending'
      || status === 'failed'
      || status === 'expired'
      ? status
      : 'signed_out',
    authorizeUrl: typeof payload?.authorizeUrl === 'string' ? payload.authorizeUrl : undefined,
    detail: typeof payload?.detail === 'string' ? payload.detail : undefined,
  };
}

function loginApiErrorCodeText(code: string, t: Translate): string {
  switch (code) {
    case 'invalid_request': return t('loginApiInvalidRequest');
    case 'invalid_action': return t('loginApiInvalidAction');
    case 'start_failed': return t('loginApiFailed');
    default:
      return code.startsWith('http_')
        ? t('loginApiHttpError', { status: code.slice(5) })
        : t('loginApiFailed');
  }
}

type LoginErrorState =
  | { kind: 'api'; code: string }
  | { kind: 'message'; message: string }
  | { kind: 'key'; key: string };

function loginFailureState(reason: unknown, fallbackKey: string): LoginErrorState {
  if (reason instanceof DomeryLoginApiError) return { kind: 'api', code: reason.code };
  if (reason instanceof Error && reason.message) return { kind: 'message', message: reason.message };
  return { kind: 'key', key: fallbackKey };
}

function loginErrorText(error: LoginErrorState | undefined, t: Translate): string | undefined {
  if (!error) return undefined;
  if (error.kind === 'api') return loginApiErrorCodeText(error.code, t);
  if (error.kind === 'message') return error.message;
  return t(error.key);
}

function loginStatusText(state: DomeryLoginState | undefined, t: Translate): string {
  if (!state) return t('loginCheckingStatus');
  if (state.status === 'pending') {
    return state.signedIn ? t('loginReauthorizing') : t('loginWaiting');
  }
  if (state.status === 'signed_in' || state.signedIn) return t('loginSignedIn');
  if (state.status === 'failed') return t('loginFailed');
  if (state.status === 'expired') return t('loginExpired');
  return t('loginSignedOut');
}

function loginStatusColor(state: DomeryLoginState | undefined): string {
  if (!state) return 'var(--dsw-alias-state-idle-primary, #9ca3af)';
  if (state.status === 'failed' || state.status === 'expired') {
    return 'var(--dsw-alias-state-error-primary, #dc2626)';
  }
  if (state.signedIn) return 'var(--dsw-alias-state-success-primary, #16a34a)';
  return 'var(--dsw-alias-state-idle-primary, #9ca3af)';
}

const DOMERY_ACCOUNT_STYLES = `
.domery-account-primary{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-inline-start:auto;height:28px;padding:0 12px;border:none;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));color:var(--dsw-alias-label-primary-foreground,#fff);font-family:inherit;font-size:12px;line-height:18px;font-weight:500;text-decoration:none;cursor:pointer}
.domery-account-primary:disabled{opacity:.6;cursor:default}
.domery-account-primary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
@media(hover:hover){.domery-account-primary:hover:not(:disabled){opacity:.9}}
`;

/** 插件首页上的数据平台账号状态与登录按钮。 */
function DomeryAccountSettings({
  t,
  getLocaleId,
  onState,
}: {
  t: Translate;
  getLocaleId: () => string | undefined;
  onState?: (state: DomeryLoginState) => void;
}) {
  const [state, setState] = useState<DomeryLoginState>();
  const [error, setError] = useState<LoginErrorState>();
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (state) onState?.(state);
  }, [state, onState]);

  useEffect(() => {
    const controller = new AbortController();
    void domeryLoginApi('check', controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setState(result);
        setError(undefined);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setState({ signedIn: false, status: 'signed_out' });
        setError(loginFailureState(reason, 'loginStatusReadError'));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (state?.status !== 'pending') return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      void domeryLoginApi('check', controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setState(result);
          setError(undefined);
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          setError(loginFailureState(reason, 'loginStatusReadError'));
        });
    }, 2000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [state?.status]);

  // token 可能在别处被删除或替换；窗口回到前台时重新查一次，避免面板一直显示旧状态。
  useEffect(() => {
    const controller = new AbortController();
    const recheck = () => {
      if (controller.signal.aborted) return;
      void domeryLoginApi('check', controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setState(result);
          setError(undefined);
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          setError(loginFailureState(reason, 'loginStatusReadError'));
        });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') recheck();
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      controller.abort();
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  async function startLogin() {
    const desktop = 'dshDesktop' in window;
    const tab = desktop ? null : window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    setStarting(true);
    setError(undefined);
    try {
      const result = await domeryLoginApi('start', undefined, getLocaleId());
      setState(result);
      if (!result.authorizeUrl) {
        tab?.close();
        setError({ kind: 'key', key: 'loginNoAuthorizeUrl' });
        return;
      }
      if (desktop) {
        window.open(result.authorizeUrl, '_blank', 'noopener,noreferrer');
      } else if (tab && !tab.closed) {
        tab.location.replace(result.authorizeUrl);
      } else {
        window.open(result.authorizeUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (reason) {
      tab?.close();
      setError(loginFailureState(reason, 'loginStartError'));
    } finally {
      setStarting(false);
    }
  }

  const statusText = loginStatusText(state, t);
  const statusColor = loginStatusColor(state);
  const pendingWithUrl = state?.status === 'pending' && !!state.authorizeUrl;
  const statusErrorKey = state?.status === 'failed'
    ? 'loginFailedHint'
    : state?.status === 'expired'
      ? 'loginExpiredHint'
      : undefined;
  const errorText = loginErrorText(error, t) ?? (statusErrorKey ? t(statusErrorKey) : undefined);
  const detailText = state && (state.status === 'failed' || state.status === 'expired')
    ? state.detail
    : undefined;

  return <>
    <style>{DOMERY_ACCOUNT_STYLES}</style>
    <section aria-label={t('accountLabel')} style={{ display: 'grid', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 28, flexWrap: 'wrap' }}>
        <div
          role="status"
          aria-live="polite"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flex: '1 1 auto',
            minWidth: 0,
            fontSize: 13,
            lineHeight: '20px',
            color: 'var(--dsw-alias-label-primary, inherit)',
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: statusColor }} />
          <span>{statusText}</span>
        </div>
        {pendingWithUrl ? (
          <a
            className="domery-account-primary"
            href={state?.authorizeUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('loginOpenAuthorize')}
          </a>
        ) : (
          <button
            type="button"
            className="domery-account-primary"
            disabled={starting || !state}
            onClick={() => void startLogin()}
          >
            {!state
              ? t('loginChecking')
              : starting
                ? t('loginStarting')
                : state.signedIn
                  ? t('loginReauthorize')
                  : t('loginSignIn')}
          </button>
        )}
      </div>
      {errorText && (
        <div
          role="alert"
          style={{
            fontSize: 13,
            lineHeight: '20px',
            color: 'var(--dsw-alias-state-error-primary, #dc2626)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {errorText}
        </div>
      )}
      {detailText && (
        <div style={{ ...muted, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {detailText}
        </div>
      )}
    </section>
  </>;
}

/**
 * 启用插件后的登录引导：复用账号面板的状态与登录按钮，
 * 已登录时自动收起，未登录时把“登录”摆在用户面前。
 */
function DomeryLoginPrompt({
  t,
  getLocaleId,
  onDismiss,
  packageName,
}: {
  t: Translate;
  getLocaleId: () => string | undefined;
  onDismiss: () => void;
  packageName: string;
}) {
  const [state, setState] = useState<DomeryLoginState>();

  // 自己先查一次状态：卡片要先拿到结果才能决定显不显示，
  // 不能只等面板回报（面板没挂载前不会回报）。
  useEffect(() => {
    const controller = new AbortController();
    void domeryLoginApi('check', controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setState(result);
      })
      .catch(() => {
        // 读不到状态时按未登录处理，至少给用户一个登录入口。
        if (!controller.signal.aborted) setState({ signedIn: false, status: 'signed_out' });
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!state?.signedIn) return;
    const timer = window.setTimeout(onDismiss, 1000);
    return () => window.clearTimeout(timer);
  }, [state?.signedIn, onDismiss]);

  // 检查中不占位；已登录直接收起，避免刚启用就打扰。
  if (!state || state.signedIn) return null;

  return (
    <section
      aria-label={t('loginPromptTitle')}
      style={{
        display: 'grid',
        gap: 10,
        minWidth: 0,
        padding: '12px 14px',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 'var(--dsw-radius-md, 10px)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary, inherit)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <strong style={{ fontSize: 13, lineHeight: '20px' }}>{t('loginPromptTitle')}</strong>
        <span style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {packageName}
        </span>
        <button type="button" onClick={onDismiss} style={{ ...outlineButton, marginInlineStart: 'auto' }}>
          {t('loginLater')}
        </button>
      </div>
      <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary, inherit)' }}>
        {t('loginPromptBody')}
      </p>
      <DomeryAccountSettings t={t} getLocaleId={getLocaleId} onState={setState} />
    </section>
  );
}

export function apply(ctx: ClientContext): void {
  const sidebarRight = (ctx as unknown as { sidebarRight: SidebarRightService }).sidebarRight;
  const sidebarRightTabs = (ctx as unknown as { sidebarRightTabs: SidebarRightTabsService }).sidebarRightTabs;
  const locale = (ctx as unknown as { locale: LocaleService }).locale;

  ctx.effect(
    () => locale.register(LOCALE_NAMESPACE, { zh: ZH_MESSAGES, en: EN_MESSAGES }),
    'ai-html-dashboard.locale',
  );
  const boundT = locale.bind(LOCALE_NAMESPACE);

  // 把当前界面语言上报给 Host，工具描述和追加到结论里的指令会跟着切换。
  const reportLocale = (): void => {
    try {
      const snapshot = locale.getSnapshot?.() ?? locale.getLocale();
      const active = snapshot?.active;
      if (!active) return;
      void fetch('/api/ai-html-dashboard/locale', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ locale: active }),
      }).catch(() => undefined);
    } catch {
      // 上报失败不影响界面。
    }
  };
  ctx.effect(() => {
    const unsubscribe = locale.subscribe?.(reportLocale);
    reportLocale();
    return () => { unsubscribe?.(); };
  }, 'ai-html-dashboard.locale-report');

  const openList = (meta: DomeryMeta) => {
    if (meta.kind !== 'domery-repos') return;
    const sessionId = sidebarRight.mounted?.getSnapshot?.();
    if (!sessionId) return;
    const address = `${LIST_RESOURCE_PREFIX}repos/${encodeURIComponent(sessionId)}`;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LIST_STORAGE_PREFIX + address, JSON.stringify(meta));
      }
    } catch {
      // 本地存储不可用时仍用导航参数打开。
    }
    sidebarRight.openResource(address, { kind: LIST_TAB_KIND, params: meta });
  };

  const openPreview = (target: ArtifactPreviewTarget) => {
    if (!target.conversationId || !target.fileName) return;
    const address = `${ARTIFACT_RESOURCE_PREFIX}${encodeURIComponent(target.conversationId)}`
      + `/${encodeURIComponent(target.fileName)}`;
    sidebarRight.openResource(address, { kind: ARTIFACT_TAB_KIND, params: target });
  };

  const toolViewSlots = ctx.slots as unknown as ToolViewSlots;
  toolViewSlots.inject('tool.call.toolview', function* () {
    for (const view of VIEWS) {
      yield toolViewSlots.register(
        { name: 'tool.call.toolview', key: view.key, locale: LOCALE_NAMESPACE },
        makeView(view.titleKey, openList, openPreview),
      );
    }
  });

  // `conversation.chat.turnTail` 是 DSH 0.3 新增的会话列表 slot；当前插件开发
  // 依赖仍链接 0.1 的客户端类型，所以在注册边界做一次局部类型转换。
  const slots = ctx.slots as unknown as TurnTailSlots;
  slots.inject('conversation.chat.turnTail', () => slots.register(
    {
      name: 'conversation.chat.turnTail',
      id: 'ai-html-dashboard/lists',
      locale: LOCALE_NAMESPACE,
    },
    (props: KnowledgeTailProps) => <ListTurnTail {...props} openList={openList} />,
  ));
  slots.inject('conversation.chat.turnTail', () => slots.register(
    {
      name: 'conversation.chat.turnTail',
      id: 'ai-html-dashboard/artifacts',
      locale: LOCALE_NAMESPACE,
    },
    (props: KnowledgeTailProps) => <ArtifactsTurnTail {...props} openPreview={openPreview} />,
  ));

  ctx.effect(() => sidebarRightTabs.register({
    id: LIST_TAB_ID,
    kind: LIST_TAB_KIND,
    patterns: [`${LIST_RESOURCE_PREFIX}**`],
    title: () => boundT('tabTitle'),
  }), 'ai-html-dashboard.sidebar-tabs');
  ctx.effect(() => sidebarRightTabs.register({
    id: ARTIFACT_TAB_ID,
    kind: ARTIFACT_TAB_KIND,
    patterns: [`${ARTIFACT_RESOURCE_PREFIX}**`],
    keepMounted: true,
    title: () => boundT('artifactPreview'),
  }), 'ai-html-dashboard.artifact-tab');

  // `sidebar.right.pane.tab` 同样是 DSH 0.3 的 slot，插件本地类型尚未声明。
  const sidebarSlots = ctx.slots as unknown as SidebarSlots;
  sidebarSlots.inject('sidebar.right.pane.tab', () => sidebarSlots.register(
    { name: 'sidebar.right.pane.tab', key: LIST_TAB_ID, locale: LOCALE_NAMESPACE },
    ListTabBody,
  ));
  sidebarSlots.inject('sidebar.right.pane.tab.title', () => sidebarSlots.register(
    { name: 'sidebar.right.pane.tab.title', key: LIST_TAB_ID, locale: LOCALE_NAMESPACE },
    ListTabTitle,
  ));
  sidebarSlots.inject('sidebar.right.pane.tab', () => sidebarSlots.register(
    { name: 'sidebar.right.pane.tab', key: ARTIFACT_TAB_ID, locale: LOCALE_NAMESPACE },
    ArtifactTabBody,
  ));
  sidebarSlots.inject('sidebar.right.pane.tab.title', () => sidebarSlots.register(
    { name: 'sidebar.right.pane.tab.title', key: ARTIFACT_TAB_ID, locale: LOCALE_NAMESPACE },
    ArtifactTabTitle,
  ));

  // 插件页的“数据平台账号”面板是本插件唯一的登录状态入口：Host 的 oauth.status()
  // 会在启动和面板打开时校验 token，这里不再向 connectorAccounts 注册账号，
  // 避免同一 package 在 plugins.bundle.config 上出现两个同优先级注册。
  const pluginConfigSlots = ctx.slots as unknown as PluginConfigSlots;
  pluginConfigSlots.inject('plugins.bundle.config', () => pluginConfigSlots.register(
    { name: 'plugins.bundle.config', key: 'dsh-ai-html-dashboard', locale: LOCALE_NAMESPACE },
    (props) => <DomeryAccountSettings
      t={props.t}
      getLocaleId={() => {
        try {
          return locale.getLocale().active;
        } catch {
          return undefined;
        }
      }}
    />,
  ));

  // 从列表或详情页启用插件后，未登录就给出登录入口；已登录会自动收起。
  const activationSlots = ctx.slots as unknown as PluginActivationSlots;
  activationSlots.inject('plugins.bundle.activation', () => activationSlots.register(
    { name: 'plugins.bundle.activation', key: 'dsh-ai-html-dashboard', locale: LOCALE_NAMESPACE },
    (props) => <DomeryLoginPrompt
      t={props.t}
      onDismiss={props.onDismiss}
      packageName={props.packageName}
      getLocaleId={() => {
        try {
          return locale.getLocale().active;
        } catch {
          return undefined;
        }
      }}
    />,
  ));
}
