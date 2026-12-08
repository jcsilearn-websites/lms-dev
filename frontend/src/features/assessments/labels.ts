// Words for the question types (shared by the bank, the builder and the grading screens: no heavy imports here).
export const TYPE_LABEL: Record<string, string> = {
  single_choice: 'Single choice',
  multiple_choice: 'Multiple choice',
  true_false: 'True / false',
  numeric: 'Numeric',
  short_answer: 'Short answer',
  essay: 'Essay (graded by hand)',
};

// Types that can be answered, marked and imported but not authored in the question editor (its menu is the list above).
const MORE_TYPES: Record<string, string> = {
  matching: 'Matching',
  ordering: 'Ordering',
  fill_blank: 'Fill in the blanks',
  listening: 'Listening',
  writing: 'Writing',
  speaking: 'Speaking',
};
export const typeName = (type: string): string => TYPE_LABEL[type] ?? MORE_TYPES[type] ?? type;
