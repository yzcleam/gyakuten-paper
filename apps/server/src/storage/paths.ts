import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(moduleDir, '..', '..', '..', '..');

export const DATA_DIR = path.resolve(
  PROJECT_ROOT,
  process.env.PAPER_COURT_DATA_DIR ?? 'data',
);
export const CASES_DIR = path.join(DATA_DIR, 'cases');
export const PROGRESS_DIR = path.join(DATA_DIR, 'progress');
export const PAPERS_DIR = path.join(CASES_DIR);

export function ensureDataDirs(): void {
  fs.mkdirSync(PROGRESS_DIR, { recursive: true });
  fs.mkdirSync(CASES_DIR, { recursive: true });
}

export function safeCaseId(caseId: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(caseId);
}

export function caseDir(caseId: string): string {
  return path.join(CASES_DIR, caseId);
}

export function caseFile(caseId: string): string {
  return path.join(caseDir(caseId), 'case.json');
}

export function assetFile(caseId: string, assetName: string): string {
  const rootPath = path.join(caseDir(caseId), 'assets');
  const normalized = path.normalize(assetName).replace(/^([/\\]+)/, '');
  const filePath = path.join(rootPath, normalized);
  if (!filePath.startsWith(rootPath + path.sep) && filePath !== rootPath) {
    throw new Error('Invalid asset path');
  }
  return filePath;
}

export function progressFile(caseId: string): string {
  return path.join(PROGRESS_DIR, `${caseId}.json`);
}


export function paperDir(paperId: string): string {
  return path.join(PAPERS_DIR, paperId);
}

export function paperUploadFile(paperId: string): string {
  return path.join(paperDir(paperId), 'original.pdf');
}

export function paperMineruDir(paperId: string): string {
  return path.join(paperDir(paperId), 'mineru');
}

export function paperNormalizedFile(paperId: string): string {
  return path.join(paperDir(paperId), 'normalized', 'paper.json');
}

export function paperGenerationDir(paperId: string): string {
  return path.join(paperDir(paperId), 'generation');
}

export function paperGenerationFile(paperId: string, artifact: string): string {
  return path.join(paperGenerationDir(paperId), `${artifact}.json`);
}

export function paperAssetsDir(paperId: string): string {
  return path.join(paperDir(paperId), 'assets');
}

export function paperAssetFile(paperId: string, assetName: string): string {
  const rootPath = paperAssetsDir(paperId);
  const normalized = path.normalize(assetName).replace(/^([/\\]+)/, '');
  const filePath = path.join(rootPath, normalized);
  if (!filePath.startsWith(rootPath + path.sep) && filePath !== rootPath) {
    throw new Error('Invalid paper asset path');
  }
  return filePath;
}

export function ensurePaperDirs(paperId: string): void {
  fs.mkdirSync(paperDir(paperId), { recursive: true });
  fs.mkdirSync(paperMineruDir(paperId), { recursive: true });
  fs.mkdirSync(path.join(paperDir(paperId), 'normalized'), { recursive: true });
  fs.mkdirSync(paperGenerationDir(paperId), { recursive: true });
  fs.mkdirSync(paperAssetsDir(paperId), { recursive: true });
}
