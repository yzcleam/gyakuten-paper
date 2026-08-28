import type { DefaultEvidenceImageSet, Evidence, GameCase } from '@paper-court/case-schema';

export type EvidenceImageSlot = 'detail' | 'card' | 'thumbnail';

function defaultImageSetFor(evidence: Evidence, caseData: GameCase): DefaultEvidenceImageSet | null {
  const config = caseData.assets?.defaultEvidenceImage;
  if (!config) return null;

  const key = config.categoryMap?.[evidence.category] ?? config.categoryMap?.['unknown'] ?? 'archive';
  return config.defaults[key] ?? config.defaults['archive'] ?? null;
}

/**
 * 返回证物在指定槽位应显示的图片：
 * 1. 公式证物不返回图片（由 Formula 组件渲染）。
 * 2. 证物自带的 asset.path 优先。
 * 3. 否则按证物分类回退到案件 manifest 中的默认证物图。
 */
export function resolveEvidenceImage(
  evidence: Evidence,
  caseData: GameCase,
  slot: EvidenceImageSlot,
): string | null {
  if (evidence.asset?.type === 'formula' && evidence.asset.latex) return null;
  if (evidence.asset?.path) return evidence.asset.path;
  return defaultImageSetFor(evidence, caseData)?.[slot] ?? null;
}
