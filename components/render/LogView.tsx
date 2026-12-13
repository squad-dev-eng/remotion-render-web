'use client';

import { useEffect, useRef } from 'react';

export function LogView({ lines }: { lines: string[] }): JSX.Element {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines]);

  return <pre className="log" ref={ref}>{lines.length > 0 ? lines.join('\n') : 'Waiting for output...'}</pre>;
}
