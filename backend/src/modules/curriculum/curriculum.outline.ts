// What the loader stores about an installed curriculum (curriculum_installs.outline). Ids are the college's own objects.

export interface OutlineStepRef {
  title: string;
  itemId: string;
}
export interface OutlineModuleRef {
  title: string;
  hours: number;
  lessons: (OutlineStepRef & { topics: string[]; minutes: number })[];
  quiz: OutlineStepRef & { questions: number };
}
export interface OutlineLevel {
  key: string;
  title: string;
  courseCode: string;
  offeringId: string;
  hours: number;
  modules: OutlineModuleRef[];
  exam: OutlineStepRef & { paper: number; bank: number };
  assignment: OutlineStepRef;
  outcomes: { id: string; bloom: string; text: string; po: Record<string, number> }[];
  labs: { label: string; path: string }[];
}
export interface CurriculumOutline {
  title: string;
  outcomesStatus: string;
  programOutcomes: { id: string; title: string }[];
  domains: { key: string; title: string; levels: OutlineLevel[] }[];
  capstone: {
    offeringId: string;
    assignments: OutlineStepRef[];
    final: OutlineStepRef;
  };
}
