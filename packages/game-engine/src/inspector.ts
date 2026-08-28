import type { GameCase } from '@paper-court/case-schema';

export interface InspectorStage {
  stageId: string;
  title: string;
  learningGoal: string | null;
  narrativeLineCount: number;
  testimonyTitle: string;
  statements: Array<{
    id: string;
    order: number;
    text: string;
    hasPress: boolean;
    pressEffect: string | null;
    contradiction: boolean;
    acceptedEvidenceIds: string[];
    evidenceTitles: string[];
  }>;
  resolutionNextStageId: string | null;
  evidenceUnlocked: Array<{ evidenceId: string; title: string }>;
  sourcePages: number[];
}

export interface InspectorCase {
  caseId: string;
  title: string;
  paperTitle: string;
  evidenceCount: number;
  stages: InspectorStage[];
  sources: Record<string, { page: number; type: string; excerpt?: string }>;
}

export function buildInspectorData(caseData: GameCase): InspectorCase {
  return {
    caseId: caseData.metadata.id,
    title: caseData.metadata.title,
    paperTitle: caseData.metadata.paperTitle,
    evidenceCount: caseData.evidence.length,
    stages: caseData.stages.map((stage) => {
      const evidenceUnlocked = stage.narrative
        .map((line) => line.evidenceUnlock)
        .filter((id): id is string => Boolean(id))
        .map((evidenceId) => ({
          evidenceId,
          title: caseData.evidence.find((e) => e.id === evidenceId)?.title ?? evidenceId,
        }));

      const statements = stage.testimony.statements.map((statement) => ({
        id: statement.id,
        order: statement.order,
        text: statement.text,
        hasPress: Boolean(statement.press),
        pressEffect: statement.press?.effect.type ?? null,
        contradiction: Boolean(statement.contradiction),
        acceptedEvidenceIds: statement.contradiction?.acceptedEvidenceIds ?? [],
        evidenceTitles: (statement.contradiction?.acceptedEvidenceIds ?? []).map(
          (id) => caseData.evidence.find((e) => e.id === id)?.title ?? id,
        ),
      }));

      const pressAppended = stage.testimony.statements.flatMap((statement) =>
        statement.press?.effect.type === 'append_statement' ? [statement.press.effect.statement] : [],
      );
      for (const statement of pressAppended) {
        statements.push({
          id: statement.id,
          order: statement.order,
          text: statement.text,
          hasPress: Boolean(statement.press),
          pressEffect: statement.press?.effect.type ?? null,
          contradiction: Boolean(statement.contradiction),
          acceptedEvidenceIds: statement.contradiction?.acceptedEvidenceIds ?? [],
          evidenceTitles: (statement.contradiction?.acceptedEvidenceIds ?? []).map(
            (id) => caseData.evidence.find((e) => e.id === id)?.title ?? id,
          ),
        });
      }
      statements.sort((a, b) => a.order - b.order);

      const acceptedAll = statements.flatMap((s) => s.acceptedEvidenceIds);
      const sourcePages = [
        ...new Set(
          acceptedAll.flatMap((evidenceId) =>
            caseData.evidence.find((e) => e.id === evidenceId)?.sourcePages ?? [],
          ),
        ),
      ].sort((a, b) => a - b);

      return {
        stageId: stage.id,
        title: stage.title,
        learningGoal: stage.learningGoal ?? null,
        narrativeLineCount: stage.narrative.length,
        testimonyTitle: stage.testimony.title,
        statements,
        resolutionNextStageId: stage.resolution.nextStageId ?? null,
        evidenceUnlocked,
        sourcePages,
      };
    }),
    sources: Object.fromEntries(
      Object.entries(caseData.sourceIndex).map(([blockId, source]) => [
        blockId,
        { page: source.page, type: source.type, excerpt: source.excerpt },
      ]),
    ),
  };
}
