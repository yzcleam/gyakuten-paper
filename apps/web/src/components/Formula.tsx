import { useMemo } from 'react';
import katex from 'katex';

export function Formula({ latex, block = false }: { latex: string; block?: boolean }): React.ReactElement {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, { throwOnError: false, displayMode: block });
    } catch {
      return `<code>${latex}</code>`;
    }
  }, [latex, block]);

  return <div className={block ? 'formula formula-block' : 'formula formula-inline'} dangerouslySetInnerHTML={{ __html: html }} />;
}
