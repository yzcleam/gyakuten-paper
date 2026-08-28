import { useCallback, useMemo, useRef, useState } from 'react';
import type { GameCase } from '@paper-court/case-schema';
import { TrialEngine, serializeSave, type EngineEvent, type GameSnapshot, type RuntimeState } from '@paper-court/game-engine';

const SAVE_KEY = 'paper-court:save:demo';

function loadPersistedState(engine: TrialEngine): RuntimeState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return engine.restore(JSON.parse(raw));
  } catch {
    return null;
  }
}

function hasPersistedState(): boolean {
  try {
    return Boolean(localStorage.getItem(SAVE_KEY));
  } catch {
    return false;
  }
}

export interface GameController {
  snapshot: GameSnapshot;
  dispatch: (event: EngineEvent) => void;
  restart: () => void;
  clearSave: () => void;
  saveGame: () => void;
  loadGame: () => void;
  returnToTitle: () => void;
  hasSave: boolean;
}

export function useGameEngine(caseData: GameCase): GameController {
  const engineRef = useRef<TrialEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new TrialEngine(caseData);
  }
  const engine = engineRef.current;

  // 刷新/首次进入一律先显示标题画面，不再自动恢复上次中断。
  const [state, setState] = useState<RuntimeState>(() => engine.createInitialState());
  const [hasSave, setHasSave] = useState<boolean>(() => hasPersistedState());
  const stateRef = useRef(state);
  stateRef.current = state;

  const persist = useCallback((next: RuntimeState) => {
    if (next.phase === 'title') return;
    const snapshot = engine.snapshot(next);
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(serializeSave(snapshot)));
      setHasSave(true);
    } catch {
      // localStorage 不可用时忽略：游戏仍然可玩，只是不跨刷新保存。
    }
  }, [engine]);

  const applyState = useCallback((next: RuntimeState) => {
    setState(next);
    stateRef.current = next;
  }, []);

  const dispatch = useCallback(
    (event: EngineEvent) => {
      const next = engine.transition(stateRef.current, event);
      applyState(next);
      persist(next);
    },
    [applyState, engine, persist],
  );

  const saveGame = useCallback(() => {
    persist(stateRef.current);
  }, [persist]);

  const loadGame = useCallback(() => {
    const saved = loadPersistedState(engine);
    if (saved) applyState(saved);
  }, [applyState, engine]);

  const restart = useCallback(() => {
    const next = engine.createInitialState();
    applyState(next);
  }, [applyState, engine]);

  const clearSave = useCallback(() => {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // ignore
    }
    setHasSave(false);
    applyState(engine.createInitialState());
  }, [applyState, engine]);

  const returnToTitle = useCallback(() => {
    applyState(engine.createInitialState());
  }, [applyState, engine]);

  const snapshot = useMemo(() => engine.snapshot(state), [engine, state]);
  return { snapshot, dispatch, restart, clearSave, saveGame, loadGame, returnToTitle, hasSave };
}
