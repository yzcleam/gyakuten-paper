import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from './storage/paths.js';

/**
 * 加载项目根目录 .env（如果存在）。
 * 用于让 MINERU_API_TOKEN 等配置可以通过 .env 提供，避免硬编码 Token。
 */
export function loadLocalEnvFile(): void {
  const envFile = process.env.PAPER_COURT_ENV_FILE
    ? path.resolve(process.env.PAPER_COURT_ENV_FILE)
    : path.resolve(PROJECT_ROOT, '.env');
  if (!fs.existsSync(envFile)) return;

  const loader = (process as unknown as { loadEnvFile?: (file: string) => void }).loadEnvFile;
  if (typeof loader === 'function') {
    loader(envFile);
    return;
  }
  // Fallback：Node 版本不支持 process.loadEnvFile 时只解析 KEY=VALUE 行。
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!match || line.trim().startsWith('#')) continue;
    const key = match[1]!;
    const raw = match[2]!;
    const value = raw.replace(/^['"]|['"]$/g, '');
    if (!(key in process.env)) process.env[key] = value;
  }
}
