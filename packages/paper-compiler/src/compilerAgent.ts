import {
  buildCasePlanPrompt,
  buildClaimGraphPrompt,
  buildEvidencePrompt,
  buildFactExtractionPrompt,
  buildPuzzlePrompt,
  buildScenesPrompt,
  buildScenesRepairPrompt,
  buildStageScenePrompt,
  type CaseValidationRepairReport,
} from './prompts.js';
import type { CompilerAgent, CompilerRequest, CompilerResponse, CompilerStep } from './protocol.js';
import type { LLMProvider } from './provider.js';
import type {
  CasePlanOutput,
  ClaimsOutput,
  EvidenceOutput,
  FactsOutput,
  PuzzlesOutput,
  ScenesOutput,
} from './schemas.js';
import { ClaimsOutputSchema, FactsOutputSchema } from './schemas.js';

export interface StructuredCompilerAgentOptions {
  model?: string;
  temperature?: number;
  /** 按步骤指定模型，例如纯文本步骤使用 deepseek-chat，视觉步骤使用 vision 模型。 */
  stepModels?: Partial<Record<CompilerStep, string>>;
  /** 按步骤指定超时，例如 scenes.write 可以单独放大。 */
  stepTimeouts?: Partial<Record<CompilerStep, number>>;
}

export class StructuredCompilerAgent implements CompilerAgent {
  constructor(
    private readonly provider: LLMProvider,
    private readonly options: StructuredCompilerAgentOptions = {},
  ) {}

  async run<T>(request: CompilerRequest<T>): Promise<CompilerResponse<T>> {
    const prompt = this.promptFor(request);
    const model = this.options.stepModels?.[request.step] ?? this.options.model;
    const startProgress = this.startProgressForStep(request.step);
    request.onProgress?.({
      step: request.step,
      message: `开始：${this.labelForStep(request.step)}`,
      progress: startProgress,
    });

    const output = await this.provider.generateStructured<T>({
      schema: request.schema,
      step: request.step,
      taskId: request.taskId,
      systemPrompt: prompt.system,
      userPrompt: prompt.user,
      model,
      temperature: this.options.temperature ?? 0.2,
      responseFormat: 'json_object',
      timeoutMs: this.options.stepTimeouts?.[request.step],
      maxTotalTimeoutMs: this.options.stepTimeouts?.[request.step]
        ? (this.options.stepTimeouts?.[request.step] ?? 0) * 4
        : undefined,
      onProgress: request.onProgress,
    });

    request.onProgress?.({
      step: request.step,
      message: `完成：${this.labelForStep(request.step)}`,
      progress: this.endProgressForStep(request.step),
    });

    return {
      step: request.step,
      output,
      model: model ?? process.env.LLM_MODEL ?? process.env.DSH_MODEL ?? 'structured-agent-default',
      promptVersion: request.promptVersion,
      timestamp: new Date().toISOString(),
      inputHash: request.inputHash,
    };
  }

  private labelForStep(step: CompilerStep): string {
    switch (step) {
      case 'facts.extract': return '抽取论文事实';
      case 'claims.graph.build': return '构建论证图';
      case 'evidence.build': return '制作法庭证物';
      case 'case.plan': return '规划案件结构';
      case 'puzzles.design': return '设计质证矛盾';
      case 'scenes.write': return '撰写法庭剧情';
      case 'scenes.stage.write': return '逐庭撰写法庭剧情';
      case 'scenes.repair': return '返修法庭剧情';
      default: return step;
    }
  }

  private startProgressForStep(_step: CompilerStep): number {
    // Agent 报告的是当前阶段内部进度 0-100，后端再换算到全部阶段。
    return 0;
  }

  private endProgressForStep(_step: CompilerStep): number {
    // 当前阶段完成 = 100（阶段内相对进度）。
    return 100;
  }

  private promptFor<T>(request: CompilerRequest<T>): { system: string; user: string } {
    switch (request.step) {
      case 'facts.extract':
        return buildFactExtractionPrompt(request.document);
      case 'claims.graph.build': {
        const facts = (request.context.facts as FactsOutput).facts;
        return buildClaimGraphPrompt(facts);
      }
      case 'evidence.build':
        return buildEvidencePrompt(
          request.context.facts,
          request.context.claims,
          request.document,
        );
      case 'case.plan':
        return buildCasePlanPrompt(
          request.context.facts,
          request.context.claims,
          request.context.evidence,
        );
      case 'puzzles.design':
        return buildPuzzlePrompt(
          request.context.plan,
          request.context.facts,
          request.context.evidence,
        );
      case 'scenes.write':
        return buildScenesPrompt(
          request.context.plan,
          request.context.puzzles,
          request.context.evidence,
          request.context.facts,
        );
      case 'scenes.stage.write':
        return buildStageScenePrompt(
          request.context.plan as CasePlanOutput,
          request.context.puzzles as PuzzlesOutput,
          request.context.evidence as EvidenceOutput,
          request.context.facts as FactsOutput,
          String(request.context.stageId),
        );
      case 'scenes.repair':
        return buildScenesRepairPrompt(
          request.context.plan as CasePlanOutput,
          request.context.puzzles as PuzzlesOutput,
          request.context.evidence as EvidenceOutput,
          request.context.facts as FactsOutput,
          request.context.scenes as ScenesOutput,
          request.context.validation as CaseValidationRepairReport,
        );
      default:
        throw new Error(`Compiler prompt for step ${request.step} is not implemented yet`);
    }
  }
}
