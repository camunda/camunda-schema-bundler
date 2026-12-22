# camunda-schema-bundler

Bundle the Camunda multi-file OpenAPI spec into a single normalized JSON file with schema normalization and metadata extraction (intermediate representation).

Used by the [TypeScript](https://github.com/camunda/orchestration-cluster-api-js), [C#](https://github.com/camunda/orchestration-cluster-api-csharp), and [Python](https://github.com/camunda/orchestration-cluster-api-python) Camunda SDKs to produce a clean, generator-ready OpenAPI spec from the upstream multi-file YAML source.

## Why?

The upstream Camunda REST API spec is split across many YAML files. When bundled naïvely (e.g. with `SwaggerParser.bundle()`), the result contains:

- **Path-local `$ref`s** (`#/paths/...`) that many generators can't handle
- **Missing component schemas** from files that SwaggerParser doesn't walk
- **URI-encoded refs** (`%24like` instead of `$like`) that confuse generators
- **Inline duplicates** of schemas that should be component refs

This utility solves all of these problems and produces the following outputs:

1. **Bundled spec** (`rest-api.bundle.json`) — A single, clean OpenAPI 3 JSON file with all schemas as proper `#/components/schemas/...` refs
2. **Metadata IR** (`spec-metadata.json`) — A structured intermediate representation of domain-specific information extracted from the spec
3. **Endpoint map** (`endpoint-map.json`) — _Deprecated, removed in 3.0.0._ Each `OperationSummary` in `spec-metadata.json` now carries `sourceFile` directly, so consumers no longer need to read this file or join on `"METHOD /path"`. Still emitted (with a deprecation warning) when `--output-endpoint-map` is set, for one minor cycle.
4. **Semantic-kinds registry** (`semantic-kinds.json`) — _Optional._ Verbatim copy of the upstream sibling registry that declares the valid `kind` values for the `x-semantic-establishes` / `x-semantic-requires` vendor extensions. Emitted only when `--output-semantic-kinds` is set, and only when the file exists in the source spec directory (older refs predating [camunda/camunda#52322](https://github.com/camunda/camunda/pull/52322) don't ship one).

## Installation

### npm

```bash
npm install camunda-schema-bundler
```

### Standalone Binary

Pre-built binaries (no Node.js required) are available from [GitHub Releases](https://github.com/camunda/camunda-schema-bundler/releases):

```bash
# Download (example: macOS ARM64)
curl -fsSL -o camunda-schema-bundler \
  https://github.com/camunda/camunda-schema-bundler/releases/latest/download/camunda-schema-bundler-darwin-arm64
chmod +x camunda-schema-bundler

# Use it
./camunda-schema-bundler --help
```

Available binaries:

| Platform | File |
|---|---|
| Linux x64 | `camunda-schema-bundler-linux-x64` |
| Linux ARM64 | `camunda-schema-bundler-linux-arm64` |
| macOS x64 | `camunda-schema-bundler-darwin-x64` |
| macOS ARM64 | `camunda-schema-bundler-darwin-arm64` |
| Windows x64 | `camunda-schema-bundler-windows-x64.exe` |

## CLI Usage

```bash
# Fetch from upstream and bundle (simplest usage — fetches from main)
camunda-schema-bundler \
  --output-spec external-spec/bundled/rest-api.bundle.json \
  --output-metadata external-spec/bundled/spec-metadata.json

# Fetch a specific branch/tag/SHA
camunda-schema-bundler --ref stable/8.8 \
  --output-spec rest-api.bundle.json

# Auto-detect upstream ref from current git branch
# (main → main, stable/* → stable/*, other → main)
camunda-schema-bundler --auto-ref \
  --output-spec external-spec/bundled/rest-api.bundle.json

# Use already-fetched spec (no network)
camunda-schema-bundler \
  --spec-dir external-spec/upstream/zeebe/gateway-protocol/src/main/proto/v2 \
  --output-spec external-spec/bundled/rest-api.bundle.json

# Generate endpoint map (tracks which source file each endpoint came from)
camunda-schema-bundler \
  --output-spec external-spec/bundled/rest-api.bundle.json \
  --output-endpoint-map external-spec/bundled/endpoint-map.json

# Bundle with path-local deref (for C# / Microsoft.OpenApi)
camunda-schema-bundler --deref-path-local \
  --output-spec external-spec/bundled/rest-api.bundle.json

# Check version
camunda-schema-bundler --version
```

### CLI Options

| Option | Description |
|---|---|
| **Modes** | |
| `--fetch` | Fetch upstream spec before bundling (default when no `--spec-dir`) |
| `--spec-dir <path>` | Use an existing local spec directory (skip fetch) |
| **Fetch options** | |
| `--ref <ref>` | Git ref to fetch: branch, tag, or SHA (default: `main`) |
| `--auto-ref` | Auto-detect ref from current git branch or `SPEC_REF` env var |
| `--repo-url <url>` | Git repo URL (default: `https://github.com/camunda/camunda.git`) |
| `--output-dir <path>` | Local directory for fetched spec files |
| `--skip-fetch-if-exists` | Skip fetch if the entry file already exists locally |
| **Bundle options** | |
| `--entry-file <name>` | Entry YAML file name (default: `rest-api.yaml`) |
| `--output-spec <path>` | Output path for the bundled JSON spec |
| `--output-metadata <path>` | Output path for the metadata IR JSON |
| `--output-endpoint-map <path>` | _Deprecated, removed in 3.0.0._ Output path for the endpoint map JSON (method + path → source file). Use `OperationSummary.sourceFile` in `spec-metadata.json` instead. |
| `--output-semantic-kinds <path>` | Output path for the `semantic-kinds.json` registry. Verbatim copy from `<specDir>/semantic-kinds.json`; skipped if the source file is absent. See [#28](https://github.com/camunda/camunda-schema-bundler/issues/28). |
| `--deref-path-local` | Inline remaining path-local `$ref`s (needed for Microsoft.OpenApi) |
| `--allow-like-refs` | Don't fail on surviving path-local `$like` refs |
| `--allow-param-refs` | Don't fail on surviving path-local `$ref`s inside `parameters` arrays |
| `--allow-response-refs` | Don't fail on surviving path-local `$ref`s used as `responses` map values |
| `--allow-interior-refs` | Don't fail on `$ref`s that point inside a component schema (e.g. `#/components/schemas/Foo/allOf/0`) and cannot be retargeted to a named component |
| `--allow-inline-tenant-variants` | Don't fail when an inline (unnamed) `oneOf`/`anyOf` request-body variant carries an optional `tenantId`; list it in `optionalTenantIdInBodyVariants` as `inline:<operationId>#<variantIndex>` instead. Needed for the document a running cluster serves, which inlines every `$ref` ([#73](https://github.com/camunda/camunda-schema-bundler/issues/73)). |
| **General** | |
| `--help`, `-h` | Show help |
| `--version`, `-v` | Show version |

### Auto-ref detection

The `--auto-ref` flag (and `detectUpstreamRef()` in the library API) resolves the upstream spec ref using this priority:

1. `SPEC_REF` environment variable (always wins)
2. Current git branch: `main` → `main`, `stable/X.Y` → `stable/X.Y`
3. Falls back to `main` for other branches or if git is unavailable

## Library API

### `bundle()` — Bundle from a local spec directory

```typescript
import { bundle } from 'camunda-schema-bundler';

const result = await bundle({
  specDir: 'external-spec/upstream/zeebe/gateway-protocol/src/main/proto/v2',
  outputSpec: 'external-spec/bundled/rest-api.bundle.json',
  outputMetadata: 'external-spec/bundled/spec-metadata.json',
  outputEndpointMap: 'external-spec/bundled/endpoint-map.json',
  dereferencePathLocalRefs: false, // set true for C# / Python
});

console.log(result.stats);
// {
//   pathCount: 140, schemaCount: 511, augmentedSchemaCount: 511,
//   promotedInlineSchemaCount: 46, freshDedupCount: 298,
//   dereferencedPathLocalRefCount: 0, pathLocalLikeRefCount: 0
// }

console.log(result.endpointMap);
// {
//   "GET /process-instances": "process-instance.yaml",
//   "POST /process-instances": "process-instance.yaml",
//   ...
// }
```

### `fetchAndBundle()` — Fetch + bundle in one call

```typescript
import { fetchAndBundle } from 'camunda-schema-bundler';

const result = await fetchAndBundle({
  ref: 'stable/8.8',                // optional, default: "main"
  outputDir: 'external-spec/upstream/zeebe/gateway-protocol/src/main/proto/v2',
  outputSpec: 'external-spec/bundled/rest-api.bundle.json',
  outputMetadata: 'external-spec/bundled/spec-metadata.json',
});
```

### `fetchSpec()` — Fetch only

```typescript
import { fetchSpec } from 'camunda-schema-bundler';

const { specDir, entryPath, fetched } = await fetchSpec({
  ref: 'main',
  outputDir: 'external-spec/upstream/zeebe/gateway-protocol/src/main/proto/v2',
  skipIfExists: true, // skip if already fetched
});
```

### `detectUpstreamRef()` — Auto-detect git ref

```typescript
import { detectUpstreamRef } from 'camunda-schema-bundler';

const { ref, source, branch } = detectUpstreamRef();
// { ref: "stable/8.8", source: "branch-match", branch: "stable/8.8" }
```

### Utility exports

```typescript
import {
  hashDirectoryTree,     // SHA-256 hash of a directory for drift detection
  listFilesRecursive,    // List all files in a directory recursively
  findPathLocalLikeRefs, // Find surviving path-local $like refs in a spec
  findPathLocalParameterRefs, // Find surviving path-local $refs in parameters arrays
  forEachParameterArray, // Visit every path-item / operation `parameters` array
  findPathLocalResponseRefs, // Find surviving path-local $refs in responses maps
  forEachResponsesMap,   // Visit every operation `responses` map
} from 'camunda-schema-bundler';
```

## Bundling Pipeline

1. **Fetch** (optional) — Sparse git clone of [camunda/camunda](https://github.com/camunda/camunda) to extract only the OpenAPI spec directory
2. **Bundle** — `SwaggerParser.bundle()` merges multi-file YAML into a single document
3. **Augment** — Scan all upstream YAML files and add any schemas missing from the bundle
4. **Normalize** — Rewrite path-local `$ref`s back to `#/components/schemas/...` using:
   - Signature matching (canonical JSON comparison against known component schemas)
   - `$like` → `LikeFilter` rewrite (handles both `$like` and `%24like` encoded forms)
   - Manual overrides for known tricky paths
   - Inline deduplication
   - `x-semantic-type` extension rewriting
5. **Promote** — Inline schemas that couldn't be matched to existing components are promoted to new named component schemas
6. **Fresh dedup** — Iterative pass (up to 10 rounds until convergence) that deduplicates newly-promoted schemas against each other and existing components using signature matching, including resolution through intermediate `$ref` chains
7. **Retarget interior refs** — Rewrite `$ref`s that point inside a component schema (e.g. `#/components/schemas/AuthenticatedCamundaUserResult/allOf/0`) to the named component they resolve to. `SwaggerParser.bundle()` emits these when a schema is first met nested inside another component; once fresh dedup turns the nested copy into a component ref, they are refs to refs that generators cannot follow. Fail-fast if any cannot be retargeted (configurable with `--allow-interior-refs`)
8. **Rewrite** — Decode URI-encoded internal refs (`%24like` → `$like`)
9. **Inline parameter refs** — Always inline path-local `$ref`s that survive inside `parameters` arrays. `SwaggerParser.bundle()` drops `components.parameters` entirely and dedupes the resulting identical parameter objects into `#/paths/...` refs, which step 4 cannot rewrite because there is no surviving component to point at. Generators cannot resolve them (openapi-generator aborts with "There are duplicate parameter values"), and parameters are never emitted as named types, so inlining is lossless. Fail-fast if any survive (configurable with `--allow-param-refs`)
10. **Inline response refs** — Same for path-local `$ref`s used as `responses` map values: `components.responses` does not survive bundling either, so every reuse of a shared response (e.g. `401`/`500` error responses) becomes a `#/paths/.../responses/<status>` ref. Consumers that only resolve `#/components/...` pointers drop these. Response Objects are never emitted as named types (the schemas inside them keep their component refs), so inlining is lossless. Only targets that are Response Objects are inlined; fail-fast if any survive (configurable with `--allow-response-refs`)
11. **Validate** — Fail-fast if any path-local `$like` refs survive (configurable with `--allow-like-refs`)
12. **Dereference** (optional, `--deref-path-local`) — Inline remaining path-local `$ref`s for strict generators
13. **Extract metadata** — Build the intermediate representation (semantic keys, unions, operations, etc.)

## Metadata IR

The metadata output captures domain-specific information from the OpenAPI spec that all SDK generators need:

### Semantic Keys

Schemas marked with `x-semantic-type` or `x-semantic-key` extensions, representing typed key/ID values:

```json
{
  "name": "ProcessInstanceKey",
  "semanticType": "ProcessInstanceKey",
  "category": "system-key",
  "composition": { "schemaKind": "allOf", "refs": ["LongKey"] },
  "constraints": { "pattern": "^-?[0-9]+$", "minLength": 1, "maxLength": 25 },
  "flags": { "semanticKey": true, "includesLongKeyRef": true }
}
```

### Unions

OneOf/anyOf structures representing discriminated or hybrid unions:

```json
{
  "name": "ResourceKey",
  "kind": "union-wrapper",
  "branches": [
    { "branchType": "ref", "ref": "ProcessInstanceKey" },
    { "branchType": "ref", "ref": "JobKey" }
  ]
}
```

### Eventually Consistent Operations

Operations marked with `x-eventually-consistent: true`:

```json
{
  "operationId": "searchProcessInstances",
  "path": "/process-instances/search",
  "method": "post",
  "tags": ["Process Instance"]
}
```

### Operation Summaries

Every operation with metadata about body shape, union variants, source file, and response shape:

```json
{
  "operationId": "createProcessInstance",
  "path": "/process-instances",
  "method": "post",
  "sourceFile": "process-instance/process-instance.yaml",
  "eventuallyConsistent": false,
  "hasRequestBody": true,
  "requestBodyUnion": false,
  "requestBodyContentTypes": ["application/json"],
  "requestBodySchemaRef": "CreateProcessInstanceRequest",
  "successStatus": 200,
  "successResponseSchemaRef": "CreateProcessInstanceResult",
  "vendorExtensions": { "x-ergonomic-helper": "createProcessInstanceFromBpmnFile" }
}
```

The `sourceFile`, `requestBodyContentTypes`, `requestBodySchemaRef`,
`successResponseSchemaRef`, `successStatus`, and `vendorExtensions` fields
were added in `spec-metadata.json` schemaVersion `2.0.0`. Together they
remove the need to read `endpoint-map.json` and join on `"METHOD /path"`.

### Parameter docs and component schemas

Since schemaVersion `2.2.0`:

- every operation carries `parameters`: one entry per path and query
  parameter with `name`, `in` (`path` | `query`), `required`, and, when
  declared, `description`, `example`, `examples`, and `schema`. Query entries
  in `queryParams` carry the same documentation fields.
- the top-level `schemas` map holds the component schemas (deep copies, `$ref`s
  intact) for the transitive closure of every `requestBodySchemaRef`,
  `successResponseSchemaRef`, request-body union variant, and parameter schema
  `$ref`. Every `#/components/schemas/<name>` ref inside it resolves within the
  map, so a CLI can list request-body fields as flags or render a response
  field tree without vendoring the spec. Recursive schemas stay as `$ref`s, so
  walkers must track visited names. A dangling ref makes extraction throw.
  `integrity.totalSchemas` counts the entries.

### CLI command naming (`cli`)

Since schemaVersion `2.1.0` every operation carries a `cli` key: a
`resource verb` command name for the operation, derived by a generic rule
over any OpenAPI document from its `operationId` and path, with the `x-cli`
extension honoured when present. The bundler does not know which spec it
bundles or which tools consume the names; spec owners rename operations with
`x-cli`, and consumers decide what they can bind.

```json
{
  "operationId": "assignMemberToTeam",
  "cli": {
    "resource": "member-to-team",
    "verb": "assign",
    "command": ["member-to-team", "assign"],
    "aliases": [],
    "audience": "public",
    "positional": ["teamId", "memberName"]
  }
}
```

`cli` is `null` when the operation gets no command: `x-cli.exclude: true`, or
a method other than `GET`, `POST`, `PUT`, `PATCH`, `DELETE`.

The rule:

1. **`x-cli.command`** (a non-empty array of kebab-case words) is the exact
   command path: the last word is `verb`, the rest joined by spaces is
   `resource`. `x-cli.aliases` (arrays of words; requires `command`) are
   further paths.
2. Otherwise the **operationId is split**: the verb is its leading known verb
   (from the `verbs` option, matched longest first and only when followed by
   an uppercase letter), else its leading lowercase word; `resource` is the
   remainder in kebab case. `searchWidgets` → `widgets search`; `pinClock` →
   `clock pin`. A verb-only ID (`restore`) uses the verb as resource.
   `command` is then `[resource, verb]`.
3. **Collisions** (same `resource` and case-insensitive `verb`) are resolved
   independently of spec order, as set by the `collisionFallback` option.
   With the default (`operation-id`), a derived name equal to an
   `x-cli.command` always yields; among derived names the operations are
   sorted by operationId (code-unit order; ties broken by path, then method),
   the first keeps the name and the others use the whole operationId in kebab
   case as `resource`. If a collision remains, the bundle fails. With
   `error`, any collision of a derived name fails the bundle.
4. `audience` is `"operator"` when `x-cli.audience: operator`, or when the
   operation has no `x-cli` (or one holding only `table`) and is excluded from MCP (`x-mcp: false` or
   `x-mcp.exclude: true`); otherwise `"public"`.
5. `positional` is `x-cli.positional` (which must bind every path parameter
   and may name only path or query parameters or top-level request body
   fields; Path Item parameters are inherited), else the path parameters in
   the order their placeholders appear in the path.

`x-cli.table` is a display hint for table output, not part of the naming
rule: `{"columns": ["key", {"path": "spec.name", "header": "NAME"}]}`. Each
column is a dotted item field path, or `{path, header?}`. The bundler validates
it and passes it to `vendorExtensions` unchanged.

A malformed `x-cli` (unknown key, a malformed `table`, a string `command`, non-kebab words, an
unsupported `audience`, duplicate paths, a path that shadows a derived
command) fails the bundle with a JSON pointer to the operation.

**Options.** Pass `cliNaming` to `bundle()` / `fetchAndBundle()` (or the
second argument of `computeCliNaming()`):

| Option | Default | Meaning |
| --- | --- | --- |
| `verbs` | `DEFAULT_CLI_VERBS` (`search`, `create`, `update`, `delete`, `get`, `list`, `assign`, `pin`, … — see `src/cli-naming.ts`) | Verbs recognised at the start of an operationId. Replaces the default list. |
| `collisionFallback` | `'operation-id'` | `'operation-id'` (rule 3) or `'error'`. |
| `facts` | `false` | Also emit neutral facts on each `cli`: `positionalFacts` (`{ name, in: 'path' \| 'query' \| 'body', types }` per positional, `types` being the declared JSON Schema types) and `bodyContentTypes` (request body content types, in spec order). |

The defaults reproduce the 2.6.0 output byte for byte. Invalid options throw.
The bundler does not validate what a consumer can bind (reserved names,
multipart bodies, …): consumers read the facts and decide.

**Shared test vectors.** The package ships
[`fixtures/cli-naming.json`](fixtures/cli-naming.json): synthetic input
operations with the expected `cli` for each under the default options (plain
splits, a verb-only ID, `x-cli` commands, aliases, operator audience,
exclude, collisions), plus inputs that must throw. Tools that name operations
outside the bundler can run them to stay identical. The implementation is
exported as `computeCliNaming()`.

## Per-SDK Configuration

| SDK | `--deref-path-local` | Notes |
|---|---|---|
| TypeScript (`@hey-api/openapi-ts`) | No | Handles path-local refs natively |
| C# (Microsoft.OpenApi) | **Yes** | Can't resolve `#/paths/...` refs |
| Python (`openapi-python-client`) | **Yes** | Benefits from fully resolved refs |

## Example

See the [example/](example/) folder for a minimal standalone app that fetches, bundles, and inspects the spec using both the library API and the CLI.

```bash
cd example
npm install
npm start  # `prestart` builds the parent package first
```

## Development

```bash
npm install
npm run build
npm test
```

## License

Apache-2.0
