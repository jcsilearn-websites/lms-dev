// An open book seen at an angle, built from boxes in CSS 3D with inline SVG on the pages (scenery.css). Decorative.
// The art of a left page and of a right page is the same wherever it is drawn: a page that has finished turning looks exactly
// like the page it lands on, so it can return to the other side unseen and the loop has no jump.

const SHEETS = [1, 2, 3, 4, 5, 6];
const TURNING = [1, 2, 3];

/** Rows of "text": bars of the given widths, one under the other. */
const lines = (x: number, y: number, widths: number[]) =>
  widths
    .map((width, row) => ({ width, top: y + row * 14 }))
    .map((r) => <rect key={r.top} x={x} y={r.top} width={r.width} height={5} rx={2.5} />);

function LeftPage() {
  return (
    <svg viewBox="0 0 200 260" preserveAspectRatio="none" aria-hidden="true">
      <rect className="art-ink" x={22} y={24} width={104} height={11} rx={4} />
      <rect className="art-mark" x={22} y={43} width={34} height={4} rx={2} />
      <g className="art-line">{lines(22, 62, [156, 148, 152, 118])}</g>
      <rect className="art-box" x={22} y={128} width={156} height={78} rx={6} />
      <g className="art-bar">
        <rect x={42} y={170} width={18} height={24} rx={3} />
        <rect x={74} y={156} width={18} height={38} rx={3} />
        <rect x={106} y={162} width={18} height={32} rx={3} />
      </g>
      <rect className="art-mark" x={138} y={142} width={18} height={52} rx={3} />
      <g className="art-line">{lines(22, 218, [150, 96])}</g>
    </svg>
  );
}

function RightPage() {
  return (
    <svg viewBox="0 0 200 260" preserveAspectRatio="none" aria-hidden="true">
      <rect className="art-ink" x={22} y={24} width={82} height={11} rx={4} />
      <g className="art-line">{lines(22, 52, [150, 156, 132, 154, 90])}</g>
      <circle className="art-ring" cx={58} cy={162} r={28} />
      <path className="art-check" d="M45 163 l10 10 18 -22" />
      <g className="art-line">{lines(100, 144, [76, 68, 74])}</g>
      <g className="art-line">{lines(22, 208, [156, 140, 104])}</g>
    </svg>
  );
}

export function Book({ paused }: { paused: boolean }) {
  return (
    <div className="book-scene" data-paused={paused || undefined} data-testid="book-scene">
      <div className="book-float">
        <div className="book">
          <div className="book-shadow" />
          <div className="book-cover" />
          {SHEETS.map((n) => (
            <div key={n} className={`book-sheet book-sheet-${n}`} />
          ))}
          <div className="book-page book-left">
            <LeftPage />
          </div>
          <div className="book-page book-right">
            <RightPage />
          </div>
          <div className="book-ribbon" />
          {TURNING.map((n) => (
            <div key={n} className={`book-turn book-turn-${n}`}>
              <div className="book-page book-right">
                <RightPage />
              </div>
              <div className="book-page book-left book-back">
                <LeftPage />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
