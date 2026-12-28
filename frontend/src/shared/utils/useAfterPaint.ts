import { useEffect, useState } from 'react';

/** True a moment after `ready`: what is secondary is asked for once the page itself has been drawn. */
export function useAfterPaint(ready: boolean): boolean {
  const [later, setLater] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setLater(true), 300);
    return () => clearTimeout(timer);
  }, [ready]);
  return later;
}
