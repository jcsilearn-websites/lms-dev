// Words for the question types (shared by the bank, the builder and the grading screens: no heavy imports here).
export const TYPE_LABEL: Record<string, string> = {
  single_choice: 'Single choice',
  multiple_choice: 'Multiple choice',
  true_false: 'True / false',
  numeric: 'Numeric',
  short_answer: 'Short answer',
  essay: 'Essay (graded by hand)',
  matching: 'Matching',
  ordering: 'Ordering',
  fill_blank: 'Fill in the blanks',
  listening: 'Listening',
  writing: 'Writing',
  speaking: 'Speaking',
};
export const typeName = (type: string): string => TYPE_LABEL[type] ?? type;
