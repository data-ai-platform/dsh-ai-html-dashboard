/** 报告风格：客户端选择器、Host 路由、生成工具与测试共用的一份定义。 */
export const REPORT_STYLES = [
  { id: 'styleTechBlue', label: 'Tech Blue' },
  { id: 'styleAcademicReport', label: 'Academic Report Style' },
  { id: 'styleBlackGoldBusiness', label: 'Black Gold Business Style' },
  { id: 'styleDataDashboard', label: 'Data Dashboard Style' },
  { id: 'styleComic', label: 'Comic Style' },
  { id: 'styleIvoryBusiness', label: 'Ivory Business Style' },
  { id: 'styleCyberpunk', label: 'Cyberpunk Style' },
] as const;

export type ReportStyleId = (typeof REPORT_STYLES)[number]['id'];

/** 不属于上面这些取值时返回空串（表示「默认风格 / 不指定」）。 */
export function normalizeReportStyle(value: unknown): ReportStyleId | '' {
  if (typeof value !== 'string') return '';
  const wanted = value.trim();
  return REPORT_STYLES.some((style) => style.id === wanted) ? wanted as ReportStyleId : '';
}

export function reportStyleLabel(style: string): string {
  return REPORT_STYLES.find((item) => item.id === style)?.label ?? style;
}
