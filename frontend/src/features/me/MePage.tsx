import { ChangePasswordRequestSchema } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { getThemePref, setThemePref, type ThemePref } from '../../app/theme';
import { describeError } from '../../shared/api/errors';
import { typeboxResolver } from '../../shared/forms/validation';
import { avatarVariantOf } from '../../shared/ui/avatar';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Icon } from '../../shared/ui/icon';
import { MonitorIcon, MoonIcon, SunIcon } from '../../shared/ui/icons';
import { Badge, Card, PageHeader } from '../../shared/ui/layout';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { changePassword, listSessions, revokeSession } from '../auth/auth.api';
import { usePermissions } from '../auth/useMe';
import { deviceName } from './deviceName';
import { PhotoCard } from './PhotoCard';

const sessionsKey = ['sessions'] as const;

const ProfileTab = lazy(() => import('./ProfileTab').then((m) => ({ default: m.ProfileTab })));

type Tab = 'profile' | 'appearance' | 'security';
const THEMES: { pref: ThemePref; label: string; icon: string }[] = [
  { pref: 'system', label: 'Match my device', icon: MonitorIcon },
  { pref: 'light', label: 'Light', icon: SunIcon },
  { pref: 'dark', label: 'Dark', icon: MoonIcon },
];

export function MePage() {
  const { me, has } = usePermissions();
  const hasProfile = has('profile.read_own');
  const tabs: { key: Tab; label: string }[] = [
    ...(hasProfile ? [{ key: 'profile' as const, label: 'Profile' }] : []),
    { key: 'appearance', label: 'Appearance' },
    { key: 'security', label: 'Security' },
  ];
  const [tab, setTab] = useState<Tab>(hasProfile ? 'profile' : 'security');
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="My account"
        description={me ? `${me.user.displayName} (${me.user.email})` : undefined}
      />
      <PhotoCard
        name={me?.user.displayName ?? 'Account'}
        variant={avatarVariantOf(
          me?.isPlatformAdmin
            ? 'administrator'
            : has('tenant.manage')
              ? 'administrator'
              : has('submission.grade')
                ? 'teaching'
                : 'learner',
        )}
      />
      <div role="tablist" aria-label="Account" className="tabs">
        {tabs.map((t, i) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`me-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls="me-panel"
            tabIndex={tab === t.key ? 0 : -1}
            className="tab"
            onClick={() => setTab(t.key)}
            onKeyDown={(e) => {
              const n = tabs.length;
              if (e.key === 'ArrowRight') setTab(tabs[(i + 1) % n]?.key ?? t.key);
              if (e.key === 'ArrowLeft') setTab(tabs[(i + n - 1) % n]?.key ?? t.key);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="me-panel" role="tabpanel" aria-labelledby={`me-tab-${tab}`}>
        {tab === 'profile' && hasProfile && (
          <Suspense fallback={<ListSkeleton rows={4} label="Loading your profile" />}>
            <ProfileTab />
          </Suspense>
        )}
        {tab === 'appearance' && <Appearance />}
        {tab === 'security' && (
          <div className="space-y-6">
            <ChangePassword />
            <Sessions />
          </div>
        )}
      </div>
    </div>
  );
}

function Appearance() {
  const [pref, setPref] = useState<ThemePref>(getThemePref());
  return (
    <Card title="Appearance">
      <p className="mb-3 text-sm text-muted-foreground">
        The choice is kept on this device. "Match my device" follows its light or dark setting.
      </p>
      <fieldset className="grid gap-2 border-0 p-0 sm:grid-cols-3">
        <legend className="sr-only">Theme</legend>
        {THEMES.map((t) => (
          <button
            key={t.pref}
            type="button"
            aria-pressed={pref === t.pref}
            onClick={() => {
              setThemePref(t.pref);
              setPref(t.pref);
            }}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold aria-pressed:border-primary aria-pressed:bg-primary/10"
          >
            <Icon icon={t.icon} size="sm" />
            {t.label}
          </button>
        ))}
      </fieldset>
    </Card>
  );
}

interface PwValues {
  currentPassword: string;
  newPassword: string;
  confirm: string;
}

function ChangePassword() {
  const form = useForm<PwValues>({
    defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
    resolver: async (values, ctx, opts) => {
      const result = await typeboxResolver<PwValues>(ChangePasswordRequestSchema)(
        { currentPassword: values.currentPassword, newPassword: values.newPassword } as never,
        ctx,
        opts,
      );
      const errors = { ...result.errors } as Record<string, { type: string; message: string }>;
      if (!errors.confirm && values.newPassword !== values.confirm) {
        errors.confirm = { type: 'validate', message: 'The two passwords do not match.' };
      }
      return Object.keys(errors).length > 0 ? { values: {}, errors } : { values, errors: {} };
    },
  });
  const save = useMutation({
    mutationFn: (v: PwValues) => changePassword(v.currentPassword, v.newPassword),
    onSuccess: () => {
      toast.success('Your password was changed. Your other sessions were signed out.');
      form.reset();
    },
    onError: (err) => toast.error(describeError(err)),
  });
  const { errors } = form.formState;
  return (
    <Card title="Change password">
      <form
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
        noValidate
        className="max-w-sm space-y-4"
      >
        <Field
          label="Current password"
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...form.register('currentPassword')}
        />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters."
          error={errors.newPassword?.message}
          {...form.register('newPassword')}
        />
        <Field
          label="Repeat the new password"
          type="password"
          autoComplete="new-password"
          error={errors.confirm?.message}
          {...form.register('confirm')}
        />
        <Button type="submit" loading={save.isPending}>
          Change password
        </Button>
      </form>
    </Card>
  );
}

function Sessions() {
  const qc = useQueryClient();
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => listSessions() });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeSession(id),
    onSuccess: (_a, id) => {
      // drop just that row
      qc.setQueryData<typeof sessions.data>(sessionsKey, (old) =>
        old ? { ...old, items: old.items.filter((s) => s.id !== id) } : old,
      );
      toast.success('That session was signed out.');
    },
    onError: (err) => toast.error(describeError(err)),
  });
  return (
    <Card title="My sessions">
      {sessions.isPending ? (
        <ListSkeleton rows={2} label="Loading sessions" />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : (
        <ul className="divide-y divide-border">
          {sessions.data.items.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium" title={s.userAgent ?? undefined}>
                  {deviceName(s.userAgent)}
                </span>
                <span className="block text-muted-foreground">
                  {s.ip ?? 'unknown address'}, last active {new Date(s.lastSeenAt).toLocaleString()}
                </span>
              </span>
              {s.current ? (
                <Badge tone="success">this device</Badge>
              ) : (
                <Button
                  variant="secondary"
                  loading={revoke.isPending && revoke.variables === s.id}
                  onClick={() => revoke.mutate(s.id)}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
