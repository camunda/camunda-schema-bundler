/**
 * Extract domain metadata (intermediate representation) from the bundled spec.
 *
 * This produces a generator-agnostic IR capturing:
 * - Semantic key types (x-semantic-type, x-semantic-key)
 * - Union/variant types (oneOf/anyOf structures)
 * - Array schemas with bounds
 * - Eventually consistent operations
 * - Operation summaries
 */
import type {
  SpecMetadata,
  SemanticKeyEntry,
  UnionEntry,
  UnionBranch,
  ArraySchemaEntry,
  EventuallyConsistentOp,
  OperationSummary,
  OperationQueryParam,
  OperationParameterDoc,
  SchemaConstraints,
  DeprecatedEnumSchemaEntry,
  DeprecatedEnumMemberEntry,
  SemanticProviderEntry,
  ExtractMetadataOptions,
} from './types.js';
import { computeCliNaming, type CliNamingOptions } from './cli-naming.js';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'] as const;

/**
 * Extract metadata from the bundled OpenAPI spec.
 */
export function extractMetadata(
  spec: Record<string, unknown>,
  schemas: Record<string, unknown>,
  specHash: string,
  sourceFileByOp?: Map<string, string>,
  cliNaming?: CliNamingOptions,
  options: ExtractMetadataOptions = {}
): SpecMetadata {
  const semanticKeys = extractSemanticKeys(schemas);
  const unions = extractUnions(schemas);
  const arrays = extractArraySchemas(schemas);
  const { eventuallyConsistentOps, operations, bodyFields, inputTypes } = extractOperations(
    spec,
    sourceFileByOp,
    !!cliNaming?.facts,
    !!options.allowInlineTenantVariants
  );
  const cliByOp = computeCliNaming(
    operations.map((op, i) => ({
      ...op,
      queryParams: op.queryParams.map((q) => q.name),
      bodyFields: bodyFields[i],
      inputTypes: inputTypes[i],
      bodyContentTypes: op.requestBodyContentTypes,
    })),
    cliNaming
  );
  operations.forEach((op, i) => {
    op.cli = cliByOp[i];
  });
  const deprecatedEnumMembers = extractDeprecatedEnumMembers(schemas);
  const semanticProviders = extractSemanticProviders(schemas);
  const specComponentSchemas = ((spec['components'] as Record<string, unknown> | undefined)?.['schemas'] ??
    {}) as Record<string, unknown>;
  const publishedSchemas = collectReferencedSchemas(operations, specComponentSchemas);

  return {
    schemaVersion: '2.2.0',
    specHash,
    semanticKeys: semanticKeys.sort((a, b) => a.name.localeCompare(b.name)),
    unions: unions.sort((a, b) => a.name.localeCompare(b.name)),
    arrays: arrays.sort((a, b) => a.name.localeCompare(b.name)),
    eventuallyConsistentOps,
    operations,
    deprecatedEnumMembers: deprecatedEnumMembers.sort((a, b) => a.schemaName.localeCompare(b.schemaName)),
    semanticProviders: semanticProviders.sort((a, b) => a.schemaName.localeCompare(b.schemaName)),
    schemas: publishedSchemas,
    integrity: {
      totalSemanticKeys: semanticKeys.length,
      totalUnions: unions.length,
      totalOperations: operations.length,
      totalEventuallyConsistent: eventuallyConsistentOps.length,
      totalDeprecatedEnumSchemas: deprecatedEnumMembers.length,
      totalSemanticProviders: semanticProviders.length,
      totalSchemas: Object.keys(publishedSchemas).length,
    },
  };
}

function toStableId(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/_/g, '-')
    .toLowerCase();
}

function extractConstraints(obj: Record<string, unknown>): SchemaConstraints {
  const c: SchemaConstraints = {};
  if (typeof obj['pattern'] === 'string') c.pattern = obj['pattern'];
  if (typeof obj['minLength'] === 'number') c.minLength = obj['minLength'];
  if (typeof obj['maxLength'] === 'number') c.maxLength = obj['maxLength'];
  if (typeof obj['format'] === 'string') c.format = obj['format'];
  return c;
}

function mergeConstraints(
  target: SchemaConstraints,
  extra: SchemaConstraints
): void {
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined)
      (target as Record<string, unknown>)[k] = v;
  }
}

/**
 * Resolve the effective scalar `type` of a (possibly `allOf`-composed) schema,
 * following a `$ref` to `LongKey` (which is `type: string`). Returns the
 * discovered scalar type, or `undefined` when no explicit type is present.
 *
 * Used to gate semantic-key classification: SDKs model semantic keys as branded
 * strings (`CamundaKey<T>`), so a schema tagged with `x-semantic-type`/
 * `x-semantic-key` whose resolved type is non-string (e.g. the client-minted
 * `IterationId`, `type: integer`) must not be treated as a string key.
 */
function resolveScalarType(
  schema: Record<string, unknown>,
  schemas: Record<string, unknown>
): string | undefined {
  if (typeof schema['type'] === 'string') return schema['type'] as string;

  if (Array.isArray(schema['allOf'])) {
    for (const part of schema['allOf'] as Record<string, unknown>[]) {
      if (typeof part['type'] === 'string') return part['type'] as string;
      const ref = part['$ref'];
      if (typeof ref === 'string') {
        const refName = ref.split('/').pop();
        const target =
          refName && (schemas[refName] as Record<string, unknown> | undefined);
        if (target && typeof target['type'] === 'string')
          return target['type'] as string;
      }
    }
  }

  return undefined;
}

function extractSemanticKeys(
  schemas: Record<string, unknown>
): SemanticKeyEntry[] {
  const keys: SemanticKeyEntry[] = [];
  const longKey = schemas['LongKey'] as Record<string, unknown> | undefined;

  for (const [name, rawSchema] of Object.entries(schemas)) {
    if (name === 'LongKey' || name === 'CamundaKey') continue;

    const schema = rawSchema as Record<string, unknown>;
    const isAllOf = Array.isArray(schema['allOf']);
    const isOneOf = Array.isArray(schema['oneOf']);
    const isAnyOf = Array.isArray(schema['anyOf']);

    // Skip unions — handled separately
    if (isOneOf || isAnyOf) continue;

    const semanticKey =
      schema['x-semantic-key'] === true || !!schema['x-semantic-type'];
    if (!semanticKey) continue;

    // Semantic keys are modelled by the SDKs as branded *strings*
    // (CamundaKey<T>). A schema tagged with x-semantic-type/x-semantic-key
    // whose resolved type is a non-string scalar (e.g. the client-minted
    // `IterationId`, type: integer) is not a string key and must be left as a
    // plain numeric/boolean type — otherwise the generators emit string-typed
    // brand helpers over a numeric alias, producing a type error downstream.
    const resolvedType = resolveScalarType(schema, schemas);
    if (resolvedType && resolvedType !== 'string') continue;

    let includesLongKeyRef = false;
    const constraints: SchemaConstraints = {};
    let inlineFragments = 0;
    let schemaKind: SemanticKeyEntry['composition']['schemaKind'] = 'inline';
    const description = schema['description'] as string | undefined;
    let examples: string[] | undefined;

    if (schema['example']) examples = [String(schema['example'])];

    if (isAllOf) {
      schemaKind = 'allOf';
      for (const part of schema['allOf'] as Record<string, unknown>[]) {
        if (part['$ref'] === '#/components/schemas/LongKey')
          includesLongKeyRef = true;
        if (!part['$ref']) {
          inlineFragments++;
          mergeConstraints(constraints, extractConstraints(part));
          if (part['example'])
            (examples ??= []).push(String(part['example']));
        }
      }
    } else {
      mergeConstraints(constraints, extractConstraints(schema));
    }

    // Inherit LongKey constraints when schema is a pure ref alias
    if (includesLongKeyRef && Object.keys(constraints).length === 0 && longKey) {
      mergeConstraints(constraints, extractConstraints(longKey));
    }

    let category: SemanticKeyEntry['category'] = 'system-key';
    if (/Cursor$/i.test(name)) category = 'cursor';
    else if (/Id$/i.test(name)) category = 'model-id';
    else if (!includesLongKeyRef && !constraints.pattern) category = 'other';

    keys.push({
      name,
      semanticType: (schema['x-semantic-type'] as string) || name,
      category,
      description,
      composition: {
        schemaKind,
        refs: includesLongKeyRef ? ['LongKey'] : [],
        inlineFragments,
      },
      constraints,
      examples,
      extensions: {
        'x-semantic-type': schema['x-semantic-type'] as string | undefined,
        'x-semantic-key': schema['x-semantic-key'] as boolean | undefined,
      },
      flags: {
        semanticKey,
        includesLongKeyRef,
        deprecated: !!schema['deprecated'],
      },
      stableId: toStableId(name),
    });
  }

  return keys;
}

function extractUnions(schemas: Record<string, unknown>): UnionEntry[] {
  const unions: UnionEntry[] = [];

  for (const [name, rawSchema] of Object.entries(schemas)) {
    const schema = rawSchema as Record<string, unknown>;
    const isOneOf = Array.isArray(schema['oneOf']);
    const isAnyOf = Array.isArray(schema['anyOf']);

    if (!isOneOf && !isAnyOf) continue;

    const list = (schema['oneOf'] || schema['anyOf']) as Record<
      string,
      unknown
    >[];
    const branches: UnionBranch[] = [];

    for (const b of list) {
      if (b['$ref']) {
        const refName = (b['$ref'] as string).split('/').pop()!;
        branches.push({ branchType: 'ref', ref: refName });
      } else if (Array.isArray(b['allOf'])) {
        const compRefs: string[] = [];
        for (const part of b['allOf'] as Record<string, unknown>[]) {
          if (part['$ref'])
            compRefs.push((part['$ref'] as string).split('/').pop()!);
        }
        branches.push({ branchType: 'composed', refs: compRefs });
      } else if (b['type'] === 'string' && b['format'] === 'uuid') {
        branches.push({
          branchType: 'uuid',
          constraints: { format: 'uuid' },
        });
      } else {
        branches.push({ branchType: 'other' });
      }
    }

    const allRefs = branches.every((br) => br.branchType === 'ref');
    unions.push({
      name,
      kind: allRefs ? 'union-wrapper' : 'hybrid-union',
      description: schema['description'] as string | undefined,
      branches,
      stableId: toStableId(name),
    });
  }

  return unions;
}

function extractArraySchemas(
  schemas: Record<string, unknown>
): ArraySchemaEntry[] {
  const arrays: ArraySchemaEntry[] = [];

  for (const [name, rawSchema] of Object.entries(schemas)) {
    const schema = rawSchema as Record<string, unknown>;
    if (schema['type'] !== 'array') continue;

    const items = schema['items'] as Record<string, unknown> | undefined;
    arrays.push({
      name,
      itemRef: items?.['$ref']
        ? String(items['$ref']).split('/').pop()
        : undefined,
      itemType: items?.['type'] as string | undefined,
      minItems:
        typeof schema['minItems'] === 'number'
          ? schema['minItems']
          : undefined,
      maxItems:
        typeof schema['maxItems'] === 'number'
          ? schema['maxItems']
          : undefined,
      uniqueItems: !!schema['uniqueItems'],
    });
  }

  return arrays;
}

function extractDeprecatedEnumMembers(
  schemas: Record<string, unknown>
): DeprecatedEnumSchemaEntry[] {
  const results: DeprecatedEnumSchemaEntry[] = [];

  for (const [name, rawSchema] of Object.entries(schemas)) {
    const schema = rawSchema as Record<string, unknown>;
    const deprecatedList = schema['x-deprecated-enum-members'];
    if (!Array.isArray(deprecatedList) || deprecatedList.length === 0) continue;

    const enumValues = Array.isArray(schema['enum'])
      ? (schema['enum'] as string[])
      : [];

    const deprecatedMembers: DeprecatedEnumMemberEntry[] = [];
    for (const entry of deprecatedList) {
      if (!entry || typeof entry !== 'object') continue;
      const memberName = (entry as Record<string, unknown>)['name'];
      const version = (entry as Record<string, unknown>)['deprecatedInVersion'];
      if (typeof memberName === 'string') {
        deprecatedMembers.push({
          name: memberName,
          deprecatedInVersion: typeof version === 'string' ? version : 'unknown',
        });
      }
    }

    if (deprecatedMembers.length > 0) {
      results.push({
        schemaName: name,
        enumValues,
        deprecatedMembers,
        stableId: toStableId(name),
      });
    }
  }

  return results;
}

function extractSemanticProviders(
  schemas: Record<string, unknown>
): SemanticProviderEntry[] {
  const results: SemanticProviderEntry[] = [];

  for (const [name, rawSchema] of Object.entries(schemas)) {
    const schema = rawSchema as Record<string, unknown>;
    const providers = schema['x-semantic-provider'];
    if (!Array.isArray(providers) || providers.length === 0) continue;

    const validProviders = providers.filter(
      (p): p is string => typeof p === 'string'
    );
    if (validProviders.length === 0) continue;

    results.push({
      schemaName: name,
      providers: validProviders,
      stableId: toStableId(name),
    });
  }

  return results;
}

function extractOperations(
  spec: Record<string, unknown>,
  sourceFileByOp?: Map<string, string>,
  /** Resolve declared input schema types (only needed for `cliNaming.facts`). */
  collectTypes = false,
  allowInlineTenantVariants = false
): {
  eventuallyConsistentOps: EventuallyConsistentOp[];
  operations: OperationSummary[];
  /** Per operation (same index): top-level request body property names. */
  bodyFields: string[][];
  /** Per operation (same index): declared schema types per input, keyed `<in>:<name>`. */
  inputTypes: Record<string, string[]>[];
} {
  const eventuallyConsistentOps: EventuallyConsistentOp[] = [];
  const operations: OperationSummary[] = [];
  const bodyFields: string[][] = [];
  const inputTypes: Record<string, string[]>[] = [];

  const paths = spec['paths'] as Record<string, unknown> | undefined;
  if (!paths) return { eventuallyConsistentOps, operations, bodyFields, inputTypes };

  const componentSchemas = (
    (spec['components'] as Record<string, unknown> | undefined)?.['schemas'] as
      | Record<string, unknown>
      | undefined
  ) ?? {};
  const componentRequestBodies = (
    (spec['components'] as Record<string, unknown> | undefined)?.[
      'requestBodies'
    ] as Record<string, unknown> | undefined
  ) ?? {};
  const componentResponses = (
    (spec['components'] as Record<string, unknown> | undefined)?.[
      'responses'
    ] as Record<string, unknown> | undefined
  ) ?? {};

  const componentParameters = (
    (spec['components'] as Record<string, unknown> | undefined)?.[
      'parameters'
    ] as Record<string, unknown> | undefined
  ) ?? {};

  for (const [pathStr, pathItem] of Object.entries(paths)) {
    // `x-*` keys of the Paths Object are opaque extension data, not paths.
    if (pathStr.startsWith('x-')) continue;
    if (!pathItem || typeof pathItem !== 'object') continue;
    const pathObj = pathItem as Record<string, unknown>;
    const pathItemParams = (pathObj['parameters'] as Record<string, unknown>[] | undefined) ?? [];

    for (const method of HTTP_METHODS) {
      const op = pathObj[method] as Record<string, unknown> | undefined;
      if (!op) continue;

      const operationId = (op['operationId'] as string) || `${method}_${pathStr}`;
      const tags = (op['tags'] as string[]) || [];
      const summary = op['summary'] as string | undefined;
      const description = op['description'] as string | undefined;

      const ecValue = op['x-eventually-consistent'];
      const eventuallyConsistent = ecValue === true;

      // Parameters
      // Path Item parameters apply to every operation; an operation-level
      // parameter with the same (name, in) overrides the inherited one.
      const merged = new Map<string, Record<string, unknown>>();
      for (const raw of [...pathItemParams, ...((op['parameters'] as Record<string, unknown>[] | undefined) ?? [])]) {
        const ref = raw?.['$ref'];
        if (typeof ref === 'string' && !ref.startsWith('#/components/parameters/')) {
          // Only reachable when the bundle ran with allowPathLocalParameterRefs,
          // which deliberately leaves such refs in place: nothing to inspect.
          continue;
        }
        const p = resolveParameterRefChain(raw, componentParameters, `${method.toUpperCase()} ${pathStr}`);
        merged.set(`${String(p['in'])}\0${String(p['name'])}`, p);
      }
      const rawParams = [...merged.values()];
      const opInputTypes: Record<string, string[]> = {};
      const pathParams: string[] = [];
      const queryParams: OperationQueryParam[] = [];
      const parameters: OperationParameterDoc[] = [];
      for (const p of rawParams) {
        const pIn = p['in'] as string | undefined;
        const pName = p['name'] as string | undefined;
        if (!pName) continue;
        if (pIn !== 'path' && pIn !== 'query') continue;
        const doc = parameterDoc(p, pName, `${method.toUpperCase()} ${pathStr} parameter ${pName}`);
        parameters.push({ name: pName, in: pIn, ...doc });
        if (pIn === 'path') pathParams.push(pName);
        else queryParams.push({ name: pName, ...doc });
        if (collectTypes) opInputTypes[`${pIn}:${pName}`] = schemaTypes(
          parameterSchema(p, `${method.toUpperCase()} ${pathStr} parameter ${pName}`),
          componentSchemas,
          `${method.toUpperCase()} ${pathStr} parameter ${pName}`
        );
      }

      const hasRequestBody = !!op['requestBody'];
      let requestBodyUnion = false;
      const requestBodyUnionRefs: string[] = [];
      let optionalTenantIdInBody = false;
      const optionalTenantIdInBodyVariants: string[] = [];
      let optionalTenantIdsInBody = false;
      const requestBodyContentTypes: string[] = [];
      let requestBodySchemaRef: string | undefined;
      const opBodyFields = new Map<string, Set<string>>();

      if (hasRequestBody) {
        // Resolve `requestBody` itself if it points at
        // `#/components/requestBodies/...` so that the rest of this block
        // sees the actual content map.
        const rb = resolveComponentRefChain(
          op['requestBody'] as Record<string, unknown>,
          componentRequestBodies,
          REQUEST_BODY_REF_PREFIX,
          'requestBody',
          `${method.toUpperCase()} ${pathStr}`,
          true
        );
        const content = rb?.['content'] as Record<string, unknown> | undefined;
        if (content) {
          for (const ct of Object.keys(content)) {
            requestBodyContentTypes.push(ct);
          }
          // First content entry whose schema is a $ref wins. Inline schemas
          // do not block later $ref entries.
          for (const mediaObj of Object.values(content)) {
            const media = mediaObj as Record<string, unknown> | undefined;
            const rawSchema = media?.['schema'] as Record<string, unknown> | undefined;
            const ref = rawSchema?.['$ref'];
            if (typeof ref === 'string') {
              requestBodySchemaRef = schemaRefNameOf(ref, `${method.toUpperCase()} ${pathStr} requestBody`);
              break;
            }
          }
          // Body fields come from EVERY media type with a schema (form-urlencoded,
          // xml, vendor types, ...). A media-type filter here would hide fields,
          // so an explicit positional naming one of them could silently resolve
          // to a same-named query parameter instead of being reported ambiguous.
          for (const mediaObj of Object.values(content)) {
            const media = mediaObj as Record<string, unknown> | undefined;
            const rawSchema = media?.['schema'] as Record<string, unknown> | undefined;
            if (!rawSchema) continue;
            // Pass the raw schema: an OpenAPI 3.1 `$ref` may carry sibling
            // keywords (e.g. `properties`) that also contribute fields.
            collectBodyFields(rawSchema, componentSchemas, opBodyFields, new Set(), collectTypes);
          }
          // Check all JSON-like content types
          for (const [contentType, mediaObj] of Object.entries(content)) {
            if (!/json|octet|multipart|text\//i.test(contentType)) continue;
            const media = mediaObj as Record<string, unknown> | undefined;
            const rawSchema = media?.['schema'] as Record<string, unknown> | undefined;
            if (!rawSchema) continue;

            // Resolve top-level $ref to get the actual schema (e.g. { $ref: '...Instruction' } → the Instruction schema)
            const schema = resolveSchemaRef(rawSchema, componentSchemas, `${method.toUpperCase()} ${pathStr} requestBody`);

            const variants = (schema['oneOf'] || schema['anyOf']) as
              | Record<string, unknown>[]
              | undefined;
            if (Array.isArray(variants) && variants.length > 1) {
              requestBodyUnion = true;
              for (const v of variants) {
                if (v['$ref'] && typeof v['$ref'] === 'string') {
                  const refName = schemaRefNameOf(v['$ref'] as string, `${method.toUpperCase()} ${pathStr} requestBody union`);
                  if (refName !== undefined) requestBodyUnionRefs.push(refName);
                }
              }
            }
            // optionalTenantIdInBody: true only if tenantId is optional for
            // EVERY instance. hasOptionalTenantId evaluates the schema's own
            // union itself (each branch under the wrapper's constraints,
            // every branch validated before aggregating), so the wrapper is
            // walked exactly once.
            if (hasOptionalTenantId(schema, componentSchemas)) {
              optionalTenantIdInBody = true;
            }
            for (const v of tenantIdVariants(rawSchema, componentSchemas, operationId, allowInlineTenantVariants)) {
              if (!optionalTenantIdInBodyVariants.includes(v)) optionalTenantIdInBodyVariants.push(v);
            }
            if (
              // rawSchema, not the pre-resolved schema: OpenAPI 3.1 allows
              // constraints beside a top-level $ref, and the strict walker
              // follows the $ref while keeping those siblings.
              hasOptionalTenantId(rawSchema, componentSchemas, 'tenantIds', 'optionalTenantIdsInBody')
            ) {
              optionalTenantIdsInBody = true;
            }
          }
        }
      }

      const bodyOnly = hasRequestBody && pathParams.length === 0 && queryParams.length === 0;

      // Success response: pick the lowest 2xx status, then look for an
      // application/json schema $ref under it.
      let successStatus: number | undefined;
      let successResponseSchemaRef: string | undefined;
      const responses = op['responses'] as Record<string, unknown> | undefined;
      if (responses) {
        const statuses = Object.keys(responses)
          .map((k) => ({ key: k, num: Number(k) }))
          .filter(({ num }) => Number.isInteger(num) && num >= 200 && num < 300)
          .sort((a, b) => a.num - b.num);
        if (statuses.length > 0) {
          successStatus = statuses[0].num;
          // Resolve `responses[<status>]` if it points at
          // `#/components/responses/...` so a factored-out response still
          // exposes its content schema $ref.
          const resp = resolveComponentRefChain(
            responses[statuses[0].key] as Record<string, unknown> | undefined,
            componentResponses,
            RESPONSE_REF_PREFIX,
            'response',
            `${method.toUpperCase()} ${pathStr} response ${statuses[0].key}`,
            true
          );
          const respContent = resp?.['content'] as
            | Record<string, unknown>
            | undefined;
          if (respContent) {
            const json = respContent['application/json'] as
              | Record<string, unknown>
              | undefined;
            const schema = json?.['schema'] as
              | Record<string, unknown>
              | undefined;
            const ref = schema?.['$ref'];
            if (typeof ref === 'string') {
              successResponseSchemaRef = schemaRefNameOf(ref, `${method.toUpperCase()} ${pathStr} response ${statuses[0].key}`);
            }
          }
        }
      }

      // Vendor extensions: pass through every x-* key on the operation.
      // Deep-clone object/array values so the metadata IR stays independent
      // of the bundled spec (mutating one must not affect the other).
      let vendorExtensions: Record<string, unknown> | undefined;
      for (const k of Object.keys(op)) {
        if (k.startsWith('x-')) {
          if (!vendorExtensions) vendorExtensions = {};
          const v = op[k];
          vendorExtensions[k] =
            v !== null && typeof v === 'object' ? structuredClone(v) : v;
        }
      }

      const sourceFile = sourceFileByOp?.get(`${method} ${pathStr}`) ?? '';

      bodyFields.push([...opBodyFields.keys()].sort());
      for (const [name, types] of opBodyFields) opInputTypes[`body:${name}`] = [...types].sort();
      inputTypes.push(opInputTypes);
      operations.push({
        operationId,
        path: pathStr,
        method,
        tags,
        summary,
        description,
        eventuallyConsistent,
        hasRequestBody,
        requestBodyUnion,
        bodyOnly,
        pathParams,
        queryParams,
        parameters,
        requestBodyUnionRefs,
        optionalTenantIdInBody,
        optionalTenantIdInBodyVariants,
        optionalTenantIdsInBody,
        sourceFile,
        requestBodyContentTypes,
        requestBodySchemaRef,
        successResponseSchemaRef,
        successStatus,
        vendorExtensions,
      });

      if (eventuallyConsistent) {
        eventuallyConsistentOps.push({
          operationId,
          path: pathStr,
          method,
          tags,
        });
      }
    }
  }

  return { eventuallyConsistentOps, operations, bodyFields, inputTypes };
}

/**
 * Names of the request-body schemas that carry an optional top-level
 * `tenantId`: for a union body, each `oneOf`/`anyOf` variant evaluated under
 * the wrapper's own constraints; for a non-union body, the body schema itself.
 *
 * Throws when a schema that carries an optional `tenantId` has no component
 * name (inline variant or inline body): it cannot be listed, and dropping it
 * would silently skip default-tenant injection in the SDKs.
 *
 * With `allowInlineTenantVariants`, an inline union variant is listed as the
 * placeholder `inline:<operationId>#<variantIndex>` instead of throwing, so the
 * list stays non-empty and SDKs keep injecting the default tenant.
 */
function tenantIdVariants(
  rawSchema: Record<string, unknown>,
  componentSchemas: Record<string, unknown>,
  operationId: string,
  allowInlineTenantVariants = false
): string[] {
  // Evaluate the raw body schema so OpenAPI 3.1 constraints beside a
  // top-level $ref (e.g. `{ $ref: ById, required: [tenantId] }`) still apply.
  const schema = rawSchema;
  const refName = (s: Record<string, unknown>): string | undefined =>
    typeof s['$ref'] === 'string' ? decodeSchemaRefName(s['$ref'] as string) : undefined;
  const flag = 'optionalTenantIdInBodyVariants';
  // Unions are discovered through component aliases and `allOf` members, not
  // only on the body schema itself, so `Alias -> U -> oneOf(...)` and
  // `allOf: [U, ...]` still list their qualifying variants.
  const unions = conjunctiveUnions(schema, componentSchemas, flag);
  // A union is "direct" when it sits on the body schema or on the component
  // its top-level $ref names; those branches are listed per variant.
  const isUnion = (n: Record<string, unknown>) =>
    Array.isArray(n['oneOf']) || Array.isArray(n['anyOf']);
  const topRef = schema['$ref'];
  const direct =
    isUnion(schema) ||
    (typeof topRef === 'string' && isUnion(followSchemaRef(topRef, [], componentSchemas, flag)));
  // An indirect union (behind an alias or inside allOf) whose every branch
  // qualifies makes the body itself qualify unconditionally: list the body.
  if (
    unions.length === 0 ||
    (!direct && hasOptionalTenantId(schema, componentSchemas, 'tenantId', flag))
  ) {
    if (!hasOptionalTenantId(schema, componentSchemas, 'tenantId', flag)) return [];
    const name = refName(rawSchema);
    // An inline body (e.g. createDeployment's multipart form) has no schema
    // name to list. It needs none: the body qualifies unconditionally, which
    // optionalTenantIdInBody already reports, so SDKs inject on that flag.
    // Names are only needed to tell union variants apart.
    return name ? [name] : [];
  }
  const perUnion: string[][] = [];
  for (const { key, branches } of unions) {
    const out: string[] = [];
    for (const [index, branch] of branches.entries()) {
      if (!branch || typeof branch !== 'object') {
        throw new Error(
          `Operation ${operationId}: request body ${key} has a non-object variant ` +
            `while computing ${flag}`
        );
      }
      const b = branch as Record<string, unknown>;
      // Evaluate the whole body with this union pinned to `b`: every
      // enclosing constraint (wrapper, alias, allOf siblings) still applies.
      const pin = { branches, branch: b };
      if (!hasOptionalTenantId(schema, componentSchemas, 'tenantId', flag, pin)) continue;
      let name = refName(b);
      if (!name && allowInlineTenantVariants) name = `inline:${operationId}#${index}`;
      if (!name) {
        throw new Error(
          `Operation ${operationId}: inline ${key} variant of the request body carries ` +
            `an optional tenantId but has no component schema name to list in ${flag}. ` +
            `Set allowInlineTenantVariants (--allow-inline-tenant-variants) to list it ` +
            `as 'inline:${operationId}#${index}' instead`
        );
      }
      if (!out.includes(name)) out.push(name);
    }
    perUnion.push(out);
  }
  // Pinning one union's branch evaluates it under EVERY combination of the
  // other unions, so a single union's qualifying set is sound on its own. When
  // several unions each have qualifying variants a flat list is ambiguous.
  const qualifying = perUnion.filter((o) => o.length > 0);
  if (qualifying.length > 1) {
    throw new Error(
      `Operation ${operationId}: request body reaches multiple unions ` +
        `(${unions.map((u) => u.key).join(', ')}) with variants carrying an optional ` +
        `tenantId; cannot list a single variant set in ${flag}`
    );
  }
  return qualifying[0] ?? [];
}

const SCHEMA_REF_PREFIX = '#/components/schemas/';

/**
 * Decode the component name of a `#/components/schemas/<name>` `$ref`.
 * RFC 6901 §6: URI-decode the fragment FIRST, then unescape pointer tokens —
 * so `Base%2EName` → `Base.Name`, `Org~1Schema` → `Org/Schema`, `%7E1` → `/`.
 * Returns undefined for anything else (other buckets, interior pointers).
 */
function decodeSchemaRefName(ref: string): string | undefined {
  return decodeComponentRefName(ref, SCHEMA_REF_PREFIX);
}

/** Decode `<prefix><name>` per RFC 6901 §6 (see decodeSchemaRefName). */
function decodeComponentRefName(ref: string, prefix: string): string | undefined {
  if (!ref.startsWith(prefix)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(ref.slice(prefix.length));
  } catch {
    throw new Error(`Malformed percent-encoding in $ref '${ref}'`);
  }
  if (decoded.includes('/')) return undefined;
  return decoded.replace(/~1/g, '/').replace(/~0/g, '~');
}

const PARAMETER_REF_PREFIX = '#/components/parameters/';
const REQUEST_BODY_REF_PREFIX = '#/components/requestBodies/';
const RESPONSE_REF_PREFIX = '#/components/responses/';

/**
 * Resolve an object that may be a (chain of) `<prefix><name>` `$ref`s into
 * `bucket` to its terminal object. Names are decoded per RFC 6901. A dangling
 * bucket entry, a cyclic chain or a non-local ref throws. A local pointer
 * outside the bucket (path-local or interior, only left in place under an
 * explicit bundler bypass option) returns undefined when `allowForeign` is set.
 */
function resolveComponentRefChain(
  raw: Record<string, unknown> | undefined,
  bucket: Record<string, unknown>,
  prefix: string,
  kind: string,
  where: string,
  allowForeign = false
): Record<string, unknown> | undefined {
  const chain: string[] = [];
  let node = raw;
  while (node && typeof node === 'object' && typeof node['$ref'] === 'string') {
    const ref = node['$ref'] as string;
    if (chain.includes(ref)) {
      throw new Error(`Cyclic ${kind} $ref chain in ${where}: ${[...chain, ref].join(' -> ')}`);
    }
    chain.push(ref);
    const name = decodeComponentRefName(ref, prefix);
    if (name === undefined && allowForeign && ref.startsWith('#/') && !ref.startsWith(prefix)) {
      return undefined;
    }
    node = name !== undefined ? (bucket[name] as Record<string, unknown> | undefined) : undefined;
  }
  if (!node || typeof node !== 'object') {
    throw new Error(
      `Unresolved ${kind} $ref '${chain.join(' -> ') || String(raw)}' in ${where}: ` +
        `expected a resolvable ${prefix}<name> entry`
    );
  }
  return node;
}

function resolveParameterRefChain(
  raw: Record<string, unknown> | undefined,
  componentParameters: Record<string, unknown>,
  where: string
): Record<string, unknown> {
  const resolved = resolveComponentRefChain(raw, componentParameters, PARAMETER_REF_PREFIX, 'parameter', where)!;
  // OpenAPI 3.1 Reference Objects may override `description`; the reference
  // closest to the use site wins. Every override in the chain is validated,
  // not only the winning one, so a malformed deeper override still throws.
  let override: string | undefined;
  let node = raw;
  while (node && typeof node === 'object' && typeof node['$ref'] === 'string') {
    const d = node['description'];
    if (d !== undefined) {
      if (typeof d !== 'string') {
        throw new Error(`${where}: parameter $ref '${String(node['$ref'])}' description override must be a string`);
      }
      if (override === undefined) override = d;
    }
    const ref = node['$ref'] as string;
    const name = decodeComponentRefName(ref, PARAMETER_REF_PREFIX);
    node = name !== undefined ? (componentParameters[name] as Record<string, unknown> | undefined) : undefined;
  }
  return override === undefined ? resolved : { ...resolved, description: override };
}

/**
 * Component name of a schema `$ref`, or undefined when the ref is a local
 * pointer that names no component schema (an interior or path-local pointer,
 * which the bundler only leaves in place under an explicit bypass option).
 * Anything that is not a local `#/` pointer throws.
 */
function schemaRefNameOf(ref: string, where: string): string | undefined {
  if (!ref.startsWith('#/')) {
    throw new Error(`Unsupported schema $ref '${ref}' in ${where}: expected a local #/ pointer`);
  }
  return decodeSchemaRefName(ref);
}

/**
 * Resolve a `#/components/schemas/<name>` `$ref`, throwing on an unresolvable
 * or interior pointer, or on a cyclic chain: either means the flag cannot be
 * computed, and guessing would silently change SDK behaviour.
 */
function followSchemaRef(
  ref: string,
  chain: string[],
  componentSchemas: Record<string, unknown>,
  flag: string
): Record<string, unknown> {
  if (chain.includes(ref)) {
    throw new Error(`Cyclic $ref chain while computing ${flag}: ${[...chain, ref].join(' -> ')}`);
  }
  const name = decodeSchemaRefName(ref);
  const target = name !== undefined ? componentSchemas[name] : undefined;
  if (!target || typeof target !== 'object') {
    throw new Error(
      `$ref ${ref} does not resolve to a component schema while ` +
        `computing ${flag} (chain: ${[...chain, ref].join(' -> ')})`
    );
  }
  return target as Record<string, unknown>;
}

interface ConjunctiveUnion {
  key: 'oneOf' | 'anyOf';
  branches: unknown[];
}

/**
 * Every `oneOf`/`anyOf` array that applies conjunctively to `schema` — on the
 * schema itself or reached through its `$ref` aliases and `allOf` members
 * (not through union branches). Arrays are returned by identity so they can
 * be pinned in `hasOptionalTenantId`.
 */
function conjunctiveUnions(
  schema: Record<string, unknown>,
  componentSchemas: Record<string, unknown>,
  flag: string
): ConjunctiveUnion[] {
  const out: ConjunctiveUnion[] = [];
  const visit = (node: Record<string, unknown>, chain: string[]): void => {
    const ownRef = node['$ref'];
    if (typeof ownRef === 'string') {
      visit(followSchemaRef(ownRef, chain, componentSchemas, flag), [...chain, ownRef]);
    }
    const allOf = node['allOf'];
    if (Array.isArray(allOf)) {
      for (const m of allOf) {
        if (m && typeof m === 'object') visit(m as Record<string, unknown>, chain);
      }
    }
    // A schema may carry both `oneOf` and `anyOf`; both apply conjunctively.
    for (const key of ['oneOf', 'anyOf'] as const) {
      const arr = node[key];
      if (Array.isArray(arr) && !out.some((u) => u.branches === arr)) {
        out.push({ key, branches: arr });
      }
    }
  };
  visit(schema, []);
  return out;
}

/**
 * Resolve a schema `$ref` for input-type/body-field collection: a named
 * component (`#/components/schemas/<name>`) or a pointer into one
 * (`#/components/schemas/<name>/properties/id`, as left in place by
 * `allowComponentInteriorRefs`). The fragment is percent-decoded, then
 * RFC 6901-unescaped. Boolean schema targets resolve to `{}`; any other,
 * dangling or non-object target throws, as does a cyclic chain.
 */
function followSchemaPointer(
  ref: string,
  chain: string[],
  componentSchemas: Record<string, unknown>,
  flag: string
): Record<string, unknown> {
  if (chain.includes(ref)) {
    throw new Error(`Cyclic $ref chain while computing ${flag}: ${[...chain, ref].join(' -> ')}`);
  }
  const fail = (): never => {
    throw new Error(
      `$ref ${ref} does not resolve to a component schema (or a schema inside one) while ` +
        `computing ${flag} (chain: ${[...chain, ref].join(' -> ')})`
    );
  };
  if (!ref.startsWith(SCHEMA_REF_PREFIX)) fail();
  // RFC 6901 §6: percent-decode the URI fragment first, then split into tokens and unescape ~1/~0.
  let pointer: string;
  try {
    pointer = decodeURIComponent(ref.slice(SCHEMA_REF_PREFIX.length));
  } catch {
    throw new Error(`Malformed percent-encoding in $ref '${ref}'`);
  }
  let node: unknown = componentSchemas;
  for (const raw of pointer.split('/')) {
    const tok = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!node || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, tok)) fail();
    node = (node as Record<string, unknown>)[tok];
  }
  // OpenAPI 3.1 boolean schemas (`true`/`false`) are valid targets; they carry no types or fields.
  if (typeof node === 'boolean') return {};
  if (!node || typeof node !== 'object' || Array.isArray(node)) fail();
  return node as Record<string, unknown>;
}

/**
 * Declared `type` values of a schema, through its `$ref` chain and every
 * `allOf`/`oneOf`/`anyOf` member (throws on cyclic or dangling refs).
 */
function schemaTypes(
  start: Record<string, unknown> | boolean | undefined,
  componentSchemas: Record<string, unknown>,
  where: string
): string[] {
  const types = new Set<string>();
  // Shared composition members (diamonds) are visited once: only the union of
  // types matters, and re-walking them is exponential in nesting depth. Cycles
  // are tracked by object identity on the active path, so equivalent pointer
  // spellings (`%41` vs `A`) or interior pointers back into an active schema
  // still throw instead of being short-circuited as already seen.
  const done = new Set<object>();
  const active = new Set<object>();
  const visit = (node: unknown, chain: string[]): void => {
    if (!node || typeof node !== 'object') return;
    if (active.has(node)) {
      throw new Error(`Cyclic schema reference while computing schema types of ${where}: ${chain.join(' -> ')}`);
    }
    if (done.has(node)) return;
    active.add(node);
    const n = node as Record<string, unknown>;
    const t = n['type'];
    if (typeof t === 'string') types.add(t);
    else if (Array.isArray(t)) for (const x of t) if (typeof x === 'string') types.add(x);
    const ref = n['$ref'];
    if (typeof ref === 'string') {
      visit(followSchemaPointer(ref, chain, componentSchemas, `schema types of ${where}`), [...chain, ref]);
    }
    for (const key of ['allOf', 'oneOf', 'anyOf']) {
      const list = n[key];
      if (Array.isArray(list)) for (const m of list) visit(m, chain);
    }
    active.delete(node);
    done.add(node);
  };
  visit(start, []);
  return [...types].sort();
}

/** Documentation fields of a resolved path/query parameter (deep-cloned). */
function parameterDoc(
  p: Record<string, unknown>,
  name: string,
  where: string
): Omit<OperationQueryParam, 'name'> {
  const doc: Omit<OperationQueryParam, 'name'> = { required: !!p['required'] };
  if (typeof p['description'] === 'string') doc.description = p['description'];
  // Examples may live on the parameter or, for a `content` parameter, on its
  // media type object. Both at once is ambiguous and throws.
  const media = parameterMedia(p, where);
  const hasOwn = p['example'] !== undefined || p['examples'] !== undefined;
  const hasMedia = media !== undefined && (media['example'] !== undefined || media['examples'] !== undefined);
  if (hasOwn && hasMedia) {
    throw new Error(`${where}: parameter '${name}' declares examples on both the parameter and its media type`);
  }
  const src = hasMedia ? media! : p;
  if (src['example'] !== undefined) doc.example = structuredClone(src['example']);
  const examples = src['examples'];
  if (examples !== undefined) {
    if (!examples || typeof examples !== 'object' || Array.isArray(examples)) {
      throw new Error(`${where}: parameter '${name}' examples must be an object map`);
    }
    doc.examples = structuredClone(examples) as Record<string, unknown>;
  }
  const schema = parameterSchema(p, where);
  if (schema !== undefined) doc.schema = structuredClone(schema);
  for (const key of Object.keys(p)) {
    if (key.startsWith('x-')) doc[key as `x-${string}`] = structuredClone(p[key]);
  }
  return doc;
}

/** Schema keywords whose value is literal instance data, never a reference. */
const SCHEMA_LITERAL_KEYS = new Set(['example', 'examples', 'default', 'enum', 'const']);

/** Schema keywords whose value maps user-chosen names to subschemas. */
const SCHEMA_NAME_MAP_KEYS = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);

/**
 * The transitive closure of component schemas referenced by operations
 * (request/response bodies, request-body union variants, parameter schemas),
 * deep-cloned with `$ref`s intact. Throws on a `#/components/schemas/` ref
 * that does not resolve: publishing a dangling ref would break consumers that
 * walk the field tree.
 */
function collectReferencedSchemas(
  operations: OperationSummary[],
  componentSchemas: Record<string, unknown>
): Record<string, unknown> {
  // Null-prototype maps: legal component names such as `constructor` or
  // `__proto__` must not collide with inherited Object.prototype members.
  const out = new Map<string, unknown>();
  const queue: Array<{ name: string; where: string }> = [];
  const enqueue = (name: string | undefined, where: string): void => {
    if (name !== undefined && !out.has(name)) {
      out.set(name, undefined);
      queue.push({ name, where });
    }
  };
  const followRef = (ref: string, where: string): void => {
    if (!ref.startsWith(SCHEMA_REF_PREFIX)) return;
    let fragment: string;
    try {
      fragment = decodeURIComponent(ref.slice(SCHEMA_REF_PREFIX.length));
    } catch {
      throw new Error(`${where}: malformed percent-encoding in $ref '${ref}'`);
    }
    const root = fragment.split('/')[0].replace(/~1/g, '/').replace(/~0/g, '~');
    if (fragment.includes('/')) {
      // Interior pointer (`#/components/schemas/X/properties/y`): validate the
      // whole pointer, then publish it by including its root component X.
      try {
        followSchemaPointer(ref, [], componentSchemas, 'referenced component schemas');
      } catch (e) {
        throw new Error(`${where}: ${(e as Error).message}`);
      }
    }
    enqueue(root, where);
  };
  // Schema-aware walk: literal payloads (example, default, enum, const,
  // schema-level examples, x- extensions) are instance data, never refs;
  // keyword maps whose keys are user-chosen names hold schemas as values.
  const scanMap = (node: unknown, where: string): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    for (const v of Object.values(node as Record<string, unknown>)) scan(v, where);
  };
  const scan = (node: unknown, where: string): void => {
    if (Array.isArray(node)) {
      for (const n of node) scan(n, where);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === '$ref') {
        if (typeof v === 'string') followRef(v, where);
      } else if (k.startsWith('x-') || SCHEMA_LITERAL_KEYS.has(k)) {
        continue;
      } else if (SCHEMA_NAME_MAP_KEYS.has(k)) {
        scanMap(v, where);
      } else {
        scan(v, where);
      }
    }
  };
  for (const op of operations) {
    const where = `${op.method.toUpperCase()} ${op.path}`;
    enqueue(op.requestBodySchemaRef, `${where} requestBody`);
    enqueue(op.successResponseSchemaRef, `${where} response`);
    for (const r of op.requestBodyUnionRefs) enqueue(r, `${where} requestBody union`);
    for (const p of op.parameters) scan(p.schema, `${where} parameter ${p.name}`);
  }
  while (queue.length > 0) {
    const { name, where } = queue.shift()!;
    if (!Object.prototype.hasOwnProperty.call(componentSchemas, name)) {
      throw new Error(`${where}: $ref to component schema '${name}' does not resolve`);
    }
    const schema = structuredClone(componentSchemas[name]);
    out.set(name, schema);
    scan(schema, `component schema ${name}`);
  }
  const result: Record<string, unknown> = Object.create(null);
  for (const k of [...out.keys()].sort()) {
    Object.defineProperty(result, k, { value: out.get(k), enumerable: true, writable: true, configurable: true });
  }
  return result;
}

/**
 * The schema of a parameter: its `schema`, or the schema of its single
 * `content` media type. A `content` map without exactly one entry throws.
 */
function parameterSchema(p: Record<string, unknown>, where: string): Record<string, unknown> | boolean | undefined {
  const media = parameterMedia(p, where);
  const schema = media !== undefined ? media['schema'] : p['schema'];
  if (schema === undefined || typeof schema === 'boolean') return schema;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error(`${where}: parameter schema must be an object or a boolean schema`);
  }
  return schema as Record<string, unknown>;
}

/** The single media type object of a `content` parameter, or undefined without `content`. */
function parameterMedia(p: Record<string, unknown>, where: string): Record<string, unknown> | undefined {
  const content = p['content'];
  if (content === undefined) return undefined;
  const entries = content && typeof content === 'object' ? Object.values(content as Record<string, unknown>) : [];
  if (entries.length !== 1) {
    throw new Error(`${where}: parameter content must have exactly one media type (got ${entries.length})`);
  }
  const media = entries[0];
  if (!media || typeof media !== 'object' || Array.isArray(media)) {
    throw new Error(`${where}: parameter media type must be an object`);
  }
  return media as Record<string, unknown>;
}

/** Top-level properties (name → declared types) of a body schema, through $ref/allOf/oneOf/anyOf. */
function collectBodyFields(
  schema: Record<string, unknown> | undefined,
  componentSchemas: Record<string, unknown>,
  out: Map<string, Set<string>>,
  visiting: Set<Record<string, unknown>>,
  collectTypes: boolean,
  active: Set<Record<string, unknown>> = new Set()
): void {
  if (!schema || typeof schema !== 'object') return;
  if (active.has(schema)) {
    throw new Error('Cyclic schema reference ($ref/allOf/oneOf/anyOf) while computing body fields');
  }
  if (visiting.has(schema)) return;
  visiting.add(schema);
  active.add(schema);
  const ref = schema['$ref'];
  if (typeof ref === 'string') {
    // Follow the reference AND keep collecting this node's siblings below.
    collectBodyFields(followSchemaPointer(ref, [], componentSchemas, 'body fields'), componentSchemas, out, visiting, collectTypes, active);
  }
  const props = schema['properties'];
  if (props && typeof props === 'object') {
    for (const [k, v] of Object.entries(props as Record<string, unknown>)) {
      const types = out.get(k) ?? new Set<string>();
      if (collectTypes && v && typeof v === 'object') {
        for (const t of schemaTypes(v as Record<string, unknown>, componentSchemas, `body field ${k}`)) types.add(t);
      }
      out.set(k, types);
    }
  }
  for (const key of ['allOf', 'oneOf', 'anyOf']) {
    const list = schema[key];
    if (Array.isArray(list)) {
      for (const s of list) collectBodyFields(s as Record<string, unknown>, componentSchemas, out, visiting, collectTypes, active);
    }
  }
  active.delete(schema);
}

/**
 * Resolve a schema's top-level `$ref` (one hop, RFC 6901-decoded) to its
 * component schema, or return the schema itself when it has no `$ref`.
 * Throws on an unresolvable reference.
 */
function resolveSchemaRef(
  schema: Record<string, unknown>,
  componentSchemas: Record<string, unknown>,
  where: string
): Record<string, unknown> {
  const ref = schema['$ref'];
  if (typeof ref === 'string') return followSchemaRef(ref, [], componentSchemas, where);
  return schema;
}


/**
 * Check whether tenantId is optional across a set of schemas that all apply to
 * the same instance: a single body schema, or a union wrapper plus one of its
 * variants (the wrapper's constraints apply to every variant).
 *
 * Walks each schema together with its own `$ref` (component aliases) and its
 * `allOf` members (by `$ref` or inline), recursively. That is where composed
 * request bodies inherit `tenantId` from a shared base (#47).
 * A `oneOf`/`anyOf` reached through this walk still constrains the body —
 * every instance matches one of its branches — so the flag is computed per
 * branch under the enclosing constraints and must hold for EVERY branch
 * (a branch that requires `tenantId`, or never declares it, makes it
 * non-optional overall). Every branch is validated before aggregating, so an
 * unresolved or cyclic branch `$ref` throws regardless of position.
 * `tenantId` is optional when some level declares it under `properties` and no
 * level lists it in `required`. At least one level must be `type: object`.
 *
 * Throws on a `$ref` that is not a resolvable `#/components/schemas/` pointer
 * (component names are decoded before lookup — URI decoding plus JSON Pointer
 * escapes, e.g. `Base%2EName` → `Base.Name`, `Base~0Name` → `Base~Name`), or a
 * cyclic chain: either means the flag cannot be computed, and guessing
 * would silently change SDK behaviour.
 */
function hasOptionalTenantId(
  schema: Record<string, unknown>,
  componentSchemas: Record<string, unknown>,
  prop: string = 'tenantId',
  flag: string = 'optionalTenantIdInBody',
  pin?: { branches: unknown[]; branch: Record<string, unknown> }
): boolean {
  const follow = (ref: string, chain: string[]) =>
    followSchemaRef(ref, chain, componentSchemas, flag);

  /**
   * Conjunctive collection: accumulate what `node` and everything that applies
   * to every instance alongside it (its own `$ref` alias and its `allOf`
   * members, recursively) establish about tenantId. Nested `oneOf`/`anyOf`
   * are NOT evaluated in place: they are deferred, so each branch is later
   * evaluated against the COMPLETE set of enclosing conjuncts — including
   * siblings that appear after the union or in an outer `allOf`.
   */
  interface Acc {
    isObject: boolean;
    declared: boolean;
    required: boolean;
    unions: { branches: unknown[]; chain: string[] }[];
  }
  const collect = (node: Record<string, unknown>, chain: string[], acc: Acc): void => {
    if (node['type'] === 'object') acc.isObject = true;
    const props = node['properties'] as Record<string, unknown> | undefined;
    if (props && props[prop]) acc.declared = true;
    const req = node['required'];
    if (Array.isArray(req) && req.includes(prop)) acc.required = true;

    const ownRef = node['$ref'];
    if (typeof ownRef === 'string') {
      collect(follow(ownRef, chain), [...chain, ownRef], acc);
    }
    const allOf = node['allOf'];
    if (Array.isArray(allOf)) {
      for (const member of allOf) {
        if (member && typeof member === 'object') {
          collect(member as Record<string, unknown>, chain, acc);
        }
      }
    }
    // Both `oneOf` and `anyOf` may appear on one schema; each constrains it.
    for (const union of [node['oneOf'], node['anyOf']]) {
      if (!Array.isArray(union)) continue;
      // A pinned union is evaluated for one chosen branch only (used to list
      // the qualifying variants); any other union is deferred as usual.
      if (pin && union === pin.branches) collect(pin.branch, chain, acc);
      else acc.unions.push({ branches: union, chain });
    }
  };

  /**
   * Every instance matches one branch of each deferred union, so the flag must
   * hold for EVERY branch combination under the full enclosing constraints.
   * To avoid materialising the Cartesian product (exponential in the number of
   * sibling unions), summarise each conjunction by which failure modes are
   * POSSIBLE in some combination: tenantId can end up required, the instance
   * can end up with no `type: object` level, or tenantId can end up
   * undeclared. Each branch is collected and summarised exactly once, so every
   * branch `$ref` is still validated (unresolved/cyclic refs throw) regardless
   * of position, and the cost is linear in the schema size.
   */
  interface Possible {
    required: boolean;
    nonObject: boolean;
    undeclared: boolean;
    invalid: boolean;
  }
  const summarise = (acc: Acc): Possible => {
    const out: Possible = {
      required: acc.required,
      nonObject: !acc.isObject,
      undeclared: !acc.declared,
      invalid: false,
    };
    for (const union of acc.unions) {
      // Union contributes "some branch makes this possible"; conjunction ORs
      // `required`/`invalid` and ANDs the absence facts (a level being absent
      // requires it to be absent in every conjunct).
      let req = false;
      let nonObj = false;
      let undecl = false;
      let invalid = false;
      for (const branch of union.branches) {
        if (!branch || typeof branch !== 'object') {
          invalid = true;
          continue;
        }
        const next: Acc = { isObject: false, declared: false, required: false, unions: [] };
        collect(branch as Record<string, unknown>, union.chain, next);
        const p = summarise(next);
        req ||= p.required;
        nonObj ||= p.nonObject;
        undecl ||= p.undeclared;
        invalid ||= p.invalid;
      }
      out.required ||= req;
      out.nonObject &&= nonObj;
      out.undeclared &&= undecl;
      out.invalid ||= invalid;
    }
    return out;
  };

  const acc: Acc = { isObject: false, declared: false, required: false, unions: [] };
  collect(schema, [], acc);
  const p = summarise(acc);
  return !p.required && !p.nonObject && !p.undeclared && !p.invalid;
}
