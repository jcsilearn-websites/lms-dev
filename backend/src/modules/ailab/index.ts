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
