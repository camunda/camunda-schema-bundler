/**
 * Command-line naming per operation.
 *
 * A generic rule over any OpenAPI document: every operation gets a
 * `resource verb` command name derived from its `operationId`, with the
 * `x-cli` extension honoured when present. The bundler does not know which
 * spec it bundles or which tools consume the names; spec owners rename with
 * `x-cli`, and consumers decide what they can bind from neutral facts.
 *
 * The verb list and the collision fallback are options
 * ({@link CliNamingOptions}); their defaults are documented below.
 *
 * Contract: every input either gets a deterministic name, or this module
 * throws. It never silently drops or guesses.
 */

/** Where a positional input lives in the request. */
export type CliInputLocation = 'path' | 'query' | 'body';

/** Neutral facts about one positional input (emitted only with `options.facts`). */
export interface CliPositionalFact {
  name: string;
  /** `path`, `query`, or a top-level request body field (`body`). */
  in: CliInputLocation;
  /** Declared JSON Schema `type` values, sorted and distinct. Empty when undeclared. */
  types: string[];
}

/** The `cli` object emitted on every `OperationSummary`. */
export interface OperationCli {
  /**
   * Resource group. Kebab case for operationId-derived names; for an
   * `x-cli.command` path of more than two words, the group words joined by
   * single spaces (e.g. `"feature task"`). Empty string for a one-word
   * `x-cli.command`.
   */
  resource: string;
  /** Leaf verb (the last word of the command path). */
  verb: string;
  /** The exact command path: `x-cli.command` when set, else `[resource, verb]`. */
  command: string[];
  /** Further command paths from `x-cli.aliases`. Empty when none. */
  aliases: string[][];
  /**
   * `"operator"` when `x-cli.audience` is `operator`, or when the operation
   * has no `x-cli` (or one holding only `table`) and is excluded from MCP (`x-mcp: false` or
   * `x-mcp.exclude: true`). Otherwise `"public"`.
   */
  audience: 'public' | 'operator';
  /**
   * Positional argument names: `x-cli.positional` when set, else the path
   * parameters in the order their `{placeholder}` appears in the path.
   */
  positional: string[];
  /**
   * Facts about each `positional` entry, same order. Present only when
   * {@link CliNamingOptions.facts} is true.
   */
  positionalFacts?: CliPositionalFact[];
  /**
   * Request body content types, in spec order (empty when no body). Present
   * only when {@link CliNamingOptions.facts} is true.
   */
  bodyContentTypes?: string[];
}

/** How a derived name that collides with another command is resolved. */
export type CliCollisionFallback = 'operation-id' | 'error';

/** Naming options. Every field has a documented default. */
export interface CliNamingOptions {
  /**
   * Verbs recognised at the start of an operationId: matched longest first
   * (stable for equal lengths), and only when the ID equals the verb or the
   * verb is followed by an uppercase letter. An operationId starting with
   * none of them uses its leading lowercase word. Default:
   * {@link DEFAULT_CLI_VERBS}.
   */
  verbs?: readonly string[];
  /**
   * `operation-id` (default): among colliding derived names, the first in
   * operationId order keeps the name and the others use the whole
   * operationId in kebab case as resource. `error`: any collision throws.
   */
  collisionFallback?: CliCollisionFallback;
  /**
   * Emit `positionalFacts` and `bodyContentTypes` on each `cli` object.
   * Default `false` (the `cli` shape is unchanged).
   */
  facts?: boolean;
}

/** The operation fields naming depends on. */
export interface CliNamingInput {
  operationId: string;
  method: string;
  path: string;
  pathParams: string[];
  /** Query parameter names; `x-cli.positional` may bind to them. Absent = none. */
  queryParams?: string[];
  /** Top-level request body property names; `x-cli.positional` may bind to them. Absent = none. */
  bodyFields?: string[];
  /** Declared schema `type` values per input, keyed `<in>:<name>` (e.g. `path:id`). Used by `options.facts`. */
  inputTypes?: Record<string, string[]>;
  /** Request body content types, in spec order. Used by `options.facts`. */
  bodyContentTypes?: string[];
  vendorExtensions?: Record<string, unknown>;
}

export class CliNamingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliNamingError';
  }
}

/** Only these methods get a CLI name (the transport sends nothing else). */
export const CLI_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/** Default verbs recognised at the start of an operationId, in declaration order. */
export const DEFAULT_CLI_VERBS: readonly string[] = [
  'search', 'create', 'update', 'delete', 'cancel', 'trigger', 'assign',
  'unassign', 'complete', 'fail', 'throw', 'activate', 'pin', 'reset',
  'take', 'list', 'resume', 'suspend', 'migrate', 'modify', 'resolve',
  'publish', 'correlate', 'evaluate', 'deploy', 'get', 'broadcast',
  'pause', 'restore', 'change', 'sync',
];

/** Longest first, stable for equal lengths; throws on an invalid entry. */
export function sortVerbs(verbs: readonly string[]): string[] {
  if (!Array.isArray(verbs)) {
    throw new CliNamingError(`options.verbs: expected an array of lowercase words, got ${JSON.stringify(verbs)}`);
  }
  verbs.forEach((v, i) => {
    if (typeof v !== 'string' || !/^[a-z][a-z0-9]*$/.test(v)) {
      throw new CliNamingError(`options.verbs[${i}]: expected a non-empty lowercase word, got ${JSON.stringify(v)}`);
    }
  });
  return verbs.map((v, i) => ({ v, i }))
    .sort((a, b) => b.v.length - a.v.length || a.i - b.i)
    .map(({ v }) => v);
}

/** {@link DEFAULT_CLI_VERBS}, longest first: the order they are matched in. */
export const CLI_VERBS: readonly string[] = sortVerbs(DEFAULT_CLI_VERBS);

/** `camelCase/stuff` → `camel-case-stuff`. */
export function kebab(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .toLowerCase();
}

/**
 * operationId → [verb, resource-remainder], e.g. `searchProcessInstances` →
 * [`search`, `ProcessInstances`]. A verb-only ID returns the ID as resource.
 */
export function splitOperationId(oid: string, sortedVerbs: readonly string[] = CLI_VERBS): [string, string] {
  for (const v of sortedVerbs) {
    if (oid === v) return [v, oid];
    if (oid.startsWith(v) && oid.length > v.length && isUpper(oid[v.length])) {
      return [v, oid.slice(v.length)];
    }
  }
  const m = /^([a-z]+)(.*)$/s.exec(oid);
  if (m) return [m[1], m[2].length ? m[2] : oid];
  return [oid, oid];
}

function isUpper(c: string): boolean {
  return c >= 'A' && c <= 'Z';
}

interface ParsedCliExt {
  present: boolean;
  command: string[];
  aliases: string[][];
  audience: string;
  exclude: boolean;
  positional: string[];
}

const CLI_EXT_KEYS = new Set(['command', 'aliases', 'audience', 'exclude', 'positional', 'table']);

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Parse and validate `x-cli`; throws on any malformed value. */
function parseCliExt(ext: Record<string, unknown> | undefined, where: string): ParsedCliExt {
  const c: ParsedCliExt = {
    present: false, command: [], aliases: [], audience: '', exclude: false, positional: [],
  };
  if (!ext || !('x-cli' in ext)) return c;
  const x = ext['x-cli'];
  if (!isObject(x)) throw new CliNamingError(`${where}: x-cli must be an object`);
  // A display-only hint (`table`) says nothing about naming or audience, so an
  // `x-cli` holding only `table` must not switch off the x-mcp operator default.
  c.present = Object.keys(x).length === 0 || Object.keys(x).some((k) => k !== 'table');
  for (const [k, v] of Object.entries(x)) {
    if (!CLI_EXT_KEYS.has(k)) throw new CliNamingError(`${where}: unknown x-cli key '${k}'`);
    switch (k) {
      case 'table':
        validateTableHint(v, `${where}/x-cli/table`);
        break;
      case 'command':
        c.command = parseWordPath(v, `${where}/x-cli/command`, 'x-cli.command');
        break;
      case 'aliases':
        if (!Array.isArray(v)) {
          throw new CliNamingError(`${where}/x-cli/aliases: x-cli.aliases must be an array of word arrays`);
        }
        c.aliases = v.map((a, i) => parseWordPath(a, `${where}/x-cli/aliases/${i}`, 'x-cli.aliases entry'));
        break;
      case 'audience':
        if (typeof v !== 'string') throw new CliNamingError(`${where}/x-cli/audience: x-cli.audience must be a string`);
        if (v !== 'operator') {
          throw new CliNamingError(
            `${where}/x-cli/audience: unsupported x-cli.audience '${v}' (only 'operator' is defined)`
          );
        }
        c.audience = v;
        break;
      case 'exclude':
        if (typeof v !== 'boolean') throw new CliNamingError(`${where}/x-cli/exclude: x-cli.exclude must be a boolean`);
        c.exclude = v;
        break;
      case 'positional':
        if (!Array.isArray(v)) {
          throw new CliNamingError(`${where}/x-cli/positional: x-cli.positional must be an array of names`);
        }
        c.positional = v.map((p, i) => {
          if (typeof p !== 'string' || !p.length) {
            throw new CliNamingError(
              `${where}/x-cli/positional/${i}: x-cli.positional entries must be non-empty names`
            );
          }
          return p;
        });
        break;
    }
  }
  if (c.aliases.length && !c.command.length) {
    throw new CliNamingError(`${where}/x-cli/aliases: x-cli.aliases requires x-cli.command`);
  }
  return c;
}

/**
 * Validate `x-cli.table`: `{ columns: [path | { path, header? }, ...] }`, where a
 * path is a dotted item field path. Same shape d8ctl accepts. The hint is not
 * interpreted here; it reaches `spec-metadata.json` unchanged through
 * `vendorExtensions`.
 */
function validateTableHint(t: unknown, where: string): void {
  if (!isObject(t)) throw new CliNamingError(`${where}: x-cli.table must be an object`);
  for (const k of Object.keys(t)) {
    if (k !== 'columns') throw new CliNamingError(`${where}/${escapePointer(k)}: unknown x-cli.table key '${k}'`);
  }
  const cols = t.columns;
  if (!Array.isArray(cols) || cols.length === 0) {
    throw new CliNamingError(`${where}/columns: x-cli.table.columns must be a non-empty array`);
  }
  cols.forEach((col, i) => {
    const at = `${where}/columns/${i}`;
    let path: string;
    if (typeof col === 'string') {
      path = col;
    } else if (isObject(col)) {
      for (const k of Object.keys(col)) {
        if (k !== 'path' && k !== 'header') {
          throw new CliNamingError(`${at}/${escapePointer(k)}: unknown x-cli.table column key '${k}'`);
        }
      }
      if (typeof col.path !== 'string') throw new CliNamingError(`${at}/path: x-cli.table column needs a string path`);
      path = col.path;
      if ('header' in col && typeof col.header !== 'string') {
        throw new CliNamingError(`${at}/header: x-cli.table column header must be a string`);
      }
    } else {
      throw new CliNamingError(`${at}: x-cli.table column must be a path or {path, header}`);
    }
    if (!path.length || path.split('.').some((seg) => !seg.length)) {
      throw new CliNamingError(`${at}: x-cli.table column path '${path}' is not a dotted field path`);
    }
  });
}

function escapePointer(k: string): string {
  return k.replace(/~/g, '~0').replace(/\//g, '~1');
}

function parseWordPath(v: unknown, where: string, what: string): string[] {
  if (typeof v === 'string') {
    throw new CliNamingError(
      `${where}: ${what} must be an array of kebab-case words (e.g. ["start", "feature"]), not the string '${v}'`
    );
  }
  if (!Array.isArray(v) || v.length === 0) {
    throw new CliNamingError(`${where}: ${what} must be a non-empty array of kebab-case words`);
  }
  return v.map((w, i) => {
    if (typeof w !== 'string' || !w.length || w !== kebab(w)) {
      throw new CliNamingError(`${where}/${i}: ${what} words must be non-empty kebab-case strings`);
    }
    return w;
  });
}

function isMcpExcluded(ext: Record<string, unknown> | undefined): boolean {
  const x = ext?.['x-mcp'];
  if (typeof x === 'boolean') return !x;
  if (isObject(x) && typeof x['exclude'] === 'boolean') return x['exclude'];
  return false;
}

/**
 * `params` ordered by where their `{name}` placeholder appears in `path`.
 * Names without a placeholder keep their relative order, last.
 */
export function placeholderOrder(path: string, params: readonly string[]): string[] {
  return params
    .map((p, i) => {
      const at = path.indexOf(`{${p}}`);
      return { at: at < 0 ? Number.MAX_SAFE_INTEGER : at, i, p };
    })
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ p }) => p);
}

function pointer(op: CliNamingInput): string {
  const esc = op.path.replace(/~/g, '~0').replace(/\//g, '~1');
  return `#/paths/${esc}/${op.method.toLowerCase()}`;
}

/**
 * Compute the `cli` naming for every operation. Returns an array aligned with
 * `ops`; an entry is `null` for an operation that gets no command
 * (`x-cli.exclude: true`, or a method outside {@link CLI_METHODS}).
 *
 * Naming rule:
 * 1. `x-cli.command` (non-empty array of kebab-case words) is the command:
 *    the last word is the verb, the rest (space-joined) the resource.
 * 2. Otherwise the operationId is split into a leading verb (`options.verbs`)
 *    and a remainder;
 *    the resource is the remainder in kebab case (a verb-only ID uses the
 *    verb itself as resource).
 * 3. Collisions (same resource and case-insensitive verb) are resolved
 *    independently of input order: an operationId-derived command colliding
 *    with an `x-cli.command` always falls back; among derived commands the
 *    operations are sorted by operationId, the first keeps the derived name
 *    and the others use the whole operationId in kebab case as resource
 *    (ties on operationId, e.g. dereferenced Path Item aliases, are broken
 *    by path, then method). Any collision that remains throws. With
 *    `options.collisionFallback: 'error'` every derived collision throws.
 *
 * Throws {@link CliNamingError} on a malformed `x-cli`, an unresolvable collision, or an `x-cli` path that would
 * shadow a derived command.
 */
export function computeCliNaming(
  ops: readonly CliNamingInput[],
  options: CliNamingOptions = {}
): (OperationCli | null)[] {
  const verbs = options.verbs === undefined ? CLI_VERBS : sortVerbs(options.verbs);
  const fallbackMode = options.collisionFallback === undefined ? 'operation-id' : options.collisionFallback;
  if (fallbackMode !== 'operation-id' && fallbackMode !== 'error') {
    throw new CliNamingError(
      `options.collisionFallback: expected 'operation-id' or 'error', got ${JSON.stringify(fallbackMode)}`
    );
  }
  if (options.facts !== undefined && typeof options.facts !== 'boolean') {
    throw new CliNamingError(`options.facts: expected a boolean, got ${JSON.stringify(options.facts)}`);
  }
  const result: (OperationCli | null)[] = ops.map(() => null);
  interface Pending {
    op: CliNamingInput;
    index: number;
    ext: ParsedCliExt;
    resource: string;
    verb: string;
    explicit: boolean;
  }
  const pending: Pending[] = [];

  ops.forEach((op, index) => {
    const ext = parseCliExt(op.vendorExtensions, pointer(op));
    if (ext.exclude || !(CLI_METHODS as readonly string[]).includes(op.method.toUpperCase())) {
      return; // stays null: no command
    }
    if (ext.command.length) {
      pending.push({
        op, index, ext, explicit: true,
        resource: ext.command.slice(0, -1).join(' '),
        verb: ext.command[ext.command.length - 1],
      });
    } else {
      const [verb, rest] = splitOperationId(op.operationId, verbs);
      pending.push({ op, index, ext, explicit: false, verb, resource: kebab(rest) || kebab(verb) });
    }
  });
  const order = (a: Pending, b: Pending) =>
    cmp(a.op.operationId, b.op.operationId) || cmp(a.op.path, b.op.path) || cmp(a.op.method, b.op.method);

  const key = (resource: string, verb: string) => `${resource}\0${verb.toLowerCase()}`;
  const taken = new Map<string, string>(); // key → operationId

  // Explicit paths: duplicates (command or alias) are ambiguous.
  const explicitPaths: { path: string[]; opId: string }[] = [];
  const explicit = pending.filter((p) => p.explicit).sort(order);
  for (const p of explicit) {
    for (const path of [p.ext.command, ...p.ext.aliases]) {
      // Case-insensitive: equal paths are duplicates. A path that is a proper
      // prefix of another is allowed.
      const pl = path.map((w) => w.toLowerCase()).join('\0');
      for (const e of explicitPaths) {
        if (e.path.map((w) => w.toLowerCase()).join('\0') !== pl) continue;
        throw new CliNamingError(
          `${pointer(p.op)}: duplicate x-cli command path '${path.join(' ')}' for ${p.op.operationId} (also ${e.opId})`
        );
      }
      explicitPaths.push({ path, opId: p.op.operationId });
    }
    taken.set(key(p.resource, p.verb), p.op.operationId);
  }

  // Derived names: group by key, resolve in operationId order.
  const derived = pending.filter((p) => !p.explicit).sort(order);
  const fallback: Pending[] = [];
  for (const p of derived) {
    const k = key(p.resource, p.verb);
    const holder = taken.get(k);
    if (holder === undefined) taken.set(k, p.op.operationId);
    else if (fallbackMode === 'error') {
      throw new CliNamingError(
        `${pointer(p.op)}: duplicate command '${p.resource} ${p.verb}' for ${p.op.operationId} (also ${holder}); ` +
          `collisionFallback is 'error' (rename one with x-cli.command)`
      );
    } else fallback.push(p);
  }
  for (const p of fallback) {
    const original = `${p.resource} ${p.verb}`;
    p.resource = kebab(p.op.operationId);
    const k = key(p.resource, p.verb);
    const holder = taken.get(k);
    if (holder !== undefined) {
      throw new CliNamingError(
        `${pointer(p.op)}: duplicate command '${p.resource} ${p.verb}' for ${p.op.operationId}: ` +
          `'${original}' is taken and the fallback is taken by ${holder}`
      );
    }
    taken.set(k, p.op.operationId);
  }

  // An explicit path equal to, or a prefix of, either accepted order of a
  // derived command would shadow it.
  for (const p of derived) {
    for (const d of [[p.resource, p.verb], [p.verb, p.resource]]) {
      const dl = d.map((w) => w.toLowerCase());
      for (const e of explicitPaths) {
        const kl = e.path.map((w) => w.toLowerCase());
        const n = Math.min(kl.length, dl.length);
        if (kl.slice(0, n).join('\0') === dl.slice(0, n).join('\0')) {
          throw new CliNamingError(
            `${pointer(p.op)}: x-cli command path '${e.path.join(' ')}' (${e.opId}) conflicts with the command ` +
              `'${d.join(' ')}' derived from ${p.op.operationId} (give it an x-cli.command, or pick another path)`
          );
        }
      }
    }
  }

  for (const p of pending) {
    const positional = p.ext.positional.length
      ? validatePositional(p.op, p.ext.positional)
      : placeholderOrder(p.op.path, p.op.pathParams);
    result[p.index] = {
      resource: p.resource,
      verb: p.verb,
      command: p.explicit ? [...p.ext.command] : [p.resource, p.verb],
      aliases: p.ext.aliases.map((a) => [...a]),
      audience:
        p.ext.audience === 'operator' || (!p.ext.present && isMcpExcluded(p.op.vendorExtensions))
          ? 'operator'
          : 'public',
      positional,
    };
    if (options.facts) {
      result[p.index]!.positionalFacts = positional.map((name, i) =>
        positionalFact(p.op, name, p.ext.positional.length ? i : undefined)
      );
      result[p.index]!.bodyContentTypes = [...(p.op.bodyContentTypes ?? [])];
    }
  }
  return result;
}

/**
 * Location and declared types of one positional name. A derived positional is
 * always a path parameter. An explicit `x-cli.positional` name (index `explicitIndex`)
 * must match exactly one input location; a name shared by several throws.
 */
function positionalFact(op: CliNamingInput, name: string, explicitIndex?: number): CliPositionalFact {
  const locs: CliInputLocation[] = [];
  if (op.pathParams.includes(name)) locs.push('path');
  if ((op.queryParams ?? []).includes(name)) locs.push('query');
  if ((op.bodyFields ?? []).includes(name)) locs.push('body');
  let loc: CliInputLocation;
  if (explicitIndex === undefined) {
    loc = 'path';
  } else if (locs.length === 1) {
    loc = locs[0]!;
  } else {
    throw new CliNamingError(
      `${pointer(op)}/x-cli/positional/${explicitIndex}: x-cli.positional name '${name}' of ${op.operationId} ` +
        `is ambiguous: it matches ${locs.length ? locs.join(', ') : 'no input'} (rename one input so it binds to exactly one location)`
    );
  }
  const types = [...new Set(op.inputTypes?.[`${loc}:${name}`] ?? [])].sort(cmp);
  return { name, in: loc, types };
}

/** `x-cli.positional` names each argument at most once, only names real inputs, and binds every path parameter. */
function validatePositional(op: CliNamingInput, positional: string[]): string[] {
  const seen = new Set<string>();
  const known = new Set([...op.pathParams, ...(op.queryParams ?? []), ...(op.bodyFields ?? [])]);
  positional.forEach((p, i) => {
    if (seen.has(p)) {
      throw new CliNamingError(`${pointer(op)}/x-cli/positional/${i}: duplicate x-cli.positional name '${p}'`);
    }
    seen.add(p);
    if (!known.has(p)) {
      throw new CliNamingError(
        `${pointer(op)}/x-cli/positional/${i}: x-cli.positional name '${p}' of ${op.operationId} is not a ` +
          `path parameter, query parameter or request body field (known: ${[...known].sort(cmp).join(', ') || 'none'})`
      );
    }
  });
  for (const pp of op.pathParams) {
    if (!seen.has(pp)) {
      throw new CliNamingError(
        `${pointer(op)}/x-cli/positional: x-cli.positional omits path parameter '${pp}' of ${op.operationId}`
      );
    }
  }
  return [...positional];
}

/** Code-unit order: locale-independent, so names never depend on the host. */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
