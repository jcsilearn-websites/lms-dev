/** A background video is for wide screens, and never for someone who asked to save data or to have less motion. */
export function videoAllowed(win: Window = window): boolean {
  const matches = (q: string) => win.matchMedia?.(q).matches === true;
  const connection = (win.navigator as Navigator & { connection?: { saveData?: boolean } })
    .connection;
  return (
    matches('(min-width: 1024px)') &&
    !matches('(prefers-reduced-motion: reduce)') &&
    !matches('(prefers-reduced-data: reduce)') &&
    connection?.saveData !== true
  );
}
