// Public interface of the ailab module: the ONLY file others may import. One module, four domains (llm, prompt, data, security);
// part 1 builds the shared foundation and the LLM Lab (llm/).
export { type AilabController, createAilabController } from './ailab.controller';
export * from './ailab.errors';
export {
  type AilabGateway,
  createAilabGateway,
  type GatewayRequest,
  type GatewayResult,
} from './ailab.gateway';
export { createAilabHandlers } from './ailab.handlers';
export { type AilabRepository, createAilabRepository } from './ailab.repository';
export { createAilabRoutes } from './ailab.routes';
export { type AilabService, createAilabService } from './ailab.service';
export { createDataController, type DataController } from './data/data.controller';
export { createDataRepository, type DataRepository } from './data/data.repository';
export { createAilabDataRoutes } from './data/data.routes';
export { createDataService, type DataService } from './data/data.service';
export { inspectProject, PARSER_VERSION } from './data/project/inspect';
export { createProjectRepository } from './data/project/project.repository';
export { createProjectService, type ProjectService } from './data/project/project.service';
export { createRagRepository, type RagRepository } from './llm/rag.repository';
export {
  buildRagPrompt,
  citationsOf,
  createRagService,
  NOT_FOUND,
  RAG_SYSTEM,
  type RagService,
} from './llm/rag.service';
export { createSampleService, type SampleService } from './llm/sample.service';
export { bucketOf, levelOf, meanScore, nextStepOf, percentOf } from './progress/levels';
export {
  type AilabProgressController,
  createAilabProgressController,
} from './progress/progress.controller';
export {
  type AilabProgressRepository,
  createAilabProgressRepository,
} from './progress/progress.repository';
export { createAilabProgressRoutes } from './progress/progress.routes';
export {
  type AilabProgressService,
  createAilabProgressService,
} from './progress/progress.service';
export {
  check as checkPromptReply,
  describeExpected,
  redactSecrets,
} from './prompt/checkers';
export { createPromptController, type PromptController } from './prompt/prompt.controller';
export { createPromptRepository, type PromptRepository } from './prompt/prompt.repository';
export { createAilabPromptRoutes } from './prompt/prompt.routes';
export {
  buildDefendSystem,
  createPromptService,
  PROMPT_RUN_QUEUE,
  type PromptService,
} from './prompt/prompt.service';
export { estimateTokens, promptScore } from './prompt/score';
export { CODE_REVIEW_KEY, CODE_REVIEW_VERSION } from './security/code-review';
export { FLAGS_KEY, FLAGS_VERSION, PUZZLE_IDS } from './security/flags';
export {
  createSecurityController,
  type SecurityController,
} from './security/security.controller';
export { SECURITY_DEFINITIONS, securityDefinitionOf } from './security/security.registry';
export { createSecurityRepository, type SecurityRepository } from './security/security.repository';
export { createAilabSecurityRoutes } from './security/security.routes';
export { createSecurityService, type SecurityService } from './security/security.service';
export { createSeededEngine, type SeededEngine } from './seeded/engine';
export { definitionOf, definitions } from './seeded/registry';
export { RETAIL_KEY, RETAIL_VERSION } from './seeded/retail-sales';
export { SOC_KEY, SOC_VERSION } from './seeded/soc-logs';
export type { ChallengeDefinition, GeneratedFile } from './seeded/types';
