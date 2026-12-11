import { boolean, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, lms, updatedAt } from '../../db/lms-schema';

export const profileType = lms.enum('profile_type', ['student', 'faculty', 'staff']);

// One per membership (migration 0012). profile_type is a LABEL: it grants no permission.
export const memberProfiles = lms.table('member_profiles', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  profileType: profileType('profile_type').notNull(),
  phone: text('phone'),
  designation: text('designation'),
  registerNumber: text('register_number'),
  employeeId: text('employee_id'),
  batchId: uuid('batch_id'),
  sectionId: uuid('section_id'),
  departmentId: uuid('department_id'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// The optional professional details, written by the member (migration 0106). One row per membership.
export const memberProfileDetails = lms.table('member_profile_details', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  currentYear: smallint('current_year'),
  personalEmail: text('personal_email'),
  linkedinUrl: text('linkedin_url'),
  githubUrl: text('github_url'),
  portfolioUrl: text('portfolio_url'),
  resumeUrl: text('resume_url'),
  skills: text('skills').array().notNull(),
  careerGoal: text('career_goal'),
  qualification: text('qualification'),
  specialisation: text('specialisation'),
  yearsExperience: smallint('years_experience'),
  officeLocation: text('office_location'),
  officeHours: text('office_hours'),
  researchInterests: text('research_interests'),
  orcid: text('orcid'),
  scholarUrl: text('scholar_url'),
  about: text('about'),
  visibleToStaff: boolean('visible_to_staff').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
