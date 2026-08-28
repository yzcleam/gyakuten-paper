import { parseGameCase, type GameCase } from '@paper-court/case-schema';

export interface CaseSummary {
  id: string;
  title: string;
  paperTitle: string;
}

export async function loadCase(caseId: string): Promise<GameCase> {
  const response = await fetch(`/api/cases/${caseId}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Failed to load case ${caseId}: HTTP ${response.status}`);
  }
  return parseGameCase(await response.json());
}

export async function loadCaseList(): Promise<CaseSummary[]> {
  const response = await fetch('/api/cases', { headers: { Accept: 'application/json' } });
  if (!response.ok) return [];
  return response.json() as Promise<CaseSummary[]>;
}
