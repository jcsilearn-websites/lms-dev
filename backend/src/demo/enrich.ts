import { type DemoOptions, openOwner } from './runtime';

// `pnpm demo:enrich`: gives the people of a demo college the optional profile details (step 18) so the staff profile dialog and the
// account page have something to show. Additive and repeatable: a member who already has a details row is never touched, and nothing
// else is written. The links point at example addresses, never at a real person's page. The guard of openOwner applies (a `demo-`
// slug, this machine's database, never production).

const GOALS = [
  'Data engineer',
  'Backend developer',
  'Machine learning engineer',
  'Security analyst',
  'Product analyst',
  'Cloud engineer',
];
const SKILLS = [
  ['SQL', 'Python', 'Excel'],
  ['Java', 'Git', 'REST APIs'],
  ['Python', 'Statistics', 'Power BI'],
  ['Linux', 'Networking', 'Python'],
  ['JavaScript', 'React', 'HTML and CSS'],
];
const QUALIFICATIONS = [
  'PhD, Computer Science',
  'M.E., Software Engineering',
  'M.Tech, Data Science',
];
const SPECIALISATIONS = [
  'Databases',
  'Machine learning',
  'Computer networks',
  'Software engineering',
];

export interface EnrichResult {
  students: number;
  staff: number;
  alreadyHad: number;
}

export async function enrichDemo(opts: DemoOptions): Promise<EnrichResult> {
  const owner = await openOwner(opts);
  try {
    const t = await owner.query<{ id: string }>('SELECT id FROM lms.tenants WHERE slug = $1', [
      opts.slug,
    ]);
    const tenantId = t.rows[0]?.id;
    if (!tenantId) throw new Error(`there is no college "${opts.slug}": run demo:seed first`);
    const people = await owner.query<{ membership_id: string; profile_type: string; n: number }>(
      `SELECT p.membership_id, p.profile_type, row_number() OVER (ORDER BY p.membership_id)::int AS n
         FROM lms.member_profiles p
         JOIN lms.tenant_memberships m ON m.tenant_id = p.tenant_id AND m.id = p.membership_id
        WHERE p.tenant_id = $1 AND m.status = 'active'`,
      [tenantId],
    );
    const result: EnrichResult = { students: 0, staff: 0, alreadyHad: 0 };
    await owner.query('BEGIN');
    try {
      // Step 19: the demo college shows the product blue (it was a green that made every button green); only the old demo value is replaced
      await owner.query(
        `UPDATE lms.tenant_settings SET value = jsonb_set(value, '{primaryColor}', to_jsonb($2::text)), updated_at = now()
          WHERE tenant_id = $1 AND key = 'branding' AND value->>'primaryColor' = '#0f5c4d'`,
        [tenantId, '#1025ac'],
      );
      for (const p of people.rows) {
        const student = p.profile_type === 'student';
        const slugOf = `${opts.slug}-${p.n}`;
        const res = student
          ? await owner.query(
              `INSERT INTO lms.member_profile_details
                 (tenant_id, membership_id, current_year, linkedin_url, github_url, skills, career_goal, about)
               VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8)
               ON CONFLICT (tenant_id, membership_id) DO NOTHING`,
              [
                tenantId,
                p.membership_id,
                (p.n % 4) + 1,
                `https://www.linkedin.com/in/${slugOf}`,
                `https://github.com/${slugOf}`,
                SKILLS[p.n % SKILLS.length],
                GOALS[p.n % GOALS.length],
                'Demo profile: this text was added by demo:enrich.',
              ],
            )
          : await owner.query(
              `INSERT INTO lms.member_profile_details
                 (tenant_id, membership_id, qualification, specialisation, years_experience, office_location, office_hours,
                  linkedin_url, about)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               ON CONFLICT (tenant_id, membership_id) DO NOTHING`,
              [
                tenantId,
                p.membership_id,
                QUALIFICATIONS[p.n % QUALIFICATIONS.length],
                SPECIALISATIONS[p.n % SPECIALISATIONS.length],
                3 + (p.n % 15),
                `Block ${String.fromCharCode(65 + (p.n % 4))}, room ${100 + p.n}`,
                'Tuesday and Thursday, 3 to 4 pm',
                `https://www.linkedin.com/in/${slugOf}`,
                'Demo profile: this text was added by demo:enrich.',
              ],
            );
        if (res.rowCount === 0) result.alreadyHad += 1;
        else if (student) result.students += 1;
        else result.staff += 1;
      }
      await owner.query('COMMIT');
    } catch (err) {
      await owner.query('ROLLBACK').catch(() => {});
      throw err;
    }
    opts.log?.(
      `> profile details added for ${result.students} students and ${result.staff} staff (${result.alreadyHad} already had them)`,
    );
    return result;
  } finally {
    await owner.end().catch(() => {});
  }
}
