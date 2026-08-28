import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface TypewriterState {
  visibleChars: number;
  totalChars: number;
  done: boolean;
  complete: () => void;
}

/**
 * 逐字显示引擎。点击第一次完成当前句，再次点击才由引擎进入下一句。
 */
export function useTypewriter(text: string, enabled = true, speed = 16): TypewriterState {
  const [visibleChars, setVisibleChars] = useState(0);
  const totalChars = useMemo(() => [...text].length, [text]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setVisibleChars(0);
  }, [text]);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (!enabled || visibleChars >= totalChars) return;

    timerRef.current = window.setInterval(() => {
      setVisibleChars((current) => {
        if (current >= totalChars) {
          if (timerRef.current !== null) window.clearInterval(timerRef.current);
          return current;
        }
        return current + 1;
      });
    }, speed);
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [enabled, speed, totalChars, visibleChars]);

  const complete = useCallback(() => {
    setVisibleChars(totalChars);
  }, [totalChars]);

  return { visibleChars, totalChars, done: visibleChars >= totalChars, complete };
}
