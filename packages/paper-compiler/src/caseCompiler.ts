import type { Character, Evidence, GameCase, TrialStage } from '@paper-court/case-schema';
import { evaluateCaseReadiness } from '@paper-court/case-schema';
import type { PaperDocument } from '@paper-court/paper-schema';
import type {
  CasePlanOutput,
  EvidenceOutput,
  FactsOutput,
  PuzzlesOutput,
  ScenesOutput,
  ScenesRepairPatchOutput,
} from './schemas.js';

export interface CompileGeneratedCaseInput {
  paperId: string;
  paper: PaperDocument;
  facts: FactsOutput;
  evidence: EvidenceOutput;
  plan: CasePlanOutput;
  scenes: ScenesOutput;
}

export interface CompileGeneratedCaseResult {
  caseData: GameCase;
  validation: ReturnType<typeof evaluateCaseReadiness>;
}

const DEMO_ASSETS: NonNullable<GameCase['assets']> = {
  portraits: {
    'judge.normal': '/api/cases/demo/assets/角色/差分/法官/法官_常态.png',
    'judge.flustered': '/api/cases/demo/assets/角色/差分/法官/法官_慌张.png',
    'judge.thinking': '/api/cases/demo/assets/角色/差分/法官/法官_思考.png',
    'judge.objection': '/api/cases/demo/assets/角色/差分/法官/法官_反驳.png',
    'judge.attack': '/api/cases/demo/assets/角色/差分/法官/法官_进攻.png',
    'judge.shocked': '/api/cases/demo/assets/角色/差分/法官/法官_震惊.png',
    'judge': '/api/cases/demo/assets/角色/差分/法官/法官_常态.png',
    'defense.normal': '/api/cases/demo/assets/角色/差分/律师/律师_常态.png',
    'defense.flustered': '/api/cases/demo/assets/角色/差分/律师/律师_慌张.png',
    'defense.thinking': '/api/cases/demo/assets/角色/差分/律师/律师_思考.png',
    'defense.objection': '/api/cases/demo/assets/角色/差分/律师/律师_反驳.png',
    'defense.attack': '/api/cases/demo/assets/角色/差分/律师/律师_进攻.png',
    'defense.shocked': '/api/cases/demo/assets/角色/差分/律师/律师_震惊.png',
    'defense': '/api/cases/demo/assets/角色/差分/律师/律师_常态.png',
    'prosecutor.normal': '/api/cases/demo/assets/角色/差分/检察官/检察官_常态.png',
    'prosecutor.flustered': '/api/cases/demo/assets/角色/差分/检察官/检察官_慌张.png',
    'prosecutor.thinking': '/api/cases/demo/assets/角色/差分/检察官/检察官_思考.png',
    'prosecutor.objection': '/api/cases/demo/assets/角色/差分/检察官/检察官_反驳.png',
    'prosecutor.attack': '/api/cases/demo/assets/角色/差分/检察官/检察官_进攻.png',
    'prosecutor.shocked': '/api/cases/demo/assets/角色/差分/检察官/检察官_震惊.png',
    'prosecutor': '/api/cases/demo/assets/角色/差分/检察官/检察官_常态.png',
    'researcher': '/api/cases/demo/assets/placeholder_researcher.svg',
  },
  backgrounds: {
    defense: '/api/cases/demo/assets/场景/辩护席.png',
    prosecution: '/api/cases/demo/assets/场景/原告席.png',
    prosecutor: '/api/cases/demo/assets/场景/原告席.png',
    judge: '/api/cases/demo/assets/场景/裁判席.png',
    witness: '/api/cases/demo/assets/场景/观众席.png',
    overview: '/api/cases/demo/assets/场景/观众席.png',
    courtroom: '/api/cases/demo/assets/场景/辩护席.png',
  },
  sfx: {},
  defaultEvidenceImage: {
    anchor: { x: 0.5, y: 0.5 },
    categoryMap: {
      claim: 'paper',
      definition: 'paper',
      formula: 'formula',
      method: 'file',
      sample: 'table',
      result: 'table',
      figure: 'figure',
      table: 'table',
      conclusion: 'paper',
      unknown: 'archive',
    },
    defaults: {
      archive: {
        detail: '/api/cases/demo/assets/证物/默认/档案袋_默认.png',
        card: '/api/cases/demo/assets/证物/默认/档案袋_默认_512.png',
        thumbnail: '/api/cases/demo/assets/证物/默认/档案袋_默认_256.png',
      },
      file: {
        detail: '/api/cases/demo/assets/证物/默认/文件夹_默认.png',
        card: '/api/cases/demo/assets/证物/默认/文件夹_默认_512.png',
        thumbnail: '/api/cases/demo/assets/证物/默认/文件夹_默认_256.png',
      },
      paper: {
        detail: '/api/cases/demo/assets/证物/默认/论文_默认.png',
        card: '/api/cases/demo/assets/证物/默认/论文_默认_512.png',
        thumbnail: '/api/cases/demo/assets/证物/默认/论文_默认_256.png',
      },
      table: {
        detail: '/api/cases/demo/assets/证物/默认/数据表_默认.png',
        card: '/api/cases/demo/assets/证物/默认/数据表_默认_512.png',
        thumbnail: '/api/cases/demo/assets/证物/默认/数据表_默认_256.png',
      },
      formula: {
        detail: '/api/cases/demo/assets/证物/默认/公式手稿_默认.png',
        card: '/api/cases/demo/assets/证物/默认/公式手稿_默认_512.png',
        thumbnail: '/api/cases/demo/assets/证物/默认/公式手稿_默认_256.png',
      },
      figure: {
        detail: '/api/cases/demo/assets/证物/默认/图表资料_默认.png',
        card: '/api/cases/demo/assets/证物/默认/图表资料_默认_512.png',
        thumbnail: '/api/cases/demo/assets/证物/默认/图表资料_默认_256.png',
      },
    },
  },
};

const CHARACTERS: Character[] = [
  { id: 'judge', name: '衡正', title: '审判长', role: 'judge', side: 'center', color: '#7c5cff', poses: ['idle', 'talk', 'thinking', 'shocked'] },
  { id: 'defense', name: '林澈', title: '辩护人', role: 'defense', side: 'left', color: '#3fa7ff', poses: ['idle', 'talk', 'thinking', 'confident', 'shocked', 'desk_slam'] },
  { id: 'prosecutor', name: '秦决', title: '检方', role: 'prosecutor', side: 'right', color: '#ff5b6a', poses: ['idle', 'talk', 'thinking', 'confident', 'shocked', 'angry', 'desk_slam'] },
  { id: 'researcher', name: '沈知行', title: '论文通讯作者', role: 'researcher', side: 'right', color: '#4ecdc4', poses: ['idle', 'talk', 'thinking'] },
];

function evidenceCategoryToGameCategory(category: EvidenceOutput['evidence'][number]['category']): Evidence['category'] {
  return category;
}

function evidenceAssetFor(
  paperId: string,
  generated: EvidenceOutput['evidence'][number],
): Evidence['asset'] {
  const raw = generated.asset;
  if (!raw) return undefined;
  if (raw.type === 'formula') {
    return { type: 'formula', latex: raw.latex };
  }
  if (raw.path) {
    const path = raw.path.startsWith('/') ? raw.path : `/api/papers/${paperId}/assets/${raw.path.replace(/^images\//, 'images/')}`;
    return { type: raw.type, path };
  }
  return undefined;
}

function mapAcquiredStage(
  evidence: EvidenceOutput['evidence'],
  plan: CasePlanOutput,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const stage of plan.stages) {
    for (const evidenceId of stage.evidenceIntroduced) {
      if (!map.has(evidenceId)) map.set(evidenceId, stage.id);
    }
  }
  const firstStage = plan.stages[0]?.id ?? 'stage_1';
  for (const item of evidence) {
    if (!map.has(item.id)) map.set(item.id, firstStage);
  }
  return map;
}

/** 将返修补丁合并到当前 scenes：按 stageId 替换已有 stage；不存在的 stageId 追加到末尾。 */
export function applyScenesRepairPatch(scenes: ScenesOutput, patch: ScenesRepairPatchOutput): ScenesOutput {
  const next = [...scenes.stages];
  for (const change of patch.changes) {
    const index = next.findIndex((stage) => stage.id === change.stageId);
    if (index >= 0) {
      next[index] = change.stage;
    } else {
      next.push(change.stage);
    }
  }
  return { stages: next };
}

export function compileGeneratedCase(input: CompileGeneratedCaseInput): CompileGeneratedCaseResult {
  const { paperId, paper } = input;
  const acquiredMap = mapAcquiredStage(input.evidence.evidence, input.plan);
  const stages = input.scenes.stages as TrialStage[];

  const evidence: Evidence[] = input.evidence.evidence.map((item) => ({
    id: item.id,
    title: item.title,
    category: evidenceCategoryToGameCategory(item.category),
    shortDescription: item.shortDescription.slice(0, 80),
    detail: item.shortDescription.slice(0, 80),
    quote: undefined,
    sourceBlockIds: item.sourceBlockIds,
    sourcePages: item.sourcePages.length > 0 ? item.sourcePages : [1],
    asset: evidenceAssetFor(paperId, item),
    acquiredAtStage: acquiredMap.get(item.id) ?? 'stage_1',
  }));

  const sourceIndex: GameCase['sourceIndex'] = Object.fromEntries(
    paper.blocks.map((block) => [
      block.id,
      {
        blockId: block.id,
        page: block.page,
        type: block.type,
        excerpt: block.content?.slice(0, 300) ?? block.caption ?? block.latex,
      },
    ]),
  );

  const title = paper.metadata.title || 'Generated Paper Case';
  const stageTitles = stages.map((stage) => stage.title).join(' / ');
  const endingSummary = {
    researchQuestion: input.facts.facts.find((f) => f.category === 'research_question')?.statement ?? title,
    theoryMechanism: input.facts.facts.find((f) => f.category === 'mechanism')?.statement ?? '论文对机制进行了分析。',
    method: input.facts.facts.find((f) => f.category === 'method' || f.category === 'formula')?.statement ?? '论文报告了研究方法。',
    coreResults: input.facts.facts.find((f) => f.category === 'result' || f.category === 'figure_result')?.statement ?? '论文报告了核心实证结果。',
    conclusion: input.facts.facts.find((f) => f.category === 'conclusion')?.statement ?? '论文给出了研究结论。',
  };

  const caseData: GameCase = {
    schemaVersion: '1.0',
    metadata: {
      id: paperId,
      title: `生成的案件：${title}`,
      paperTitle: title,
    },
    characters: CHARACTERS,
    evidence,
    stages,
    opening: {
      titleScreen: {
        caseNumber: `CASE ${paperId.slice(0, 4).toUpperCase()}`,
        caseTitle: '生成的案件',
        trialDay: 'Trial Day 1',
        courtName: 'District Academic Court · 学术裁判庭',
      },
      dialogue: [
        { speaker: 'judge', text: `本庭今日审理的论文是：《${title}》。`, camera: 'judge' },
        { speaker: 'judge', text: '检方认为论文的主要结论存在问题，辩护人负责用论文证据回应。', camera: 'judge' },
        { speaker: 'defense', text: '准备就绪，审判长。', camera: 'defense', pose: 'confident' },
        { speaker: 'prosecutor', text: '庭上，我方将逐一提出质疑。', camera: 'prosecution' },
        { speaker: 'judge', text: '那么，审理开始。', camera: 'judge' },
      ],
    },
    ending: {
      dialogue: [
        { speaker: 'judge', text: '本庭认为，检方对论文主要结论的质疑均无法成立。', camera: 'judge' },
        { speaker: 'judge', text: `本次审理涉及：${stageTitles}。`, camera: 'judge' },
        { speaker: 'defense', text: '论文的证据已经说明了一切。', camera: 'defense', pose: 'confident' },
        { speaker: 'prosecutor', text: '……这篇论文比我预想的更难推翻。', camera: 'prosecution', pose: 'thinking' },
      ],
      summary: endingSummary,
    },
    sourceIndex,
    assets: DEMO_ASSETS,
    rules: { credibility: 5 },
    wrongPresent: {
      penalty: 1,
      dialogue: [
        { speaker: 'defense', text: '这份证物说明……', camera: 'defense', pose: 'thinking' },
        { speaker: 'prosecutor', text: '恐怕它与你刚才指出的问题毫无关系。', camera: 'prosecution', pose: 'confident' },
        { speaker: 'judge', text: '辩护人，请重新审视当前证言与证物之间的对应关系。', camera: 'judge' },
      ],
    },
    gameOver: {
      dialogue: [
        { speaker: 'judge', text: '辩护人的信誉已经无法维持本次质证。', camera: 'judge' },
        { speaker: 'judge', text: '本庭允许你整理证物后，从当前质证重新开始。', camera: 'judge' },
      ],
    },
  };

  const validation = evaluateCaseReadiness(caseData);
  return { caseData, validation };
}
