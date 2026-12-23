/** 报告风格：客户端选择器、Host 路由、生成工具与测试共用的一份定义。 */
export const REPORT_STYLES = [
  { id: 'styleTechBlue', label: 'Tech Blue', labelZh: '科技蓝风' },
  { id: 'styleAcademicReport', label: 'Academic Report', labelZh: '学术报告风' },
  { id: 'styleBlackGoldBusiness', label: 'Black Gold Business', labelZh: '黑金商务风' },
  { id: 'styleDataDashboard', label: 'Data Dashboard', labelZh: '数据看板风' },
  { id: 'styleComic', label: 'Comic', labelZh: '漫画风' },
  { id: 'styleIvoryBusiness', label: 'Ivory Business', labelZh: '象牙白商务风' },
  { id: 'styleCyberpunk', label: 'Cyberpunk', labelZh: '赛博朋克风' },
] as const;

export type ReportStyleId = (typeof REPORT_STYLES)[number]['id'];
export type ReportStyleLocale = 'zh' | 'en';

/** 不属于上面这些取值时返回空串（表示「默认风格 / 不指定」）。 */
export function normalizeReportStyle(value: unknown): ReportStyleId | '' {
  if (typeof value !== 'string') return '';
  const wanted = value.trim();
  return REPORT_STYLES.some((style) => style.id === wanted) ? wanted as ReportStyleId : '';
}

export function reportStyleLabel(style: string, locale: ReportStyleLocale = 'en'): string {
  const item = REPORT_STYLES.find((entry) => entry.id === style);
  if (!item) return style;
  return locale === 'zh' ? item.labelZh : item.label;
}
