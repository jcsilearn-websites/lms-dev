import { useEffect, useState } from 'react';

const BARS = 96;

/** The loudest point of each of 96 slices, 0 to 1 against the loudest of the whole recording. */
async function peaksOf(blob: Blob): Promise<number[]> {
  const context = new AudioContext();
  try {
    const data = (await context.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    const size = Math.max(1, Math.floor(data.length / BARS));
    const peaks = Array.from({ length: Math.min(BARS, Math.ceil(data.length / size)) }, (_, i) => {
      let max = 0;
      for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j++)
        max = Math.max(max, Math.abs(data[j] as number));
      return max;
    });
    const top = Math.max(...peaks, 0.001);
    return peaks.map((p) => p / top);
  } finally {
    void context.close();
  }
}

/**
 * The shape of a recording made on this device, with the place playback has reached. A picture only (the player
 * beside it is the control); a flat line where the browser cannot read the sound.
 */
export default function Waveform({ blob, progress }: { blob: Blob; progress: number }) {
  const [peaks, setPeaks] = useState<number[] | null>(null);
  useEffect(() => {
    let current = true;
    setPeaks(null);
    if (typeof AudioContext === 'undefined') return;
    peaksOf(blob)
      .then((p) => current && setPeaks(p))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [blob]);
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${BARS * 4} 48`}
      preserveAspectRatio="none"
      className="block h-12 w-full max-w-md text-navy-deep"
    >
      {(peaks ?? []).map((p, i) => {
        const h = Math.max(1, p * 22);
        return (
          <line
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed slices of one recording
            key={i}
            x1={i * 4 + 2}
            x2={i * 4 + 2}
            y1={24 - h}
            y2={24 + h}
            stroke="currentColor"
            strokeWidth={2}
          />
        );
      })}
      {!peaks && <line x1={0} x2={BARS * 4} y1={24} y2={24} stroke="currentColor" />}
      {progress > 0 && (
        <line
          x1={progress * BARS * 4}
          x2={progress * BARS * 4}
          y1={0}
          y2={48}
          className="stroke-accent"
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
