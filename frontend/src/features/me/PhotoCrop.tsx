import { useEffect, useRef, useState } from 'react';
import { Button } from '../../shared/ui/button';

// The photo tool (a chunk of its own, loaded only when a person opens "Change photo"): the picture is decoded in the browser, the person
// drags and zooms it inside a square, and the result is drawn onto a 256 x 256 canvas and encoded as WebP. Re-encoding drops every
// piece of metadata (location, camera) of the original, which never leaves the browser. Everything has a keyboard equivalent.

const OUT = 256;
export const MAX_INPUT_BYTES = 5 * 1024 * 1024;

export async function encodeWebp(canvas: HTMLCanvasElement): Promise<string | null> {
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.9));
  if (!blob || blob.type !== 'image/webp') return null; // a browser that cannot write WebP: the page says so
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

const scaleOf = (b: ImageBitmap, z: number) => Math.max(OUT / b.width, OUT / b.height) * z;
const clamp = (b: ImageBitmap, z: number, o: { x: number; y: number }) => {
  const s = scaleOf(b, z);
  const mx = Math.max(0, (b.width * s) / 2 - OUT / 2);
  const my = Math.max(0, (b.height * s) / 2 - OUT / 2);
  return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) };
};

export function PhotoCrop({
  file,
  busy,
  onSave,
  onCancel,
}: {
  file: File;
  busy: boolean;
  onSave: (base64: string) => void;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    let alive = true;
    let made: ImageBitmap | null = null;
    createImageBitmap(file)
      .then((b) => {
        if (!alive) return b.close();
        made = b;
        setBitmap(b);
      })
      .catch(() => alive && setProblem('This file could not be read as a picture.'));
    return () => {
      alive = false;
      made?.close();
    };
  }, [file]);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !bitmap) return;
    const s = scaleOf(bitmap, zoom);
    const o = clamp(bitmap, zoom, offset);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.drawImage(
      bitmap,
      OUT / 2 - (bitmap.width * s) / 2 + o.x,
      OUT / 2 - (bitmap.height * s) / 2 + o.y,
      bitmap.width * s,
      bitmap.height * s,
    );
  }, [bitmap, zoom, offset]);

  const move = (dx: number, dy: number) => {
    if (!bitmap) return;
    setOffset((o) => clamp(bitmap, zoom, { x: o.x + dx, y: o.y + dy }));
  };

  /** Arrow keys move the picture, + and - zoom. Returns whether the key was one of ours. */
  const onKey = (key: string, step: number): boolean => {
    switch (key) {
      case 'ArrowLeft':
        move(-step, 0);
        return true;
      case 'ArrowRight':
        move(step, 0);
        return true;
      case 'ArrowUp':
        move(0, -step);
        return true;
      case 'ArrowDown':
        move(0, step);
        return true;
      case '+':
      case '=':
        setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)));
        return true;
      case '-':
        setZoom((z) => Math.max(1, +(z - 0.1).toFixed(2)));
        return true;
      default:
        return false;
    }
  };

  const save = async () => {
    const c = canvas.current;
    if (!c) return;
    const b64 = await encodeWebp(c);
    if (!b64) {
      setProblem('This browser cannot prepare the photo. Try another browser.');
      return;
    }
    onSave(b64);
  };

  if (problem) {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
        <Button variant="secondary" onClick={onCancel}>
          Close
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Drag the picture, or use the arrow keys, to choose what shows in the circle. Zoom with the
        slider (or + and -).
      </p>
      <div className="flex justify-center">
        {/* biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: the canvas is the control: it handles its own keys */}
        <canvas
          ref={canvas}
          width={OUT}
          height={OUT}
          tabIndex={0}
          role="application"
          aria-label="Photo area. Arrow keys move the picture, plus and minus zoom."
          className="h-64 w-64 touch-none rounded-full border border-border bg-muted"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || !bitmap) return;
            setOffset(
              clamp(bitmap, zoom, { x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }),
            );
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 24 : 8;
            const handled = onKey(e.key, step);
            if (handled) e.preventDefault();
          }}
        />
      </div>
      <label className="flex items-center gap-3 text-sm font-medium">
        Zoom
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          onChange={(e) => {
            const z = Number(e.target.value);
            setZoom(z);
            if (bitmap) setOffset((o) => clamp(bitmap, z, o));
          }}
          className="flex-1"
        />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void save()} loading={busy} disabled={!bitmap}>
          Save photo
        </Button>
      </div>
    </div>
  );
}
