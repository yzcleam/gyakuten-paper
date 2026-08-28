import fs from 'node:fs';
import { evaluateCaseReadiness, parseGameCase, type GameCase } from '@paper-court/case-schema';
import { CASES_DIR, caseFile } from './paths.js';
import path from 'node:path';

export interface LoadedCase {
  caseData: GameCase;
  validation: ReturnType<typeof evaluateCaseReadiness>;
}

export function loadCase(caseId: string): GameCase {
  if (!fs.existsSync(caseFile(caseId))) {
    throw new Error(`Case ${caseId} not found`);
  }
  return parseGameCase(JSON.parse(fs.readFileSync(caseFile(caseId), 'utf8')));
}

export function loadCaseWithValidation(caseId: string): LoadedCase {
  const raw = fs.readFileSync(caseFile(caseId), 'utf8');
  const result = evaluateCaseReadiness(JSON.parse(raw));
  if (!result.caseData) {
    throw new Error(`Case ${caseId} failed structural validation`);
  }
  return { caseData: result.caseData, validation: result };
}

export interface CaseSummary {
  id: string;
  title: string;
  paperTitle: string;
}

export function listCaseIds(): string[] {
  return listCaseSummaries().map((item) => item.id);
}

export function listCaseSummaries(): CaseSummary[] {
  const summaries: CaseSummary[] = [];
  if (fs.existsSync(caseFile('demo'))) {
    const demo = JSON.parse(fs.readFileSync(caseFile('demo'), 'utf8')) as { metadata?: { id?: string; title?: string; paperTitle?: string } };
    summaries.push({
      id: demo.metadata?.id ?? 'demo',
      title: demo.metadata?.title ?? '演示案件',
      paperTitle: demo.metadata?.paperTitle ?? '',
    });
  }

  for (const dir of fs.readdirSync(CASES_DIR, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name === 'demo') continue;
    const file = path.join(dir.name, 'case.json');
    const full = path.join(CASES_DIR, file);
    if (!fs.existsSync(full)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(full, 'utf8')) as { metadata?: { id?: string; title?: string; paperTitle?: string } };
      summaries.push({
        id: raw.metadata?.id ?? dir.name,
        title: raw.metadata?.title ?? '生成案件',
        paperTitle: raw.metadata?.paperTitle ?? '',
      });
    } catch {
      // ignore invalid generated case
    }
  }
  return summaries.sort((a, b) => a.id.localeCompare(b.id));
}
