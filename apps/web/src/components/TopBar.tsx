import type { ReactElement } from 'react';

interface TopBarProps {
  courtRecordEnabled: boolean;
  onCourtRecord: () => void;
  onOptions: () => void;
}

export function TopBar({ courtRecordEnabled, onCourtRecord, onOptions }: TopBarProps): ReactElement {
  return (
    <div className="top-bar">
      <button
        className={`top-button ${courtRecordEnabled ? 'top-button-active' : 'top-button-disabled'}`}
        onClick={courtRecordEnabled ? onCourtRecord : undefined}
        disabled={!courtRecordEnabled}
        title="法庭记录 / Court Record"
      >
        <span className="top-button-icon">▤</span>
        <span className="top-button-label">法庭记录</span>
      </button>
      <button className="top-button top-button-option" onClick={onOptions} title="系统 / System">
        <span className="top-button-icon">⚙</span>
        <span className="top-button-label">系统</span>
      </button>
    </div>
  );
}

interface HelpOverlayProps {
  hasSave: boolean;
  onClose: () => void;
  onSave: () => void;
  onLoad: () => void;
  onReturnToTitle: () => void;
}

export function HelpOverlay({ hasSave, onClose, onSave, onLoad, onReturnToTitle }: HelpOverlayProps): ReactElement {
  return (
    <div className="help-overlay" onClick={onClose}>
      <div className="help-window" onClick={(e) => e.stopPropagation()}>
        <h2>系统菜单</h2>
        <div className="system-menu-actions">
          <button className="button button-record" onClick={onSave}>保存进度</button>
          <button className="button button-record" onClick={onLoad} disabled={!hasSave}>读取存档</button>
          <button className="button" onClick={onReturnToTitle}>返回标题</button>
        </div>
        <h3>操作说明</h3>
        <ul>
          <li><kbd>Enter / Space</kbd> 推进对白</li>
          <li><kbd>←</kbd> / <kbd>→</kbd> 浏览证言</li>
          <li><kbd>P</kbd> 威慑</li>
          <li><kbd>E</kbd> / <kbd>C</kbd> 打开法庭记录并指证</li>
          <li><kbd>Esc</kbd> 关闭菜单 / 记录</li>
          <li><kbd>R</kbd> Game Over 后重试</li>
        </ul>
        <button className="button button-primary" onClick={onClose}>关闭</button>
      </div>
    </div>
  );
}
