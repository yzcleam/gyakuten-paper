import { useEffect, useState } from 'react';
import type { GameSnapshot } from '@paper-court/game-engine';
import type { CaseSummary } from '../game/api';

interface TitleScreenProps {
  snapshot: GameSnapshot;
  hasSave: boolean;
  cases: CaseSummary[];
  onStart: () => void;
  onContinue: () => void;
}

interface LlmSettingsForm {
  provider: 'dsh' | 'openai';
  apiKey: string;
  baseUrl: string;
  textModel: string;
  visionModel: string;
}

const EMPTY_SETTINGS: LlmSettingsForm = {
  provider: 'dsh',
  apiKey: '',
  baseUrl: '',
  textModel: '',
  visionModel: '',
};

export function TitleScreen({ snapshot, hasSave, cases, onStart, onContinue }: TitleScreenProps): React.ReactElement {
  const [showScripts, setShowScripts] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<LlmSettingsForm>(EMPTY_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const { titleScreen } = snapshot;
  const backgrounds = snapshot.caseData.assets?.backgrounds;
  const background = backgrounds?.judge ?? backgrounds?.courtroom ?? backgrounds?.overview ?? '';

  useEffect(() => {
    if (!showSettings) return;
    let cancelled = false;
    fetch('/api/settings/llm', { headers: { Accept: 'application/json' } })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<Partial<LlmSettingsForm>>;
      })
      .then((data) => {
        if (cancelled) return;
        setSettings({
          provider: data.provider === 'openai' ? 'openai' : 'dsh',
          apiKey: data.apiKey ?? '',
          baseUrl: data.baseUrl ?? '',
          textModel: data.textModel ?? '',
          visionModel: data.visionModel ?? '',
        });
        setSettingsLoaded(true);
        setSettingsMessage(null);
      })
      .catch(() => {
        if (cancelled) return;
        setSettingsMessage('无法读取当前模型配置。');
        setSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [showSettings]);

  const saveSettings = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    setSettingsMessage(null);
    try {
      const response = await fetch('/api/settings/llm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 120)}`);
      }
      setSettingsMessage('模型配置已保存，将在下一次生成/返修时生效。');
    } catch (error) {
      setSettingsMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="title-screen">
      {background && <div className="title-screen-background" style={{ backgroundImage: `url("${background}")` }} />}
      <div className="title-screen-veil" />

      <div className="title-screen-inner">
        <div className="title-court">{titleScreen.courtName}</div>
        <div className="title-case-number">{titleScreen.caseNumber}</div>
        <h1 className="title-case-title">{titleScreen.caseTitle}</h1>
        <div className="title-paper">《{snapshot.caseData.metadata.paperTitle}》</div>
        <div className="title-day">{titleScreen.trialDay}</div>

        <div className="title-actions">
          <button className="button button-primary button-large" onClick={onStart}>
            开始游戏
          </button>
          {hasSave && (
            <button className="button button-record button-large" onClick={onContinue}>
              继续游戏
            </button>
          )}
        </div>

        <div className="title-links">
          <button className="title-link" onClick={() => setShowScripts(true)}>
            剧本库
          </button>
          <a className="title-link" href="/upload">
            上传论文
          </a>
          <button className="title-link" onClick={() => setShowSettings(true)}>
            模型设置
          </button>
        </div>
      </div>

      {showScripts && (
        <div className="script-select-overlay" onClick={() => setShowScripts(false)}>
          <div className="script-select-window" onClick={(e) => e.stopPropagation()}>
            <h2>选择剧本</h2>
            <div className="script-list">
              {cases.length === 0 && <p>暂无可用剧本。</p>}
              {cases.map((item) => (
                <a key={item.id} className="script-item" href={`/play/${item.id}`}>
                  <div className="script-item-title">{item.title}</div>
                  <div className="script-item-paper">{item.paperTitle}</div>
                </a>
              ))}
            </div>
            <button className="button button-primary" onClick={() => setShowScripts(false)}>
              关闭
            </button>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="llm-settings-overlay" onClick={() => setShowSettings(false)}>
          <div className="llm-settings-window" onClick={(e) => e.stopPropagation()}>
            <h2>LLM 模型设置</h2>
            <p className="llm-settings-hint">仅影响论文生成与案件编译，不影响当前已加载的剧本。</p>

            <label className="llm-settings-row">
              <span>Provider</span>
              <select
                value={settings.provider}
                onChange={(e) => setSettings({ ...settings, provider: e.target.value === 'openai' ? 'openai' : 'dsh' })}
              >
                <option value="dsh">DeepSeek Harness / DSH</option>
                <option value="openai">OpenAI-compatible</option>
              </select>
            </label>

            <label className="llm-settings-row">
              <span>API Key</span>
              <input
                type="password"
                value={settings.apiKey}
                placeholder="sk-..."
                onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
              />
            </label>

            <label className="llm-settings-row">
              <span>Base URL</span>
              <input
                type="text"
                value={settings.baseUrl}
                placeholder={settings.provider === 'dsh' ? 'https://api.deepseek.com' : 'https://api.openai.com/v1'}
                onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })}
              />
            </label>

            <label className="llm-settings-row">
              <span>文本模型</span>
              <input
                type="text"
                value={settings.textModel}
                placeholder="deepseek-v4-flash"
                onChange={(e) => setSettings({ ...settings, textModel: e.target.value })}
              />
            </label>

            <label className="llm-settings-row">
              <span>Vision 模型</span>
              <input
                type="text"
                value={settings.visionModel}
                placeholder="deepseek-v4-flash-vision-exp"
                onChange={(e) => setSettings({ ...settings, visionModel: e.target.value })}
              />
            </label>

            {settingsMessage && <div className="llm-settings-message">{settingsMessage}</div>}

            <div className="llm-settings-actions">
              <button className="button button-primary" disabled={!settingsLoaded || saving} onClick={() => void saveSettings()}>
                {saving ? '保存中...' : '保存配置'}
              </button>
              <button className="button" onClick={() => setShowSettings(false)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
