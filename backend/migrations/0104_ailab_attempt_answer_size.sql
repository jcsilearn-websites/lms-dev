-- Step 16 audit: the size checks of an attempt's answers were counted in bytes and were smaller than what the API accepts
-- (data: 20 answers x 200 characters, security: 60 x 200; a character can take 4 bytes). A full answer sheet in a non-Latin script
-- failed the check and the learner got a server error.

ALTER TABLE lms.ailab_data_attempts DROP CONSTRAINT ailab_data_attempts_answers_check;
ALTER TABLE lms.ailab_data_attempts ADD CONSTRAINT ailab_data_attempts_answers_check
  CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 32768);

ALTER TABLE lms.ailab_security_attempts DROP CONSTRAINT ailab_security_attempts_answers_check;
ALTER TABLE lms.ailab_security_attempts ADD CONSTRAINT ailab_security_attempts_answers_check
  CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 65536);
