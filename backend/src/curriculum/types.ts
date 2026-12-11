// The shapes of the curriculum content files (docs/curriculum/style-guide.md) and of the rich-text document they become.

export type RichNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
};

export interface BlueprintTopic {
  id: string;
  title: string;
}
export interface BlueprintLesson {
  id: string;
  title: string;
  minutes: number;
  topics: BlueprintTopic[];
}
export interface BlueprintModule {
  id: string;
  title: string;
  quizSize: number;
  lessons: BlueprintLesson[];
}
export type LevelKey = 'f' | 'p' | 'a';
export interface BlueprintLevel {
  key: LevelKey;
  title: string;
  courseCode: string;
  minQuestions: number;
  exitPaper: number;
  assignment: string;
  modules: BlueprintModule[];
}
export interface BlueprintDomain {
  key: string;
  code: string;
  title: string;
  skill: string;
  levels: BlueprintLevel[];
}
export interface Blueprint {
  programCode: string;
  version: number;
  title: string;
  domains: BlueprintDomain[];
  capstone: {
    courseCode: string;
    title: string;
    finalBankMin: number;
    finalPaper: number;
    assignments: string[];
  };
}

export interface Lesson {
  id: string;
  courseCode: string;
  title: string;
  minutes: number;
  prerequisites: string[];
  outcomes: string[];
  body: string;
}

export interface BankQuestion {
  id: string;
  lesson: string;
  outcomes: number[];
  type:
    | 'single_choice'
    | 'multiple_choice'
    | 'true_false'
    | 'matching'
    | 'ordering'
    | 'fill_blank'
    | 'numeric';
  difficulty: 'easy' | 'medium' | 'hard';
  bloom: 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create';
  scenario?: boolean;
  pool?: 'exit';
  stem: string;
  options?: { text: string; correct?: boolean }[];
  partialCredit?: boolean;
  answer?: boolean;
  pairs?: [string, string][];
  sequence?: string[];
  blanks?: string[][];
  numeric?: { value: number; tolerance?: number };
  explanation: string;
  source?: string;
}

export interface AssignmentSource {
  id: string;
  course: string;
  title: string;
  hours: number;
  maxPoints: number;
  brief: string;
  assets?: string[];
  submission: { text: boolean; file: boolean; link: boolean };
  rubric: {
    title: string;
    criteria: {
      title: string;
      description: string;
      levels: { title: string; description: string; points: number }[];
    }[];
  };
}

export interface Curriculum {
  root: string;
  blueprint: Blueprint;
  lessons: Map<string, Lesson>;
  banks: Map<string, BankQuestion[]>;
  assignments: Map<string, AssignmentSource>;
  /** problems met while reading the files (a file that does not parse is reported, not thrown) */
  problems: string[];
}
