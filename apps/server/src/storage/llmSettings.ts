import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

export interface LlmSettings {
  provider?: 'dsh' | 'openai';
  apiKey?: string;
  baseUrl?: string;
  textModel?: string;
  visionModel?: string;
}

const SETTINGS_FILE = path.join(DATA_DIR, 'llm-settings.json');

export function loadLlmSettings(): LlmSettings | null {
  if (!fs.existsSync(SETTINGS_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as LlmSettings;
  } catch {
    return null;
  }
}

export function saveLlmSettings(settings: LlmSettings): LlmSettings {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  return settings;
}

/** 将用户自定义配置写入 process.env，使后续编译请求立即使用新配置。 */
export function applyLlmSettings(settings: LlmSettings): void {
  if (settings.provider) {
    process.env.LLM_PROVIDER = settings.provider;
  }

  if (settings.provider === 'openai') {
    setEnv('LLM_API_KEY', settings.apiKey);
    setEnv('LLM_BASE_URL', settings.baseUrl);
    setEnv('LLM_MODEL', settings.textModel);
    return;
  }

  // 默认 dsh / DeepSeek Harness
  setEnv('DSH_API_KEY', settings.apiKey);
  setEnv('DSH_BASE_URL', settings.baseUrl);
  setEnv('DSH_TEXT_MODEL', settings.textModel);
  setEnv('DSH_VISION_MODEL', settings.visionModel);
}

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) return;
  if (value === '') {
    delete process.env[key];
    return;
  }
  process.env[key] = value;
}

/** 读取当前生效的 LLM 配置（保存过的配置优先，其次 .env / 默认值）。 */
export function getEffectiveLlmSettings(): LlmSettings {
  const saved = loadLlmSettings();
  if (saved) return saved;

  const provider = (process.env.LLM_PROVIDER === 'openai' ? 'openai' : 'dsh') as LlmSettings['provider'];
  if (provider === 'openai') {
    return {
      provider,
      apiKey: process.env.LLM_API_KEY ?? '',
      baseUrl: process.env.LLM_BASE_URL ?? '',
      textModel: process.env.LLM_MODEL ?? '',
      visionModel: '',
    };
  }
  return {
    provider,
    apiKey: process.env.DSH_API_KEY ?? '',
    baseUrl: process.env.DSH_BASE_URL ?? '',
    textModel: process.env.DSH_TEXT_MODEL ?? process.env.DSH_MODEL ?? '',
    visionModel: process.env.DSH_VISION_MODEL ?? '',
  };
}

/** 服务启动时应用一次已保存的自定义配置。 */
export function initLlmSettings(): LlmSettings {
  const saved = loadLlmSettings();
  if (saved) applyLlmSettings(saved);
  return getEffectiveLlmSettings();
}
