import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { parseGameCase } from '@paper-court/case-schema';
import { assetFile, caseFile, progressFile, safeCaseId } from '../storage/paths.js';
import { listCaseSummaries, loadCase, loadCaseWithValidation } from '../storage/caseRepository.js';

interface ProgressBody {
  caseId: string;
  stageId: string;
  state: string;
  statementIndex?: number;
  acquiredEvidenceIds?: string[];
  credibility?: number;
  pressedStatementIds?: string[];
  appendedStatementIds?: string[];
}

export async function registerApiRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async () => ({ ok: true, service: 'paper-court-server', phase: 1 }));

  app.get('/api/cases', async (_request, reply) => {
    return listCaseSummaries();
  });

  app.get('/api/cases/:caseId/validation', async (request, reply) => {
    const { caseId } = request.params as { caseId: string };
    if (!safeCaseId(caseId)) return reply.code(400).send({ error: 'invalid case id' });
    if (!fs.existsSync(caseFile(caseId))) return reply.code(404).send({ error: 'case not found' });
    const loaded = loadCaseWithValidation(caseId);
    return {
      caseId,
      status: loaded.validation.evaluation?.status ?? 'BUILD_FAILED',
      quality: loaded.validation.evaluation?.quality,
      errorCount: loaded.validation.evaluation?.errorCount,
      warningCount: loaded.validation.evaluation?.warningCount,
      issues: loaded.validation.report.issues,
    };
  });

  app.get('/api/cases/:caseId', async (request, reply) => {
    const { caseId } = request.params as { caseId: string };
    if (!safeCaseId(caseId)) return reply.code(400).send({ error: 'invalid case id' });
    const file = caseFile(caseId);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'case not found' });
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      return parseGameCase(raw);
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({ error: 'case failed to load' });
    }
  });

  app.get('/api/cases/:caseId/assets/*', async (request, reply) => {
    const { caseId } = request.params as { caseId: string };
    const wildcard = (request.params as Record<string, unknown>)['*'];
    const asset = Array.isArray(wildcard) ? wildcard.join('/') : String(wildcard ?? '');
    if (!safeCaseId(caseId)) return reply.code(400).send({ error: 'invalid case id' });
    try {
      const file = assetFile(caseId, asset);
      if (!fs.existsSync(file)) return reply.code(404).send({ error: 'asset not found' });
      const ext = path.extname(file).toLowerCase();
      const type = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/svg+xml';
      return reply.type(type).send(fs.createReadStream(file));
    } catch (error) {
      request.log.error(error);
      return reply.code(400).send({ error: 'invalid asset' });
    }
  });

  app.get('/api/cases/:caseId/source/:blockId', async (request, reply) => {
    const { caseId, blockId } = request.params as { caseId: string; blockId: string };
    if (!safeCaseId(caseId)) return reply.code(400).send({ error: 'invalid case id' });
    const file = caseFile(caseId);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'case not found' });
    const caseData = parseGameCase(JSON.parse(fs.readFileSync(file, 'utf8')));
    const source = caseData.sourceIndex[blockId];
    if (!source) return reply.code(404).send({ error: 'source block not found' });
    return source;
  });

  app.get('/api/progress/:caseId', async (request, reply) => {
    const { caseId } = request.params as { caseId: string };
    if (!safeCaseId(caseId)) return reply.code(400).send({ error: 'invalid case id' });
    const file = progressFile(caseId);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'no saved progress' });
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({ error: 'progress failed to load' });
    }
  });

  app.put('/api/progress/:caseId', async (request, reply) => {
    const { caseId } = request.params as { caseId: string };
    if (!safeCaseId(caseId)) return reply.code(400).send({ error: 'invalid case id' });
    const body = request.body as ProgressBody;
    if (!body || body.caseId !== caseId) return reply.code(400).send({ error: 'caseId mismatch' });

    const dir = path.dirname(progressFile(caseId));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(progressFile(caseId), JSON.stringify(body, null, 2));
    return { ok: true };
  });
}
