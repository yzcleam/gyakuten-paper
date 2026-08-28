import type { Evidence, GameCase } from '@paper-court/case-schema';
import { resolveEvidenceImage } from '../game/evidenceImage';
import { Formula } from './Formula';

/**
 * 证物未配置专用图时的最终兜底图标。
 * 正常情况下会优先使用 case.json 中 assets.defaultEvidenceImage
 * 按证物分类配置的默认素材图。
 */
function defaultEvidenceIcon(category: Evidence['category']): string {
  return `/api/cases/demo/assets/icons/${category}.svg`;
}

export function EvidenceFlash({ evidence, caseData }: { evidence: Evidence; caseData: GameCase }): React.ReactElement {
  const visual =
    resolveEvidenceImage(evidence, caseData, 'detail') ?? defaultEvidenceIcon(evidence.category);

  return (
    <div className="evidence-flash" aria-hidden="true">
      <div className="evidence-flash-card">
        <div className="evidence-flash-visual">
          {evidence.asset?.type === 'formula' && evidence.asset.latex ? (
            <Formula latex={evidence.asset.latex} block />
          ) : (
            <img src={visual} alt={evidence.title} />
          )}
        </div>
        <div className="evidence-flash-name">{evidence.title}</div>
      </div>
    </div>
  );
}
