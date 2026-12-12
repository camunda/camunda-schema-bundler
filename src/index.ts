/**
 * camunda-schema-bundler
 *
 * Bundle the Camunda multi-file OpenAPI spec into a single JSON file
 * with schema normalization and metadata extraction.
 */
export { bundle } from './bundle.js';
export { fetchSpec, specDirForRef } from './fetch.js';
export { fetchAndBundle } from './fetch-and-bundle.js';
export { detectUpstreamRef } from './detect-ref.js';
export type {
  BundleOptions,
  BundleResult,
  BundleStats,
  ExtractMetadataOptions,
  FetchAndBundleOptions,
  SpecMetadata,
  SemanticKeyEntry,
  UnionEntry,
  UnionBranch,
  ArraySchemaEntry,
  EventuallyConsistentOp,
  OperationSummary,
  OperationQueryParam,
  SchemaConstraints,
  DeprecatedEnumSchemaEntry,
  DeprecatedEnumMemberEntry,
  SemanticProviderEntry,
} from './types.js';
export {
  computeCliNaming,
  splitOperationId,
  kebab,
  placeholderOrder,
  CliNamingError,
  CLI_METHODS,
  CLI_VERBS,
  DEFAULT_CLI_VERBS,
  sortVerbs,
} from './cli-naming.js';
export type {
  OperationCli,
  CliNamingInput,
  CliNamingOptions,
  CliCollisionFallback,
  CliPositionalFact,
  CliInputLocation,
} from './cli-naming.js';
export type { FetchOptions, FetchResult } from './fetch.js';
export {
  hashDirectoryTree,
  listFilesRecursive,
  findPathLocalLikeRefs,
  findPathLocalParameterRefs,
  forEachParameterArray,
  findPathLocalResponseRefs,
  forEachResponsesMap,
} from './helpers.js';
