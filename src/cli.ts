#!/usr/bin/env node
/**
 * CLI for the Camunda Schema Bundler.
 *
 * Usage:
 *   camunda-schema-bundler [options]
 *
 * Modes:
 *   --fetch                   Fetch upstream spec before bundling (default if no --spec-dir)
 *   --spec-dir <path>         Use a local spec directory (skip fetch)
 *
 * Fetch options:
 *   --ref <ref>               Git ref to fetch (default: main)
 *   --repo-url <url>          Git repo URL (default: camunda/camunda)
 *   --output-dir <path>       Directory for fetched spec (default: external-spec/upstream/...)
 *
 * Bundle options:
 *   --entry-file <name>       Entry YAML file name (default: rest-api.yaml)
 *   --output-spec <path>      Output path for bundled JSON spec
 *   --output-metadata <path>  Output path for metadata IR JSON
 *   --output-endpoint-map <path>  Output path for endpoint map JSON
 *   --output-semantic-kinds <path>  Output path for the semantic-kinds.json registry
 *   --deref-path-local        Inline remaining path-local $refs (for Microsoft.OpenApi)
 *   --allow-like-refs         Don't fail on surviving path-local $like refs
 *   --allow-param-refs        Don't fail on surviving path-local $refs in parameters
 *   --allow-response-refs     Don't fail on surviving path-local $refs in responses
 *   --allow-interior-refs     Don't fail on $refs pointing inside a component schema
 *   --allow-ambiguous-inlines Don't fail on ambiguous inline schemas
 *   --allow-inline-tenant-variants  List unnamed tenant union variants as inline:<opId>#<i>
 *   --help                    Show help
 */
import path from 'node:path';
import { bundle } from './bundle.js';
import { fetchSpec, DEFAULT_SPEC_DIR, specDirForRef } from './fetch.js';
import { detectUpstreamRef } from './detect-ref.js';

interface CliArgs {
  fetch: boolean;
  specDir?: string;
  ref?: string;
  autoRef: boolean;
  repoUrl?: string;
  outputDir?: string;
  entryFile?: string;
  outputSpec?: string;
  outputMetadata?: string;
  outputEndpointMap?: string;
  outputSemanticKinds?: string;
  derefPathLocal: boolean;
  allowLikeRefs: boolean;
  allowParamRefs: boolean;
  allowResponseRefs: boolean;
  allowInteriorRefs: boolean;
  allowAmbiguousInlines: boolean;
  allowInlineTenantVariants: boolean;
  skipFetchIfExists: boolean;
  help: boolean;
  version: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    fetch: false,
    autoRef: false,
    derefPathLocal: false,
    allowLikeRefs: false,
    allowParamRefs: false,
    allowResponseRefs: false,
    allowInteriorRefs: false,
    allowAmbiguousInlines: false,
    allowInlineTenantVariants: false,
    skipFetchIfExists: false,
    help: false,
    version: false,
  };

  for (let i = 2; i < argv.length; i++) {
    switch (argv[i]) {
      case '--fetch':
        args.fetch = true;
        break;
      case '--spec-dir':
        args.specDir = argv[++i];
        break;
      case '--ref':
        args.ref = argv[++i];
        break;
      case '--auto-ref':
        args.autoRef = true;
        break;
      case '--repo-url':
        args.repoUrl = argv[++i];
        break;
      case '--output-dir':
        args.outputDir = argv[++i];
        break;
      case '--entry-file':
        args.entryFile = argv[++i];
        break;
      case '--output-spec':
        args.outputSpec = argv[++i];
        break;
      case '--output-metadata':
        args.outputMetadata = argv[++i];
        break;
      case '--output-endpoint-map':
        args.outputEndpointMap = argv[++i];
        break;
      case '--output-semantic-kinds':
        args.outputSemanticKinds = argv[++i];
        break;
      case '--deref-path-local':
        args.derefPathLocal = true;
        break;
      case '--allow-like-refs':
        args.allowLikeRefs = true;
        break;
      case '--allow-param-refs':
        args.allowParamRefs = true;
        break;
      case '--allow-response-refs':
        args.allowResponseRefs = true;
        break;
      case '--allow-interior-refs':
        args.allowInteriorRefs = true;
        break;
      case '--allow-ambiguous-inlines':
        args.allowAmbiguousInlines = true;
        break;
      case '--allow-inline-tenant-variants':
        args.allowInlineTenantVariants = true;
        break;
      case '--skip-fetch-if-exists':
        args.skipFetchIfExists = true;
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--version':
      case '-v':
        args.version = true;
        break;
      default:
        console.error(`Unknown option: ${argv[i]}`);
        process.exit(1);
    }
  }

  return args;
}

const HELP = `
camunda-schema-bundler — Fetch & bundle Camunda multi-file OpenAPI spec

Usage:
  camunda-schema-bundler [options]

Modes:
  --fetch                   Fetch upstream spec before bundling
  --spec-dir <path>         Use existing local spec directory (skip fetch)
  If neither is given, --fetch is assumed.

Fetch options:
  --ref <ref>               Git ref to fetch (branch/tag/SHA, default: main)
  --auto-ref                Auto-detect ref from current git branch:
                              main → main, stable/* → stable/*, other → main
  --repo-url <url>          Git repo URL (default: https://github.com/camunda/camunda.git)
  --output-dir <path>       Local dir for fetched spec (default: external-spec/upstream/...)
  --skip-fetch-if-exists    Skip fetch if the entry file already exists locally

Bundle options:
  --entry-file <name>       Entry YAML file name (default: rest-api.yaml)
  --output-spec <path>      Output path for bundled JSON spec
  --output-metadata <path>  Output path for metadata IR JSON
  --output-endpoint-map <path>  Output path for endpoint map JSON [DEPRECATED — removed in 3.0.0; use OperationSummary.sourceFile in spec-metadata.json]
  --output-semantic-kinds <path>  Output path for the semantic-kinds.json registry (verbatim copy from specDir; skipped if absent)
  --deref-path-local        Inline remaining path-local $refs
  --allow-like-refs         Don't fail on surviving path-local $like refs
  --allow-param-refs        Don't fail on surviving path-local $refs in parameters
  --allow-response-refs     Don't fail on surviving path-local $refs in responses
  --allow-interior-refs     Don't fail on $refs pointing inside a component schema
  --allow-ambiguous-inlines Don't fail when inline schemas match multiple components
  --allow-inline-tenant-variants  List inline union variants with an optional tenantId as
                            'inline:<operationId>#<variantIndex>' instead of failing
                            (for documents served by a cluster, which inline every $ref)
  --help, -h                Show this help
  --version, -v             Show version

Examples:
  # Fetch from upstream and bundle (simplest usage)
  camunda-schema-bundler \\
    --output-spec external-spec/bundled/rest-api.bundle.json \\
    --output-metadata external-spec/bundled/spec-metadata.json

  # Fetch a specific ref
  camunda-schema-bundler --ref stable/8.8 \\
    --output-spec rest-api.bundle.json

  # Use already-fetched spec (no network)
  camunda-schema-bundler \\
    --spec-dir external-spec/upstream/zeebe/gateway-protocol/src/main/proto/v2 \\
    --output-spec external-spec/bundled/rest-api.bundle.json

  # Bundle with path-local deref (for C# / Microsoft.OpenApi)
  camunda-schema-bundler --deref-path-local \\
    --output-spec external-spec/bundled/rest-api.bundle.json

  # Auto-detect upstream ref from current git branch
  camunda-schema-bundler --auto-ref \\
    --output-spec external-spec/bundled/rest-api.bundle.json
`.trim();

async function main(): Promise<void> {
  const args = parseArgs(process.argv);

  if (args.version) {
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    const pkg = require('../package.json') as { version: string };
    console.log(pkg.version);
    return;
  }

  if (args.help) {
    console.log(HELP);
    return;
  }

  let specDir: string;

  if (args.specDir) {
    // Use existing local spec directory
    specDir = args.specDir;
  } else {
    // Resolve the ref: explicit --ref > --auto-ref > default "main"
    let ref = args.ref;
    if (!ref && args.autoRef) {
      const detected = detectUpstreamRef();
      console.log(
        `[camunda-schema-bundler] Auto-ref (${detected.source}): ${detected.ref}` +
          (detected.branch ? ` (branch: ${detected.branch})` : '')
      );
      ref = detected.ref;
    }

    // Fetch mode (explicit --fetch or default when no --spec-dir)
    const resolvedSpecDir = specDirForRef(ref ?? 'main');
    const outputDir =
      args.outputDir ??
      path.join('external-spec', 'upstream', resolvedSpecDir);

    console.log(
      `[camunda-schema-bundler] Fetching spec (ref: ${ref ?? 'main'})...`
    );

    const fetchResult = await fetchSpec({
      ref,
      repoUrl: args.repoUrl,
      outputDir,
      entryFile: args.entryFile,
      skipIfExists: args.skipFetchIfExists,
    });

    if (fetchResult.fetched) {
      console.log(
        `[camunda-schema-bundler] Spec fetched to ${fetchResult.specDir}`
      );
    } else {
      console.log(
        `[camunda-schema-bundler] Spec already exists, skipping fetch`
      );
    }

    specDir = fetchResult.specDir;
  }

  console.log(`[camunda-schema-bundler] Bundling spec from ${specDir}`);

  const result = await bundle({
    specDir,
    entryFile: args.entryFile,
    outputSpec: args.outputSpec,
    outputMetadata: args.outputMetadata,
    outputEndpointMap: args.outputEndpointMap,
    outputSemanticKinds: args.outputSemanticKinds,
    dereferencePathLocalRefs: args.derefPathLocal,
    allowPathLocalLikeRefs: args.allowLikeRefs,
    allowPathLocalParameterRefs: args.allowParamRefs,
    allowPathLocalResponseRefs: args.allowResponseRefs,
    allowComponentInteriorRefs: args.allowInteriorRefs,
    allowAmbiguousInlines: args.allowAmbiguousInlines,
    allowInlineTenantVariants: args.allowInlineTenantVariants,
  });

  console.log(
    `[camunda-schema-bundler] Done: paths=${result.stats.pathCount}, ` +
      `schemas=${result.stats.schemaCount}, ` +
      `augmented=${result.stats.augmentedSchemaCount}`
  );

  if (result.stats.promotedInlineSchemaCount > 0) {
    console.log(
      `[camunda-schema-bundler] Promoted ${result.stats.promotedInlineSchemaCount} inline schemas to named components`
    );
  }

  if (result.stats.freshDedupCount > 0) {
    console.log(
      `[camunda-schema-bundler] Fresh dedup replaced ${result.stats.freshDedupCount} inline duplicates`
    );
  }

  if (result.stats.dereferencedPathLocalRefCount > 0) {
    console.log(
      `[camunda-schema-bundler] Dereferenced ${result.stats.dereferencedPathLocalRefCount} path-local $refs`
    );
  }

  if (result.stats.inlinedPathLocalParameterCount > 0) {
    console.log(
      `[camunda-schema-bundler] Inlined ${result.stats.inlinedPathLocalParameterCount} path-local $refs in parameters arrays`
    );
  }

  if (result.stats.inlinedPathLocalResponseCount > 0) {
    console.log(
      `[camunda-schema-bundler] Inlined ${result.stats.inlinedPathLocalResponseCount} path-local $refs in responses maps`
    );
  }

  if (result.stats.collapsedComponentInteriorRefCount > 0) {
    console.log(
      `[camunda-schema-bundler] Retargeted ${result.stats.collapsedComponentInteriorRefCount} $refs pointing inside component schemas`
    );
  }

  if (result.stats.componentSubtreeRefsCollapsed > 0) {
    console.log(
      `[camunda-schema-bundler] Collapsed ${result.stats.componentSubtreeRefsCollapsed} $refs pointing into component subtrees`
    );
  }

  console.log(
    `[camunda-schema-bundler] Metadata: ` +
      `semanticKeys=${result.metadata.integrity.totalSemanticKeys}, ` +
      `unions=${result.metadata.integrity.totalUnions}, ` +
      `operations=${result.metadata.integrity.totalOperations}, ` +
      `eventuallyConsistent=${result.metadata.integrity.totalEventuallyConsistent}`
  );

  if (args.outputSpec) {
    console.log(`[camunda-schema-bundler] Spec written to ${args.outputSpec}`);
  }
  if (args.outputMetadata) {
    console.log(
      `[camunda-schema-bundler] Metadata written to ${args.outputMetadata}`
    );
  }
  if (args.outputEndpointMap) {
    console.log(
      `[camunda-schema-bundler] Endpoint map written to ${args.outputEndpointMap} (${Object.keys(result.endpointMap).length} endpoints)`
    );
  }
  if (args.outputSemanticKinds) {
    if (result.semanticKinds !== null) {
      console.log(
        `[camunda-schema-bundler] Semantic-kinds registry written to ${args.outputSemanticKinds}`
      );
    } else {
      console.log(
        `[camunda-schema-bundler] No semantic-kinds.json found in specDir; skipping ${args.outputSemanticKinds}`
      );
    }
  }
}

main().catch((err) => {
  console.error('[camunda-schema-bundler] Fatal error:', err.message || err);
  process.exit(1);
});
