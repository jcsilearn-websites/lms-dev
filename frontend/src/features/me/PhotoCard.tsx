import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense, useRef, useState } from 'react';
import { describeError } from '../../shared/api/errors';
import { Avatar, type AvatarVariant } from '../../shared/ui/avatar';
import { Button } from '../../shared/ui/button';
import { Dialog } from '../../shared/ui/dialog';
import { Card } from '../../shared/ui/layout';
import { toast } from '../../shared/ui/toast';
import { removeMyAvatar, setMyAvatar, useAvatarUpdated, useMyAvatar } from './avatar.api';

// The tool and its 5 MB check are a chunk of their own: nobody who does not change a photo loads it
const PhotoCrop = lazy(() => import('./PhotoCrop').then((m) => ({ default: m.PhotoCrop })));
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** "Photo" on the account page: the current picture, change (crop to a square) and remove. Works for every role. */
export function PhotoCard({ name, variant }: { name: string; variant: AvatarVariant }) {
  const avatar = useMyAvatar();
  const updated = useAvatarUpdated();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: setMyAvatar,
    onSuccess: (a) => {
      updated(a);
      setFile(null);
      toast.success('Photo saved.');
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const remove = useMutation({
    mutationFn: removeMyAvatar,
    onSuccess: (a) => {
      updated(a);
      toast.success('Photo removed.');
    },
    onError: (err) => toast.error(describeError(err)),
  });

  const chosen = (f: File | undefined) => {
    setProblem(null);
    if (!f) return;
    if (!TYPES.includes(f.type)) return setProblem('Choose a JPEG, PNG or WebP picture.');
    if (f.size > MAX_INPUT_BYTES) return setProblem('This picture is larger than 5 MB.');
    setFile(f);
  };

  return (
    <Card title="Photo">
      <div className="flex flex-wrap items-center gap-5">
        <Avatar name={`${name}, your photo`} src={avatar.data?.url} variant={variant} size={96} />
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Shown next to your name for people in your college. JPEG, PNG or WebP, up to 5 MB; you
            crop it to a square.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => input.current?.click()}>
              Change photo
            </Button>
            {avatar.data?.url && (
              <Button
                variant="secondary"
                loading={remove.isPending}
                onClick={() => remove.mutate()}
                aria-label={`Remove the photo of ${name}`}
              >
                Remove photo
              </Button>
            )}
          </div>
          {problem && (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Choose a photo"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          chosen(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Dialog open={file !== null} onClose={() => setFile(null)} title="Crop your photo">
        {file && (
          <Suspense fallback={<p role="status">Loading…</p>}>
            <PhotoCrop
              file={file}
              busy={save.isPending}
              onSave={(b64) => save.mutate(b64)}
              onCancel={() => setFile(null)}
            />
          </Suspense>
        )}
      </Dialog>
    </Card>
  );
}
