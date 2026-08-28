import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JobStore } from '../storage/jobStore.js';

let dir: string;
let file: string;
let store: JobStore;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-court-job-'));
  file = path.join(dir, 'test.db');
  store = new JobStore(file);
});

afterEach(() => {
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('job store', () => {
  it('tracks paper and job lifecycle', () => {
    const paper = store.createPaper('p1', 'paper.pdf');
    expect(paper.status).toBe('UPLOADED');

    store.createJob({ id: 'j1', paperId: 'p1', step: 'PARSING', status: 'PENDING', inputHash: null, outputPath: null, startedAt: null, finishedAt: null });
    store.updateJob('j1', { status: 'RUNNING', startedAt: new Date().toISOString() });
    store.updatePaperStatus('p1', 'PARSING');

    store.updateJob('j1', { status: 'SUCCESS', step: 'NORMALIZING', finishedAt: new Date().toISOString(), outputPath: '/tmp/paper.json' });
    store.updatePaperStatus('p1', 'PARSED');

    expect(store.getJob('j1')?.status).toBe('SUCCESS');
    expect(store.getPaper('p1')?.status).toBe('PARSED');
    expect(store.listJobs('p1')).toHaveLength(1);
  });
});
