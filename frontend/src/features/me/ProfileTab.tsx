import type { OwnProfileFull, UpdateProfileDetailsRequest } from '@lms/backend/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '../../shared/api/client';
import { describeError } from '../../shared/api/errors';
import { Button } from '../../shared/ui/button';
import { Field } from '../../shared/ui/field';
import { Icon } from '../../shared/ui/icon';
import { LockSimpleIcon } from '../../shared/ui/icons';
import { Card } from '../../shared/ui/layout';
import { Select } from '../../shared/ui/select';
import { ErrorState, ListSkeleton } from '../../shared/ui/states';
import { toast } from '../../shared/ui/toast';
import { usePermissions } from '../auth/useMe';
import { CompletenessMeter, Facts } from './ProfileParts';
import { getOwnProfile, profileKeys, saveOwnProfile } from './profile.api';

interface Values {
  phone: string;
  personalEmail: string;
  visibleToStaff: boolean;
  currentYear: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  resumeUrl: string;
  skills: string;
  careerGoal: string;
  qualification: string;
  specialisation: string;
  yearsExperience: string;
  officeLocation: string;
  officeHours: string;
  researchInterests: string;
  orcid: string;
  scholarUrl: string;
  about: string;
}

const s = (v: string | number | null | undefined) =>
  v === null || v === undefined ? '' : String(v);

function valuesOf(r: OwnProfileFull): Values {
  const d = r.details;
  return {
    phone: s(r.profile?.phone),
    personalEmail: s(d.personalEmail),
    visibleToStaff: d.visibleToStaff,
    currentYear: s(d.currentYear),
    linkedinUrl: s(d.linkedinUrl),
    githubUrl: s(d.githubUrl),
    portfolioUrl: s(d.portfolioUrl),
    resumeUrl: s(d.resumeUrl),
    skills: d.skills.join(', '),
    careerGoal: s(d.careerGoal),
    qualification: s(d.qualification),
    specialisation: s(d.specialisation),
    yearsExperience: s(d.yearsExperience),
    officeLocation: s(d.officeLocation),
    officeHours: s(d.officeHours),
    researchInterests: s(d.researchInterests),
    orcid: s(d.orcid),
    scholarUrl: s(d.scholarUrl),
    about: s(d.about),
  };
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim());

function payloadOf(v: Values, student: boolean, hasProfile: boolean): UpdateProfileDetailsRequest {
  const body: UpdateProfileDetailsRequest = {
    personalEmail: orNull(v.personalEmail),
    visibleToStaff: v.visibleToStaff,
    linkedinUrl: orNull(v.linkedinUrl),
    about: orNull(v.about),
  };
  if (hasProfile) body.phone = orNull(v.phone);
  if (student) {
    Object.assign(body, {
      currentYear: v.currentYear === '' ? null : Number(v.currentYear),
      githubUrl: orNull(v.githubUrl),
      portfolioUrl: orNull(v.portfolioUrl),
      resumeUrl: orNull(v.resumeUrl),
      skills: v.skills
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      careerGoal: orNull(v.careerGoal),
    });
  } else {
    Object.assign(body, {
      qualification: orNull(v.qualification),
      specialisation: orNull(v.specialisation),
      yearsExperience: v.yearsExperience === '' ? null : Number(v.yearsExperience),
      officeLocation: orNull(v.officeLocation),
      officeHours: orNull(v.officeHours),
      researchInterests: orNull(v.researchInterests),
      orcid: orNull(v.orcid),
      scholarUrl: orNull(v.scholarUrl),
    });
  }
  return body;
}

const https = (v: string) =>
  v.trim() === '' ||
  /^https:\/\/\S{4,250}$/.test(v.trim()) ||
  'Give a full link starting with https://';
const rules = {
  link: { validate: https },
  email: {
    validate: (v: string) =>
      v.trim() === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) || 'Give an e-mail address',
  },
  phone: {
    validate: (v: string) =>
      v.trim() === '' ||
      /^\+?[0-9][0-9 -]{5,18}$/.test(v.trim()) ||
      'Use digits, spaces and hyphens, with an optional leading +',
  },
  orcid: {
    validate: (v: string) =>
      v.trim() === '' ||
      /^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$/i.test(v.trim()) ||
      'Like 0000-0002-1825-0097',
  },
  years: {
    validate: (v: string) =>
      v === '' || (/^[0-9]{1,2}$/.test(v) && Number(v) <= 60) || 'A whole number from 0 to 60',
  },
  skills: {
    validate: (v: string) => {
      const list = v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      return (
        (list.length <= 15 && list.every((x) => x.length <= 40)) ||
        'Up to 15 skills, each at most 40 characters'
      );
    },
  },
};

function Locked({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon icon={LockSimpleIcon} size="sm" />
        {label}
      </p>
      <p className="mt-0.5 break-words text-sm">
        {children || <span className="text-muted-foreground">Not provided</span>}
      </p>
    </div>
  );
}

export function ProfileTab() {
  const { me, has } = usePermissions();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: profileKeys.own,
    queryFn: ({ signal }) => getOwnProfile(signal),
    enabled: has('profile.read_own'),
  });
  const form = useForm<Values>({ defaultValues: q.data ? valuesOf(q.data) : undefined });
  const { errors, isDirty } = form.formState;
  // the form takes the saved values once they arrive, and again after each save
  useEffect(() => {
    if (q.data) form.reset(valuesOf(q.data));
  }, [q.data, form.reset]);
  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const save = useMutation({
    mutationFn: saveOwnProfile,
    onSuccess: (r) => {
      qc.setQueryData(profileKeys.own, r);
      void qc.invalidateQueries({ queryKey: ['me', 'profile'], exact: true });
      toast.success('Your profile was saved.');
    },
    onError: (err) => {
      if (err instanceof ApiError && err.details.length > 0) {
        for (const d of err.details) form.setError(d.path as keyof Values, { message: d.message });
      }
      toast.error(describeError(err));
    },
  });

  if (!has('profile.read_own'))
    return <Card title="Profile">Your account has no member profile.</Card>;
  if (q.isPending) return <ListSkeleton rows={4} label="Loading your profile" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const r = q.data;
  const p = r.profile;
  const student = p?.profileType === 'student';
  const hasProfile = p !== null;
  const name = me?.user.displayName ?? '';

  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center">
          <div>
            <h2 className="text-lg font-semibold">{name}</h2>
            <p className="text-sm text-muted-foreground">{me?.user.email}</p>
          </div>
          <CompletenessMeter c={r.completeness} />
        </div>
      </Card>

      <Card title={student ? 'Academic details' : hasProfile ? 'Professional details' : 'Profile'}>
        <p className="mb-4 text-sm text-muted-foreground">
          These are set by your college. To change one, ask your college administrator.
        </p>
        {hasProfile ? (
          <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
            <Locked label="Name">{name}</Locked>
            <Locked label="College e-mail">{me?.user.email}</Locked>
            <Locked label="Role label">
              {p.profileType.charAt(0).toUpperCase() + p.profileType.slice(1)}
            </Locked>
            {student ? (
              <Locked label="Register number">{p.registerNumber}</Locked>
            ) : (
              <>
                <Locked label="Employee ID">{p.employeeId}</Locked>
                <Locked label="Designation">{p.designation}</Locked>
              </>
            )}
            <Locked label="Department">{p.departmentCode}</Locked>
            {student && (
              <>
                <Locked label="Programme">
                  {p.programName ? `${p.programName} (${p.programCode})` : p.programCode}
                </Locked>
                <Locked label="Batch">{p.batchLabel}</Locked>
                <Locked label="Section">{p.sectionCode}</Locked>
              </>
            )}
          </div>
        ) : (
          <p className="text-sm">Your college has not set up your profile yet.</p>
        )}
      </Card>

      <form
        onSubmit={form.handleSubmit((v) => save.mutate(payloadOf(v, student, hasProfile)))}
        noValidate
        className="space-y-6"
      >
        <Card title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Phone"
              type="tel"
              autoComplete="tel"
              disabled={!hasProfile}
              hint={hasProfile ? undefined : 'Available once your college sets up your profile.'}
              error={errors.phone?.message}
              {...form.register('phone', rules.phone)}
            />
            <Field
              label="Personal e-mail"
              type="email"
              autoComplete="email"
              error={errors.personalEmail?.message}
              {...form.register('personalEmail', rules.email)}
            />
          </div>
          <label className="mt-4 flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4" {...form.register('visibleToStaff')} />
            <span>
              <span className="font-semibold">
                Show my phone and personal e-mail to my teachers and college staff
              </span>
              <span className="block text-muted-foreground">
                Other learners never see them. Switch this off and staff see only your name,
                department and academic details.
              </span>
            </span>
          </label>
        </Card>

        {student ? (
          <Card title="About your studies">
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Current year"
                error={errors.currentYear?.message}
                {...form.register('currentYear')}
              >
                <option value="">Not set</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((y) => (
                  <option key={y} value={y}>
                    Year / semester {y}
                  </option>
                ))}
              </Select>
              <Field
                label="Career goal"
                maxLength={200}
                error={errors.careerGoal?.message}
                {...form.register('careerGoal')}
              />
              <Field
                label="Skills"
                className="sm:col-span-2"
                hint="Separate with commas, up to 15."
                error={errors.skills?.message}
                {...form.register('skills', rules.skills)}
              />
            </div>
          </Card>
        ) : hasProfile ? (
          <Card title="Professional">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Highest qualification"
                maxLength={100}
                error={errors.qualification?.message}
                {...form.register('qualification')}
              />
              <Field
                label="Specialisation"
                maxLength={100}
                error={errors.specialisation?.message}
                {...form.register('specialisation')}
              />
              <Field
                label="Years of experience"
                inputMode="numeric"
                error={errors.yearsExperience?.message}
                {...form.register('yearsExperience', rules.years)}
              />
              <Field
                label="Office location"
                maxLength={100}
                error={errors.officeLocation?.message}
                {...form.register('officeLocation')}
              />
              <Field
                label="Office hours"
                maxLength={100}
                error={errors.officeHours?.message}
                {...form.register('officeHours')}
              />
              <Field
                label="ORCID"
                placeholder="0000-0002-1825-0097"
                error={errors.orcid?.message}
                {...form.register('orcid', rules.orcid)}
              />
              <Field
                label="Research interests"
                className="sm:col-span-2"
                maxLength={300}
                error={errors.researchInterests?.message}
                {...form.register('researchInterests')}
              />
            </div>
          </Card>
        ) : null}

        <Card title="Links">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="LinkedIn"
              type="url"
              placeholder="https://"
              error={errors.linkedinUrl?.message}
              {...form.register('linkedinUrl', rules.link)}
            />
            {student ? (
              <>
                <Field
                  label="GitHub"
                  type="url"
                  placeholder="https://"
                  error={errors.githubUrl?.message}
                  {...form.register('githubUrl', rules.link)}
                />
                <Field
                  label="Portfolio"
                  type="url"
                  placeholder="https://"
                  error={errors.portfolioUrl?.message}
                  {...form.register('portfolioUrl', rules.link)}
                />
                <Field
                  label="Resume"
                  type="url"
                  placeholder="https://"
                  error={errors.resumeUrl?.message}
                  {...form.register('resumeUrl', rules.link)}
                />
              </>
            ) : (
              <Field
                label="Google Scholar"
                type="url"
                placeholder="https://"
                error={errors.scholarUrl?.message}
                {...form.register('scholarUrl', rules.link)}
              />
            )}
          </div>
        </Card>

        <Card title="About me">
          <label htmlFor="about" className="block text-sm font-semibold">
            A few lines for your teachers and colleagues
          </label>
          <textarea
            id="about"
            rows={4}
            maxLength={1000}
            aria-invalid={errors.about ? true : undefined}
            className="mt-1 block w-full rounded-md border border-input bg-surface px-3 py-2 text-base sm:text-sm"
            {...form.register('about')}
          />
        </Card>

        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-surface/95 px-4 py-3 sm:-mx-6 sm:px-6">
          <Button type="submit" variant="accent" loading={save.isPending} disabled={!isDirty}>
            Save profile
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || save.isPending}
            onClick={() => form.reset(valuesOf(r))}
          >
            Discard changes
          </Button>
          <span aria-live="polite" className="text-sm text-muted-foreground">
            {isDirty ? 'You have unsaved changes.' : 'All changes saved.'}
          </span>
        </div>
      </form>
    </div>
  );
}

export { Facts };
