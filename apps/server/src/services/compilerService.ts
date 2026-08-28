import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PaperDocument } from '@paper-court/paper-schema';
import {
  CasePlanOutputSchema,
  ClaimsOutputSchema,
  DshProvider,
  EvidenceOutputSchema,
  FactsOutputSchema,
  MockCompilerProvider,
  OpenAICompatibleProvider,
  PROMPT_VERSIONS,
  PuzzlesOutputSchema,
  ScenesRepairPatchSchema,
  StageSceneOutputSchema,
  applyScenesRepairPatch,
  compileGeneratedCase,
  StructuredCompilerAgent,
  type CompilerAgent,
  type CasePlanOutput,
  type EvidenceOutput,
  type FactsOutput,
  type LLMProvider,
  type PuzzlesOutput,
  type ScenesOutput,
  type ScenesRepairPatchOutput,
} from '@paper-court/paper-compiler';
import type { JobStore } from '../storage/jobStore.js';
import { caseFile, paperGenerationDir, paperGenerationFile } from '../storage/paths.js';
import { loadNormalizedPaper, sha256File } from './paperService.js';

const STEP_RANGES: Record<string, [number, number]> = {
  'facts.extract': [10, 20],
  'claims.graph.build': [22, 32],
  'evidence.build': [35, 48],
  'case.plan': [50, 63],
  'puzzles.design': [65, 76],
  'scenes.write': [78, 90],
  'scenes.stage.write': [78, 90],
  'compiling.case': [90, 95],
  'scenes.repair': [95, 100],
};

function makeValidationJson(compiled: ReturnType<typeof compileGeneratedCase>) {
  return {
    status: compiled.validation.evaluation?.status ?? 'BUILD_FAILED',
    quality: compiled.validation.evaluation?.quality,
    errorCount: compiled.validation.evaluation?.errorCount,
    warningCount: compiled.validation.evaluation?.warningCount,
    issues: compiled.validation.report.issues,
    thresholds: compiled.validation.evaluation?.thresholds,
  };
}

function validationStageIds(validationJson: { issues?: Array<{ message?: string }> }): string[] {
  const ids = new Set<string>();
  for (const issue of validationJson.issues ?? []) {
    const matches = (issue.message ?? '').matchAll(/Stage\s+(stage_[A-Za-z0-9_]+)/g);
    for (const match of matches) ids.add(match[1]!);
  }
  return [...ids];
}

function patchCoversStages(patch: { changes?: Array<{ stageId?: string }> }, stageIds: string[]): boolean {
  const patched = new Set((patch.changes ?? []).map((change) => change.stageId).filter((id): id is string => Boolean(id)));
  return stageIds.every((id) => patched.has(id));
}

async function readGenerationArtifact<T>(
  paperId: string,
  artifact: string,
  schema: { parse: (value: unknown) => T },
): Promise<T> {
  const raw = JSON.parse(await fs.readFile(paperGenerationFile(paperId, artifact), 'utf8'));
  return schema.parse(raw);
}

async function readGenerationArtifactRaw(paperId: string, artifact: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(paperGenerationFile(paperId, artifact), 'utf8'));
}

function createCompilerProvider(): LLMProvider {
  if (process.env.LLM_MOCK === '1' || (!process.env.LLM_API_KEY && !process.env.DSH_API_KEY)) {
    return new MockCompilerProvider();
  }
  if (process.env.DSH_API_KEY || process.env.LLM_PROVIDER === 'dsh') {
    return new DshProvider();
  }
  return new OpenAICompatibleProvider();
}

export function createCompilerAgent(): CompilerAgent {
  const mockMode = process.env.LLM_MOCK === '1' || (!process.env.LLM_API_KEY && !process.env.DSH_API_KEY);
  const configuredModel = process.env.LLM_MODEL ?? process.env.DSH_MODEL;
  // 纯文本编译步骤默认使用 DSH_TEXT_MODEL；如果用户显式使用 vision 模型且未配置文本模型，自动回退到 deepseek-chat。
  const textModel =
    process.env.DSH_TEXT_MODEL ??
    (configuredModel?.includes('vision') ? 'deepseek-chat' : configuredModel);
  const stepModels = mockMode
    ? undefined
    : {
        'facts.extract': textModel,
        'claims.graph.build': textModel,
        'evidence.build': textModel,
        'case.plan': textModel,
        'puzzles.design': textModel,
        'scenes.write': textModel,
        'scenes.stage.write': textModel,
        'scenes.repair': textModel,
      } as const;

  return new StructuredCompilerAgent(createCompilerProvider(), {
    model: mockMode ? 'mock-compiler-provider' : textModel,
    stepModels,
    stepTimeouts: {
      // 法庭剧情生成通常最长，单独增大超时，避免 vision/长剧情中途被 abort。
      'scenes.write': Number(process.env.SCENES_TIMEOUT_MS ?? 600_000),
      'scenes.stage.write': Number(process.env.SCENES_STAGE_TIMEOUT_MS ?? process.env.SCENES_TIMEOUT_MS ?? 600_000),
      'scenes.repair': Number(process.env.SCENES_TIMEOUT_MS ?? 600_000),
    },
    temperature: Number(process.env.LLM_TEMPERATURE ?? 0.2),
  });
}

interface GenerateScenesByStageInput {
  agent: CompilerAgent;
  taskId: string;
  paperId: string;
  inputHash: string;
  paper: PaperDocument;
  plan: CasePlanOutput;
  puzzles: PuzzlesOutput;
  evidence: EvidenceOutput;
  facts: FactsOutput;
  onProgress?: (event: { step?: string; message?: string; progress?: number; heartbeat?: boolean }) => void;
  onCheckpoint?: (response: { promptVersion: string; model: string; timestamp: string; output: ScenesOutput }) => Promise<void>;
}

/** 每次只让模型生成一个 Stage，成功后立即合并并持久化已完成的部分。 */
export async function generateScenesByStage(input: GenerateScenesByStageInput) {
  const stages: ScenesOutput['stages'] = [];
  let model = 'structured-agent-default';
  let timestamp = new Date().toISOString();
  const total = input.plan.stages.length;

  for (let index = 0; index < total; index += 1) {
    const plannedStage = input.plan.stages[index]!;
    const expectedNextStageId = input.plan.stages[index + 1]?.id;
    const stageSchema = StageSceneOutputSchema.superRefine((value, context) => {
      if (value.stage.id !== plannedStage.id) {
        context.addIssue({
          code: 'custom',
          path: ['stage', 'id'],
          message: `Stage ID 必须是 ${plannedStage.id}`,
        });
      }
      if (value.stage.resolution.nextStageId !== expectedNextStageId) {
        context.addIssue({
          code: 'custom',
          path: ['stage', 'resolution', 'nextStageId'],
          message: expectedNextStageId
            ? `nextStageId 必须是 ${expectedNextStageId}`
            : '最后一个 Stage 必须省略 nextStageId',
        });
      }
    });
    input.onProgress?.({
      step: 'scenes.write',
      message: `开始生成 Stage ${index + 1}/${total}：${plannedStage.id}`,
      progress: Math.round((index / total) * 100),
    });
    const response = await input.agent.run({
      step: 'scenes.stage.write',
      taskId: input.taskId,
      paperId: input.paperId,
      inputHash: input.inputHash,
      promptVersion: PROMPT_VERSIONS.scenes,
      document: input.paper,
      context: {
        plan: input.plan,
        puzzles: input.puzzles,
        evidence: input.evidence,
        facts: input.facts,
        stageId: plannedStage.id,
      },
      schema: stageSchema,
      onProgress: (event) => input.onProgress?.({
        ...event,
        step: 'scenes.write',
        message: `[Stage ${index + 1}/${total} ${plannedStage.id}] ${event.message}`,
        ...(event.progress === undefined
          ? {}
          : { progress: ((index + Math.max(0, Math.min(100, event.progress)) / 100) / total) * 100 }),
      }),
    });
    if (response.output.stage.id !== plannedStage.id) {
      throw new Error(`Stage 生成结果 ID 不匹配：期望 ${plannedStage.id}，实际 ${response.output.stage.id}`);
    }
    if (response.output.stage.resolution.nextStageId !== expectedNextStageId) {
      throw new Error(
        `Stage ${plannedStage.id} 的 nextStageId 不匹配：期望 ${expectedNextStageId ?? '省略'}，实际 ${response.output.stage.resolution.nextStageId ?? '省略'}`,
      );
    }
    stages.push(response.output.stage);
    model = response.model;
    timestamp = response.timestamp;
    const checkpoint = {
      promptVersion: PROMPT_VERSIONS.scenes,
      model,
      timestamp,
      output: { stages: [...stages] },
    };
    await input.onCheckpoint?.(checkpoint);
    input.onProgress?.({
      step: 'scenes.write',
      message: `完成 Stage ${index + 1}/${total}：${plannedStage.id}`,
      progress: Math.round(((index + 1) / total) * 100),
    });
  }

  return {
    step: 'scenes.write' as const,
    promptVersion: PROMPT_VERSIONS.scenes,
    model,
    timestamp,
    inputHash: input.inputHash,
    output: { stages },
  };
}

export async function runPhase4Foundation(
  paperId: string,
  paper: PaperDocument,
  store: JobStore,
  jobId: string,
): Promise<void> {
  const agent = createCompilerAgent();
  const taskId = jobId;
  const inputHash = sha256ForObject(paper);
  const progressLog: string[] = [];
  const reportProgress = (event: { step?: string; message?: string; progress?: number; heartbeat?: boolean }) => {
    const range = event.step ? STEP_RANGES[event.step] : undefined;
    const overallProgress =
      range && event.progress !== undefined
        ? Math.round(range[0] + ((range[1] - range[0]) * Math.max(0, Math.min(100, event.progress))) / 100)
        : event.progress;
    if (event.message && !event.heartbeat) {
      progressLog.push(event.message);
    }
    store.updateJob(jobId, {
      message: event.message ?? null,
      ...(overallProgress !== undefined ? { progress: overallProgress } : {}),
      heartbeatAt: new Date().toISOString(),
      log: progressLog,
    });
  };

  const write = async (artifact: string, response: { promptVersion: string; model: string; timestamp: string; output: unknown }) => {
    await fs.mkdir(paperGenerationDir(paperId), { recursive: true });
    await fs.writeFile(
      paperGenerationFile(paperId, artifact),
      JSON.stringify(
        { promptVersion: response.promptVersion, model: response.model, timestamp: response.timestamp, ...(response.output as Record<string, unknown>) },
        null,
        2,
      ),
      'utf8',
    );
  };

  try {
    store.updateJob(jobId, { status: 'RUNNING', step: 'EXTRACTING_FACTS', startedAt: new Date().toISOString(), inputHash });
    store.updatePaperStatus(paperId, 'EXTRACTING_FACTS');

    const facts = await agent.run({
      step: 'facts.extract',
      taskId,
      paperId,
      inputHash,
      promptVersion: PROMPT_VERSIONS.facts,
      document: paper,
      context: {},
      schema: FactsOutputSchema,
      onProgress: reportProgress,
    });
    await write('facts', facts);

    store.updateJob(jobId, { step: 'BUILDING_CLAIMS' });
    const claims = await agent.run({
      step: 'claims.graph.build',
      taskId,
      paperId,
      inputHash,
      promptVersion: PROMPT_VERSIONS.claims,
      document: paper,
      context: { facts: facts.output },
      schema: ClaimsOutputSchema,
      onProgress: reportProgress,
    });
    await write('claims', claims);
    store.updatePaperStatus(paperId, 'CLAIMS_BUILT');

    store.updateJob(jobId, { step: 'BUILDING_EVIDENCE' });
    const evidence = await agent.run({
      step: 'evidence.build',
      taskId,
      paperId,
      inputHash,
      promptVersion: PROMPT_VERSIONS.evidence,
      document: paper,
      context: { facts: facts.output, claims: claims.output },
      schema: EvidenceOutputSchema,
      onProgress: reportProgress,
    });
    await write('evidence', evidence);
    store.updatePaperStatus(paperId, 'BUILDING_EVIDENCE');

    store.updateJob(jobId, { step: 'PLANNING_CASE' });
    const plan = await agent.run({
      step: 'case.plan',
      taskId,
      paperId,
      inputHash,
      promptVersion: PROMPT_VERSIONS.plan,
      document: paper,
      context: { facts: facts.output, claims: claims.output, evidence: evidence.output },
      schema: CasePlanOutputSchema,
      onProgress: reportProgress,
    });
    await write('plan', plan);
    store.updatePaperStatus(paperId, 'PLANNING_CASE');

    store.updateJob(jobId, { step: 'DESIGNING_PUZZLES' });
    const puzzles = await agent.run({
      step: 'puzzles.design',
      taskId,
      paperId,
      inputHash,
      promptVersion: PROMPT_VERSIONS.puzzles,
      document: paper,
      context: { plan: plan.output, facts: facts.output, evidence: evidence.output },
      schema: PuzzlesOutputSchema,
      onProgress: reportProgress,
    });
    await write('puzzles', puzzles);
    store.updatePaperStatus(paperId, 'DESIGNING_PUZZLES');

    store.updateJob(jobId, { step: 'WRITING_SCENES' });
    const scenes = await generateScenesByStage({
      agent,
      taskId,
      paperId,
      inputHash,
      paper,
      plan: plan.output,
      puzzles: puzzles.output,
      evidence: evidence.output,
      facts: facts.output,
      onProgress: reportProgress,
      onCheckpoint: (checkpoint) => write('scenes', checkpoint),
    });

    store.updateJob(jobId, { step: 'COMPILING_CASE' });

    let scenesOutput = scenes.output;
    let compiled = compileGeneratedCase({
      paperId,
      paper,
      facts: facts.output,
      evidence: evidence.output,
      plan: plan.output,
      scenes: scenesOutput,
    });

    let validationJson = makeValidationJson(compiled);
    await fs.mkdir(paperGenerationDir(paperId), { recursive: true });
    await fs.writeFile(paperGenerationFile(paperId, 'validation'), JSON.stringify(validationJson, null, 2), 'utf8');

    // Case Compiler 校验不通过时，进入返修阶段：把校验错误反馈给 Agent，只修复 scenes。
    const maxRepairRounds = Math.max(
      Number(process.env.CASE_REPAIR_MAX_ROUNDS ?? 2),
      validationStageIds(validationJson).length + 1,
    );
    for (let round = 0; round < maxRepairRounds; round += 1) {
      if (compiled.validation.evaluation?.status === 'READY') break;

      store.updateJob(jobId, { step: 'SCENES_REPAIR' });
      store.updatePaperStatus(paperId, 'WRITING_SCENES');

      const repaired = await agent.run({
        step: 'scenes.repair',
        taskId,
        paperId,
        inputHash,
        promptVersion: PROMPT_VERSIONS.scenesRepair,
        document: paper,
        context: {
          plan: plan.output,
          puzzles: puzzles.output,
          evidence: evidence.output,
          facts: facts.output,
          scenes: scenesOutput,
          validation: validationJson,
        },
        schema: ScenesRepairPatchSchema,
        onProgress: reportProgress,
      });
      const patchOutput = repaired.output as ScenesRepairPatchOutput;
      scenesOutput = applyScenesRepairPatch(scenesOutput, patchOutput);
      const failingStages = validationStageIds(validationJson);
      if (!patchCoversStages(patchOutput, failingStages)) {
        reportProgress({ step: 'scenes.repair', message: `补丁未覆盖全部失败阶段（${failingStages.join(', ')}），将合并当前补丁并继续返修。` });
      }
      await write('scenes', {
        promptVersion: repaired.promptVersion,
        model: repaired.model,
        timestamp: repaired.timestamp,
        output: scenesOutput,
      });

      compiled = compileGeneratedCase({
        paperId,
        paper,
        facts: facts.output,
        evidence: evidence.output,
        plan: plan.output,
        scenes: scenesOutput,
      });
      validationJson = makeValidationJson(compiled);
      await fs.writeFile(paperGenerationFile(paperId, 'validation'), JSON.stringify(validationJson, null, 2), 'utf8');
    }

    const ready = compiled.validation.evaluation?.status === 'READY';
    if (ready) {
      await fs.mkdir(path.dirname(caseFile(paperId)), { recursive: true });
      await fs.writeFile(caseFile(paperId), JSON.stringify(compiled.caseData, null, 2), 'utf8');
    }

    store.updateJob(jobId, {
      status: 'SUCCESS',
      step: 'COMPILING_CASE',
      finishedAt: new Date().toISOString(),
      outputPath: ready ? caseFile(paperId) : paperGenerationFile(paperId, 'validation'),
    });
    store.updatePaperStatus(paperId, ready ? 'READY' : 'BUILD_FAILED');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    store.updateJob(jobId, { status: 'FAILED', step: store.getJob(jobId)?.step ?? 'EXTRACTING_FACTS', finishedAt: new Date().toISOString(), error: message });
    store.updatePaperStatus(paperId, 'FAILED', message);
  }
}

/**
 * 只对已经生成完成的案件进行返修：复用 facts/evidence/plan/puzzles/scenes 等 generation artifacts，
 * 不再重新跑 MinerU 或前面的编译步骤。
 */
export async function runCaseRepair(
  paperId: string,
  store: JobStore,
  jobId: string,
): Promise<void> {
  const agent = createCompilerAgent();
  const taskId = jobId;
  try {
    const paper = await loadNormalizedPaper(paperId);
    const facts = await readGenerationArtifact(paperId, 'facts', FactsOutputSchema);
    const evidence = await readGenerationArtifact(paperId, 'evidence', EvidenceOutputSchema);
    const plan = await readGenerationArtifact(paperId, 'plan', CasePlanOutputSchema);
    const puzzles = await readGenerationArtifact(paperId, 'puzzles', PuzzlesOutputSchema);
    // 旧 scenes 可能不符合当前 schema（例如旧案件只有 1 条证言）；返修阶段允许读取并继续修正。
    const scenes = await readGenerationArtifactRaw(paperId, 'scenes') as ScenesOutput;
    const inputHash = sha256ForObject(paper);
    const progressLog: string[] = [];
    const reportProgress = (event: { step?: string; message?: string; progress?: number; heartbeat?: boolean }) => {
      const range = event.step ? STEP_RANGES[event.step] : undefined;
      const overallProgress =
        range && event.progress !== undefined
          ? Math.round(range[0] + ((range[1] - range[0]) * Math.max(0, Math.min(100, event.progress))) / 100)
          : event.progress;
      if (event.message && !event.heartbeat) {
        progressLog.push(event.message);
      }
      store.updateJob(jobId, {
        message: event.message ?? null,
        ...(overallProgress !== undefined ? { progress: overallProgress } : {}),
        heartbeatAt: new Date().toISOString(),
        log: progressLog,
      });
    };

    store.updateJob(jobId, { status: 'RUNNING', step: 'SCENES_REPAIR', startedAt: new Date().toISOString(), inputHash });
    store.updatePaperStatus(paperId, 'WRITING_SCENES');

    let scenesOutput = scenes;
    let compiled = compileGeneratedCase({
      paperId,
      paper,
      facts,
      evidence,
      plan,
      scenes: scenesOutput,
    });
    let validationJson = makeValidationJson(compiled);
    await fs.mkdir(paperGenerationDir(paperId), { recursive: true });
    await fs.writeFile(paperGenerationFile(paperId, 'validation'), JSON.stringify(validationJson, null, 2), 'utf8');

    const maxRepairRounds = Math.max(
      Number(process.env.CASE_REPAIR_MAX_ROUNDS ?? 2),
      validationStageIds(validationJson).length + 1,
    );
    for (let round = 0; round < maxRepairRounds; round += 1) {
      if (compiled.validation.evaluation?.status === 'READY') break;

      const repaired = await agent.run({
        step: 'scenes.repair',
        taskId,
        paperId,
        inputHash,
        promptVersion: PROMPT_VERSIONS.scenesRepair,
        document: paper,
        context: {
          plan,
          puzzles,
          evidence,
          facts,
          scenes: scenesOutput,
          validation: validationJson,
        },
        schema: ScenesRepairPatchSchema,
        onProgress: reportProgress,
      });
      const patchOutput = repaired.output as ScenesRepairPatchOutput;
      scenesOutput = applyScenesRepairPatch(scenesOutput, patchOutput);
      const failingStages = validationStageIds(validationJson);
      if (!patchCoversStages(patchOutput, failingStages)) {
        reportProgress({ step: 'scenes.repair', message: `补丁未覆盖全部失败阶段（${failingStages.join(', ')}），将合并当前补丁并继续返修。` });
      }
      await fs.writeFile(
        paperGenerationFile(paperId, 'scenes'),
        JSON.stringify({ promptVersion: repaired.promptVersion, model: repaired.model, timestamp: repaired.timestamp, ...(scenesOutput as Record<string, unknown>) }, null, 2),
        'utf8',
      );

      compiled = compileGeneratedCase({
        paperId,
        paper,
        facts,
        evidence,
        plan,
        scenes: scenesOutput,
      });
      validationJson = makeValidationJson(compiled);
      await fs.writeFile(paperGenerationFile(paperId, 'validation'), JSON.stringify(validationJson, null, 2), 'utf8');
    }

    const ready = compiled.validation.evaluation?.status === 'READY';
    if (ready) {
      await fs.mkdir(path.dirname(caseFile(paperId)), { recursive: true });
      await fs.writeFile(caseFile(paperId), JSON.stringify(compiled.caseData, null, 2), 'utf8');
    }

    store.updateJob(jobId, {
      status: 'SUCCESS',
      step: 'SCENES_REPAIR',
      finishedAt: new Date().toISOString(),
      outputPath: ready ? caseFile(paperId) : paperGenerationFile(paperId, 'validation'),
    });
    store.updatePaperStatus(paperId, ready ? 'READY' : 'BUILD_FAILED');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    store.updateJob(jobId, { status: 'FAILED', step: store.getJob(jobId)?.step ?? 'SCENES_REPAIR', finishedAt: new Date().toISOString(), error: message });
    store.updatePaperStatus(paperId, 'FAILED', message);
  }
}

/**
 * 基于现有 facts/evidence/plan/puzzles，使用最新 scenes.write Prompt 重新生成法庭剧情。
 * 生成后仍会跑 Case Compiler；若校验不过，继续走 scenes.repair 返修。
 */
export async function runScenesRegeneration(
  paperId: string,
  store: JobStore,
  jobId: string,
): Promise<void> {
  const agent = createCompilerAgent();
  const taskId = jobId;
  try {
    const paper = await loadNormalizedPaper(paperId);
    const facts = await readGenerationArtifact(paperId, 'facts', FactsOutputSchema);
    const evidence = await readGenerationArtifact(paperId, 'evidence', EvidenceOutputSchema);
    const plan = await readGenerationArtifact(paperId, 'plan', CasePlanOutputSchema);
    const puzzles = await readGenerationArtifact(paperId, 'puzzles', PuzzlesOutputSchema);
    const inputHash = sha256ForObject(paper);
    const progressLog: string[] = [];
    const reportProgress = (event: { step?: string; message?: string; progress?: number; heartbeat?: boolean }) => {
      const range = event.step ? STEP_RANGES[event.step] : undefined;
      const overallProgress =
        range && event.progress !== undefined
          ? Math.round(range[0] + ((range[1] - range[0]) * Math.max(0, Math.min(100, event.progress))) / 100)
          : event.progress;
      if (event.message && !event.heartbeat) {
        progressLog.push(event.message);
      }
      store.updateJob(jobId, {
        message: event.message ?? null,
        ...(overallProgress !== undefined ? { progress: overallProgress } : {}),
        heartbeatAt: new Date().toISOString(),
        log: progressLog,
      });
    };
    const writeScenes = async (response: { promptVersion: string; model: string; timestamp: string; output: unknown }) => {
      await fs.writeFile(
        paperGenerationFile(paperId, 'scenes'),
        JSON.stringify({ promptVersion: response.promptVersion, model: response.model, timestamp: response.timestamp, ...(response.output as Record<string, unknown>) }, null, 2),
        'utf8',
      );
    };

    store.updateJob(jobId, { status: 'RUNNING', step: 'WRITING_SCENES', startedAt: new Date().toISOString(), inputHash });
    store.updatePaperStatus(paperId, 'WRITING_SCENES');

    const scenes = await generateScenesByStage({
      agent,
      taskId,
      paperId,
      inputHash,
      paper,
      plan,
      puzzles,
      evidence,
      facts,
      onProgress: reportProgress,
      onCheckpoint: writeScenes,
    });

    let scenesOutput = scenes.output;
    let compiled = compileGeneratedCase({ paperId, paper, facts, evidence, plan, scenes: scenesOutput });
    let validationJson = makeValidationJson(compiled);
    await fs.mkdir(paperGenerationDir(paperId), { recursive: true });
    await fs.writeFile(paperGenerationFile(paperId, 'validation'), JSON.stringify(validationJson, null, 2), 'utf8');

    const maxRepairRounds = Math.max(
      Number(process.env.CASE_REPAIR_MAX_ROUNDS ?? 2),
      validationStageIds(validationJson).length + 1,
    );
    for (let round = 0; round < maxRepairRounds; round += 1) {
      if (compiled.validation.evaluation?.status === 'READY') break;
      store.updateJob(jobId, { step: 'SCENES_REPAIR' });
      const repaired = await agent.run({
        step: 'scenes.repair',
        taskId,
        paperId,
        inputHash,
        promptVersion: PROMPT_VERSIONS.scenesRepair,
        document: paper,
        context: { plan, puzzles, evidence, facts, scenes: scenesOutput, validation: validationJson },
        schema: ScenesRepairPatchSchema,
        onProgress: reportProgress,
      });
      const patchOutput = repaired.output as ScenesRepairPatchOutput;
      scenesOutput = applyScenesRepairPatch(scenesOutput, patchOutput);
      const failingStages = validationStageIds(validationJson);
      if (!patchCoversStages(patchOutput, failingStages)) {
        reportProgress({ step: 'scenes.repair', message: `补丁未覆盖全部失败阶段（${failingStages.join(', ')}），将合并当前补丁并继续返修。` });
      }
      await writeScenes({ promptVersion: repaired.promptVersion, model: repaired.model, timestamp: repaired.timestamp, output: scenesOutput });
      compiled = compileGeneratedCase({ paperId, paper, facts, evidence, plan, scenes: scenesOutput });
      validationJson = makeValidationJson(compiled);
      await fs.writeFile(paperGenerationFile(paperId, 'validation'), JSON.stringify(validationJson, null, 2), 'utf8');
    }

    const ready = compiled.validation.evaluation?.status === 'READY';
    if (ready) {
      await fs.mkdir(path.dirname(caseFile(paperId)), { recursive: true });
      await fs.writeFile(caseFile(paperId), JSON.stringify(compiled.caseData, null, 2), 'utf8');
    }

    store.updateJob(jobId, {
      status: 'SUCCESS',
      step: ready ? 'WRITING_SCENES' : 'SCENES_REPAIR',
      finishedAt: new Date().toISOString(),
      outputPath: ready ? caseFile(paperId) : paperGenerationFile(paperId, 'validation'),
    });
    store.updatePaperStatus(paperId, ready ? 'READY' : 'BUILD_FAILED');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    store.updateJob(jobId, { status: 'FAILED', step: store.getJob(jobId)?.step ?? 'WRITING_SCENES', finishedAt: new Date().toISOString(), error: message });
    store.updatePaperStatus(paperId, 'FAILED', message);
  }
}


function sha256ForObject(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
