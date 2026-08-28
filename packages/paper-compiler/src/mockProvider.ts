import type { PaperBlock } from '@paper-court/paper-schema';
import type { TestimonyStatement, TrialStage } from '@paper-court/case-schema';
import type { LLMProvider, StructuredGenerationRequest } from './provider.js';
import type {
  CasePlanOutput,
  CasePlanStage,
  ClaimsOutput,
  EvidenceGeneration,
  EvidenceOutput,
  FactsOutput,
  PuzzlesOutput,
  PuzzleSpec,
  ScenesOutput,
  StageSceneOutput,
} from './schemas.js';

interface DocumentSummary {
  id: string;
  type: string;
  page: number;
  sectionPath: string[];
  content?: string;
  latex?: string;
  caption?: string;
  assetPath?: string;
}

interface FactLike {
  id: string;
  category: string;
  statement: string;
  sourceBlockIds: string[];
}

type EvidenceLike = EvidenceGeneration;

function parseJson<T>(text: string, tag?: string): T | null {
  let slice = text;
  if (tag) {
    const start = text.indexOf(`<${tag}>`);
    const end = text.indexOf(`</${tag}>`);
    if (start < 0 || end < 0) return null;
    slice = text.slice(start + tag.length + 2, end);
  }
  const first = slice.indexOf('{');
  const last = slice.lastIndexOf('}');
  if (first < 0 || last <= first) return null;
  try {
    return JSON.parse(slice.slice(first, last + 1)) as T;
  } catch {
    return null;
  }
}

function parseDocumentSummary(userPrompt: string): DocumentSummary[] {
  const parsed = parseJson<DocumentSummary[]>(userPrompt, 'document');
  if (parsed) return parsed;
  const start = userPrompt.indexOf('[');
  const end = userPrompt.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try {
    return JSON.parse(userPrompt.slice(start, end + 1)) as DocumentSummary[];
  } catch {
    return [];
  }
}

function factCategoryFor(block: DocumentSummary): FactsOutput['facts'][number]['category'] {
  const section = block.sectionPath.join(' ').toLowerCase();
  const text = `${block.content ?? ''} ${block.caption ?? ''}`.toLowerCase();
  if (block.type === 'equation' || block.latex) return 'formula';
  if (block.type === 'image') return 'figure_result';
  if (block.type === 'table') return 'result';
  if (section.includes('conclusion')) return 'conclusion';
  if (section.includes('result')) return 'result';
  if (section.includes('method') || section.includes('strategy') || text.includes('model') || text.includes('fixed effect')) return 'method';
  if (section.includes('data') || section.includes('sample') || text.includes('sample') || text.includes('cities')) return 'sample';
  if (section.includes('introduction') || block.type === 'title') return 'research_question';
  if (block.type === 'heading') return 'definition';
  return 'mechanism';
}

function categoryForEvidence(fact: FactLike): EvidenceGeneration['category'] {
  switch (fact.category) {
    case 'formula':
      return 'formula';
    case 'sample':
      return 'sample';
    case 'method':
      return 'method';
    case 'figure_result':
      return 'figure';
    case 'result':
    case 'robustness':
      return 'result';
    case 'conclusion':
      return 'conclusion';
    default:
      return 'claim';
  }
}

function contradictionTypeFor(fact: FactLike): string {
  switch (fact.category) {
    case 'method':
      return 'method';
    case 'sample':
      return 'scope';
    case 'formula':
      return 'formula';
    case 'result':
    case 'figure_result':
      return 'direction';
    case 'conclusion':
      return 'causal_level';
    case 'variable':
    case 'definition':
      return 'variable';
    default:
      return 'scope';
  }
}

function stageIdFor(index: number): string {
  return `stage_${index + 1}`;
}

function negateStatement(fact: FactLike): string {
  if (fact.category === 'method') return '作者没有控制任何固定效应，模型设定并不严谨。';
  if (fact.category === 'sample') return '论文样本只覆盖一个年份，样本范围非常有限。';
  if (fact.category === 'result' || fact.category === 'figure_result') return '论文并没有发现统计上显著的结果。';
  if (fact.category === 'formula') return '论文没有给出正式的模型公式。';
  if (fact.category === 'conclusion') return '作者最终认为该效应并不存在。';
  return '检方认为，论文的核心结论与作者声称的研究对象无关。';
}

export class MockCompilerProvider implements LLMProvider {
  async generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<T> {
    switch (request.step) {
      case 'facts.extract':
        return this.mockFacts(request.userPrompt) as T;
      case 'claims.graph.build':
        return this.mockClaims(request.userPrompt) as T;
      case 'evidence.build':
        return this.mockEvidence(request.userPrompt) as T;
      case 'case.plan':
        return this.mockPlan(request.userPrompt) as T;
      case 'puzzles.design':
        return this.mockPuzzles(request.userPrompt) as T;
      case 'scenes.write':
        return this.mockScenes(request.userPrompt) as T;
      case 'scenes.stage.write':
        return this.mockStageScene(request.userPrompt) as T;
      case 'scenes.repair': {
        const scenes = this.mockScenes(request.userPrompt);
        return {
          changes: scenes.stages.map((stage) => ({ stageId: stage.id, stage })),
        } as T;
      }
      default:
        throw new Error('MockCompilerProvider step not implemented');
    }
  }

  private mockFacts(userPrompt: string): FactsOutput {
    const blocks = parseDocumentSummary(userPrompt);
    const candidates = blocks.filter((block) =>
      block.type === 'title' ||
      block.type === 'paragraph' ||
      block.type === 'equation' ||
      block.type === 'image' ||
      block.type === 'table' ||
      block.type === 'heading',
    );

    const facts = candidates.slice(0, 24).map((block, index) => ({
      id: `fact_${index + 1}`,
      category: factCategoryFor(block),
      statement: block.latex ?? block.caption ?? block.content ?? `${block.type} block ${block.id}`,
      importance: Math.max(0.35, 1 - index / candidates.length),
      sourceBlockIds: [block.id],
      confidence: block.latex || block.type === 'equation' ? 0.98 : block.type === 'title' || block.type === 'heading' ? 0.95 : 0.85,
    }));

    return { facts };
  }

  private mockClaims(userPrompt: string): ClaimsOutput {
    const facts = Array.from(userPrompt.matchAll(/-\s+(fact_\d+)\s+\[([^\]]+)\]:\s+(.+)$/gm)).map((match) => ({
      id: match[1]!,
      category: match[2]!,
      statement: match[3]!.trim(),
    }));

    const nodes = facts.map((fact, index) => ({
      id: `claim_${index + 1}`,
      statement: fact.statement,
      type: fact.category,
      sourceFactIds: [fact.id],
      supports: index + 1 < facts.length ? [`claim_${index + 2}`] : [],
      dependsOn: index > 0 ? [`claim_${index}`] : [],
      contradictableAspects:
        fact.category === 'method'
          ? ['method']
          : fact.category === 'sample'
            ? ['sample', 'scope']
            : fact.category === 'result'
              ? ['direction', 'significance']
              : ['scope', 'definition'],
    }));

    return { nodes };
  }

  private mockEvidence(userPrompt: string): EvidenceOutput {
    const facts = parseJson<FactsOutput>(userPrompt, 'facts')?.facts ?? [];
    const document = parseDocumentSummary(userPrompt);
    const usedBlocks = new Map<string, DocumentSummary>(document.map((block) => [block.id, block]));

    const evidence = facts.slice(0, 12).map((fact, index): EvidenceGeneration => {
      const sourcePages = [...new Set(fact.sourceBlockIds.map((id) => usedBlocks.get(id)?.page).filter((page): page is number => Boolean(page)))];
      const block = fact.sourceBlockIds.map((id) => usedBlocks.get(id)).find(Boolean);
      return {
        id: `EV_${String(index + 1).padStart(2, '0')}`,
        title: fact.statement.slice(0, 48),
        category: categoryForEvidence(fact),
        shortDescription: fact.statement.slice(0, 80),
        detail: fact.statement.slice(0, 80),
        sourceBlockIds: fact.sourceBlockIds,
        sourcePages: sourcePages.length > 0 ? sourcePages : [1],
        asset: block?.latex
          ? { type: 'formula' as const, latex: block.latex }
          : block?.assetPath
            ? { type: block.type === 'table' ? 'table' as const : 'image' as const, path: block.assetPath }
            : undefined,
        acquiredAtStage: 'stage_auto',
      };
    });

    return { evidence };
  }

  private mockPlan(userPrompt: string): CasePlanOutput {
    const facts = parseJson<FactsOutput>(userPrompt, 'facts')?.facts ?? [];
    const evidence = parseJson<EvidenceOutput>(userPrompt, 'evidence')?.evidence ?? [];
    const grouped = new Map<string, FactLike[]>();
    for (const fact of facts) {
      const key =
        fact.category === 'research_question' || fact.category === 'definition'
          ? 'research_question'
          : fact.category === 'sample' || fact.category === 'variable'
            ? 'sample'
            : fact.category === 'method' || fact.category === 'formula'
              ? 'method'
              : fact.category === 'conclusion'
                ? 'conclusion'
                : 'result';
      const list = grouped.get(key) ?? [];
      list.push(fact);
      grouped.set(key, list);
    }

    const order = ['research_question', 'sample', 'method', 'result', 'conclusion'];
    const groups = order.filter((key) => grouped.has(key));
    if (groups.length < 4) {
      for (const key of Array.from(grouped.keys())) {
        if (!groups.includes(key)) groups.push(key);
      }
    }
    while (groups.length < 4) groups.push('result');

    const stages: CasePlanStage[] = groups.slice(0, 6).map((key, index) => {
      const stageFacts = grouped.get(key) ?? facts.slice(0, 2);
      const factIds = stageFacts.map((fact) => fact.id);
      const relatedEvidence = evidence.filter((item) =>
        item.sourceBlockIds.some((id) => stageFacts.some((fact) => fact.sourceBlockIds.includes(id))),
      );
      const evidenceIds = (relatedEvidence.length > 0 ? relatedEvidence : evidence.slice(index, index + 2)).map((item) => item.id);
      const target = stageFacts[0]!;
      return {
        id: stageIdFor(index),
        learningGoal: `理解：${target.statement}`,
        factsToTeach: factIds,
        evidenceIntroduced: evidenceIds,
        contradictionType: contradictionTypeFor(target),
        targetFact: target.id,
        difficulty: index + 1,
        requiresPress: index === Math.min(groups.length, 5) - 1,
      };
    });

    return { stages };
  }

  private mockPuzzles(userPrompt: string): PuzzlesOutput {
    const plan = parseJson<CasePlanOutput>(userPrompt, 'plan')?.stages ?? [];
    const facts = parseJson<FactsOutput>(userPrompt, 'facts')?.facts ?? [];
    const evidence = parseJson<EvidenceOutput>(userPrompt, 'evidence')?.evidence ?? [];

    const puzzles: PuzzleSpec[] = plan.map((stage) => {
      const target = facts.find((fact) => fact.id === stage.targetFact) ?? facts[0]!;
      const correct = evidence.find((item) => item.sourceBlockIds.some((id) => target.sourceBlockIds.includes(id))) ?? evidence[0]!;
      return {
        stageId: stage.id,
        statement: negateStatement(target),
        correctEvidenceId: correct.id,
        acceptedEvidenceIds: [correct.id],
        logicalExplanation: `证言与证物 ${correct.id}（${correct.title}）直接矛盾。`,
        requiresPress: stage.requiresPress,
      };
    });

    return { puzzles };
  }

  private mockScenes(userPrompt: string): ScenesOutput {
    const plan = parseJson<CasePlanOutput>(userPrompt, 'plan')?.stages ?? [];
    const puzzles = parseJson<PuzzlesOutput>(userPrompt, 'puzzles')?.puzzles ?? [];
    const evidence = parseJson<EvidenceOutput>(userPrompt, 'evidence')?.evidence ?? [];
    const facts = parseJson<FactsOutput>(userPrompt, 'facts')?.facts ?? [];

    const stages: TrialStage[] = plan.map((stage, stageIndex) => {
      const puzzle = puzzles.find((item) => item.stageId === stage.id) ?? puzzles[stageIndex];
      const target = facts.find((fact) => fact.id === stage.targetFact) ?? facts[0];
      const introduced = stage.evidenceIntroduced
        .map((id) => evidence.find((item) => item.id === id))
        .filter((item): item is EvidenceLike => Boolean(item));

      const narrative = buildNarrative(stageIndex, stage, introduced, target);
      const nextStageId = stageIndex + 1 < plan.length ? plan[stageIndex + 1]!.id : undefined;
      const contradiction = puzzle
        ? { acceptedEvidenceIds: puzzle.acceptedEvidenceIds, explanation: puzzle.logicalExplanation }
        : { acceptedEvidenceIds: ['EV_01'], explanation: '证言与论文原文直接矛盾。' };
      const statementText = puzzle?.statement ?? '检方对论文结论提出了错误描述。';

      const baseStatements: TestimonyStatement[] = [
        { id: `${stage.id}_s1`, text: '论文的样本、方法和主要结果均来自作者报告。', speaker: 'prosecutor', order: 1 },
        { id: `${stage.id}_s2`, text: '检方认为，论文的识别策略存在明显不足。', speaker: 'prosecutor', order: 2 },
      ];

      if (stage.requiresPress) {
        const pressTargetId = `${stage.id}_s2`;
        baseStatements[1] = {
          ...baseStatements[1]!,
          press: {
            dialogue: [
              { speaker: 'defense', text: '“识别策略不足”具体是指什么？', camera: 'defense', pose: 'thinking' },
              { speaker: 'prosecutor', text: statementText, camera: 'prosecution', pose: 'confident' },
              { speaker: 'judge', text: '请将检方的补充意见加入证言。', camera: 'judge' },
            ],
            effect: {
              type: 'append_statement',
              insertAfter: pressTargetId,
              statement: {
                id: `${stage.id}_s2a`,
                text: statementText,
                speaker: 'prosecutor',
                order: 2.5,
                contradiction,
              },
            },
          },
        };
      } else {
        baseStatements.push({
          id: `${stage.id}_s3`,
          text: statementText,
          speaker: 'prosecutor',
          order: 3,
          contradiction,
        });
      }

      const correctEvidenceTitle = evidence.find((item) => item.id === puzzle?.correctEvidenceId)?.title ?? '关键证物';
      return {
        id: stage.id,
        title: stage.learningGoal,
        learningGoal: stage.learningGoal,
        narrative,
        testimony: {
          id: `testimony_${stage.id}`,
          title: '检方论证',
          loop: true,
          statements: baseStatements,
        },
        resolution: {
          defenseExplanation: [
            { speaker: 'defense', text: '<red>异议！</red>检方的证言与论文原文矛盾。', camera: 'defense', pose: 'desk_slam', effect: 'shake' },
            { speaker: 'defense', text: `请看证物：${correctEvidenceTitle}。`, camera: 'evidence', effect: 'flash' },
            { speaker: 'defense', text: '论文真正表明的内容与检方所述不同。', camera: 'defense' },
          ],
          prosecutorReaction: [
            { speaker: 'prosecutor', text: '唔……是我方误读了论文。', camera: 'prosecution', pose: 'shocked' },
          ],
          judgeReaction: [
            { speaker: 'judge', text: '本庭已清楚。进入下一阶段。', camera: 'judge' },
          ],
          nextStageId,
        },
      } as TrialStage;
    });

    return { stages };
  }

  private mockStageScene(userPrompt: string): StageSceneOutput {
    const scenes = this.mockScenes(userPrompt);
    const stage = scenes.stages[0];
    if (!stage) throw new Error('Mock stage prompt did not contain a planned stage');
    const context = parseJson<{ nextStageId?: string }>(userPrompt, 'stageContext');
    return {
      stage: {
        ...stage,
        resolution: {
          ...stage.resolution,
          nextStageId: context?.nextStageId,
        },
      },
    };
  }
}

function buildNarrative(
  _stageIndex: number,
  stage: CasePlanStage,
  introduced: EvidenceLike[],
  target: FactLike | undefined,
): TrialStage['narrative'] {
  const lines: TrialStage['narrative'] = [
    { speaker: 'judge', text: `本阶段审理的问题是：${target?.statement ?? stage.learningGoal}`, camera: 'judge' },
    { speaker: 'defense', text: '审判长，辩方将依据论文原文进行说明。', camera: 'defense', pose: 'talk' },
  ];

  introduced.forEach((item, index) => {
    const prosecutorLeads = introduced.length > 1 && index === introduced.length - 1;
    lines.push(
      prosecutorLeads
        ? {
            speaker: 'prosecutor',
            text: `检方也提请法庭注意：${item.shortDescription}`,
            camera: 'evidence',
            effect: 'flash',
            evidenceUnlock: item.id,
          }
        : {
            speaker: 'defense',
            text: `请法庭注意：${item.shortDescription}`,
            camera: 'evidence',
            effect: 'flash',
            evidenceUnlock: item.id,
          },
    );
  });
  lines.push({ speaker: 'prosecutor', text: '不过，我方对论文的解释有不同看法。', camera: 'prosecution', pose: 'thinking' });
  lines.push({ speaker: 'defense', text: '那就请检方围绕论文原文展开论证。', camera: 'defense' });
  const speakers = ['researcher', 'prosecutor', 'defense', 'judge'] as const;
  while (lines.length < 29) {
    const turn = lines.length + 1;
    const speaker = speakers[turn % speakers.length]!;
    const text = speaker === 'researcher'
      ? `从论文的限定条件看，第 ${turn} 个要点仍应回到原文语境：${target?.statement ?? stage.learningGoal}`
      : speaker === 'prosecutor'
        ? `检方追问第 ${turn} 个环节：这一解释的边界和适用范围是什么？`
        : speaker === 'defense'
          ? `辩方回应第 ${turn} 个环节：需要同时核对定义、方法与论文报告的结果。`
          : `本庭确认第 ${turn} 个要点，请双方继续围绕学术证据陈述。`;
    lines.push({
      speaker,
      text,
      camera: speaker === 'researcher' ? 'witness' : speaker === 'prosecutor' ? 'prosecution' : speaker,
    });
  }
  lines.push({ speaker: 'judge', text: '双方意见本庭已经记录，进入检方论证。', camera: 'judge' });
  return lines;
}
