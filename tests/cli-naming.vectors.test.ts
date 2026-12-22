/**
 * Runs the published shared test vectors (fixtures/cli-naming.json, synthetic
 * operations only) and guards the order-independence of the collision rule
 * for every case.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeCliNaming,
  CliNamingError,
  DEFAULT_CLI_VERBS,
  type CliNamingInput,
} from '../src/cli-naming.js';
import { extractMetadata } from '../src/metadata.js';

const vectors = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'fixtures', 'cli-naming.json'), 'utf8')
) as {
  cases: { name: string; operations: CliNamingInput[]; expected: unknown[] }[];
  errors: { name: string; operations: CliNamingInput[]; error: string }[];
};

/** Index orders to feed the operations in: as listed, reversed, rotated. */
const permutations = (n: number): number[][] => {
  const id = [...Array(n).keys()];
  return [id, [...id].reverse(), [...id.slice(1), 0]];
};

describe('cli naming shared vectors', () => {
  it('covers every required category', () => {
    const names = vectors.cases.map((c) => c.name).join('|');
    for (const k of ['plain', 'verb-only', 'x-cli command', 'aliases', 'operator', 'exclude', 'collision']) {
      expect(names).toContain(k);
    }
  });

  for (const c of vectors.cases) {
    it(`${c.name}: matches, in any input order`, () => {
      for (const perm of permutations(c.operations.length)) {
        const out = computeCliNaming(perm.map((i) => c.operations[i]));
        const back: unknown[] = [];
        perm.forEach((orig, j) => (back[orig] = out[j]));
        expect(back).toEqual(c.expected);
      }
    });
  }

  for (const e of vectors.errors) {
    it(`${e.name}: throws, in any input order`, () => {
      for (const ops of permutations(e.operations.length).map((p) => p.map((i) => e.operations[i]))) {
        expect(() => computeCliNaming(ops)).toThrow(CliNamingError);
        expect(() => computeCliNaming(ops)).toThrow(e.error);
      }
    });
  }
});

describe('extractMetadata emits cli', () => {
  const spec = {
    paths: {
      '/clock': { put: { operationId: 'pinClock' }, head: { operationId: 'probeClock' } },
      '/secret': { get: { operationId: 'getSecret', 'x-cli': { exclude: true } } },
    },
  };

  it('sets cli on every operation (null when no command)', () => {
    const meta = extractMetadata(spec, {}, 'h');
    expect(meta.schemaVersion).toBe('2.2.0');
    const byId = Object.fromEntries(meta.operations.map((o) => [o.operationId, o.cli]));
    expect(byId).toEqual({
      pinClock: { resource: 'clock', verb: 'pin', command: ['clock', 'pin'], aliases: [], audience: 'public', positional: [] },
      probeClock: null,
      getSecret: null,
    });
  });

  it('ignores x-* entries of the Paths Object, even method-shaped ones', () => {
    const withExt = { paths: { ...spec.paths, 'x-notes': { get: { operationId: 'getClock', 'x-cli': { positional: ['bad'] } } } } };
    const meta = extractMetadata(withExt, {}, 'h');
    expect(meta.operations.map((o) => o.operationId).sort()).toEqual(['getSecret', 'pinClock', 'probeClock']);
  });

  it('inherits Path Item parameters into positional (operation level overrides)', () => {
    const s = {
      paths: {
        '/things/{id}': {
          parameters: [{ name: 'id', in: 'path', required: true }, { name: 'q', in: 'query' }],
          get: { operationId: 'getThing', parameters: [{ name: 'q', in: 'query', required: true }] },
        },
      },
    };
    const op = extractMetadata(s, {}, 'h').operations[0];
    expect(op.pathParams).toEqual(['id']);
    expect(op.queryParams).toEqual([{ name: 'q', required: true }]);
    expect(op.cli?.positional).toEqual(['id']);
  });

  it('throws on an unresolvable parameter $ref at path-item and operation level', () => {
    const bad = { $ref: '#/components/parameters/Missing' };
    const atPathItem = { paths: { '/t/{id}': { parameters: [bad], get: { operationId: 'g' } } } };
    const atOp = { paths: { '/t': { get: { operationId: 'g', parameters: [bad] } } } };
    for (const s of [atPathItem, atOp]) {
      expect(() => extractMetadata(s, {}, 'h')).toThrow(
        /Unresolved parameter \$ref '#\/components\/parameters\/Missing' in GET \/t/
      );
    }
  });

  it('lets x-cli.positional bind query and body inputs, and rejects unknown names', () => {
    const s = (positional: string[]) => ({
      paths: {
        '/things': {
          post: {
            operationId: 'createThing',
            parameters: [{ name: 'dryRun', in: 'query' }],
            requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Thing' } } } },
            'x-cli': { positional },
          },
        },
      },
      components: { schemas: { Thing: { allOf: [{ properties: { name: {} } }] } } },
    });
    expect(extractMetadata(s(['name', 'dryRun']), {}, 'h').operations[0].cli?.positional).toEqual(['name', 'dryRun']);
    expect(() => extractMetadata(s(['typo']), {}, 'h')).toThrow(CliNamingError);
    expect(() => extractMetadata(s(['typo']), {}, 'h')).toThrow(/'typo' of createThing is not a path parameter/);
  });

  it('resolves encoded and aliased parameter $refs to the terminal Parameter Object, throwing on cycles', () => {
    const spec = (params: Record<string, unknown>) => ({
      paths: {
        '/t/{id}': {
          get: { operationId: 'getT', parameters: [{ $ref: '#/components/parameters/Id%2EParam' }], 'x-cli': { positional: ['id'] } },
        },
      },
      components: { parameters: params },
    });
    const terminal = { name: 'id', in: 'path', required: true };
    expect(extractMetadata(spec({ 'Id.Param': terminal }), {}, 'h').operations[0].cli?.positional).toEqual(['id']);
    const aliased = spec({ 'Id.Param': { $ref: '#/components/parameters/A~1B' }, 'A/B': terminal });
    expect(extractMetadata(aliased, {}, 'h').operations[0].pathParams).toEqual(['id']);
    const cyclic = spec({ 'Id.Param': { $ref: '#/components/parameters/X' }, X: { $ref: '#/components/parameters/Id%2EParam' } });
    expect(() => extractMetadata(cyclic, {}, 'h')).toThrow(/Cyclic parameter \$ref chain in GET \/t\/\{id\}/);
    const dangling = spec({ 'Id.Param': { $ref: '#/components/parameters/Nope' } });
    expect(() => extractMetadata(dangling, {}, 'h')).toThrow(/Unresolved parameter \$ref/);
  });

  it('resolves encoded and aliased requestBody/response $refs, throwing on dangling or cyclic chains', () => {
    const spec = (requestBodies: Record<string, unknown>, responses: Record<string, unknown>) => ({
      paths: {
        '/t': {
          post: {
            operationId: 'postT',
            requestBody: { $ref: '#/components/requestBodies/a~1b' },
            responses: { '200': { $ref: '#/components/responses/R%2E1' } },
          },
        },
      },
      components: {
        schemas: { 'Org/Body': { properties: { name: {} } }, 'U.V': { type: 'object' }, Out: { type: 'object' } },
        requestBodies,
        responses,
      },
    });
    const body = {
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/Org~1Body' },
        },
      },
    };
    const resp = { content: { 'application/json': { schema: { $ref: '#/components/schemas/Out' } } } };
    const op = extractMetadata(
      spec({ 'a/b': { $ref: '#/components/requestBodies/Real' }, Real: body }, { 'R.1': { $ref: '#/components/responses/R2' }, R2: resp }),
      {},
      'h'
    ).operations[0];
    expect(op.requestBodyContentTypes).toEqual(['application/json']);
    expect(op.requestBodySchemaRef).toBe('Org/Body');
    expect(op.successResponseSchemaRef).toBe('Out');
    expect(() => extractMetadata(spec({}, { 'R.1': resp }), {}, 'h')).toThrow(
      /Unresolved requestBody \$ref '#\/components\/requestBodies\/a~1b' in POST \/t/
    );
    expect(() => extractMetadata(spec({ 'a/b': body }, {}), {}, 'h')).toThrow(/Unresolved response \$ref/);
    const cyc = spec({ 'a/b': { $ref: '#/components/requestBodies/X' }, X: { $ref: '#/components/requestBodies/a~1b' } }, { 'R.1': resp });
    expect(() => extractMetadata(cyc, {}, 'h')).toThrow(/Cyclic requestBody \$ref chain in POST \/t/);
  });

  it('decodes union variant schema $refs and throws on non-schema variant refs', () => {
    const s = (variantRef: string) => ({
      paths: {
        '/u': {
          post: {
            operationId: 'postU',
            requestBody: {
              content: {
                'application/json': {
                  schema: { oneOf: [{ $ref: variantRef }, { $ref: '#/components/schemas/B' }] },
                },
              },
            },
          },
        },
      },
      components: { schemas: { 'A/x': { type: 'object' }, B: { type: 'object' } } },
    });
    expect(extractMetadata(s('#/components/schemas/A~1x'), {}, 'h').operations[0].requestBodyUnionRefs).toEqual(['A/x', 'B']);
    expect(() => extractMetadata(s('https://x/s.json'), {}, 'h')).toThrow(/https:\/\/x\/s\.json/);
  });

  it('collects body fields through encoded schema $refs and keeps $ref siblings', () => {
    const s = (schema: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
      paths: {
        '/things': {
          post: {
            operationId: 'createThing',
            requestBody: { content: { 'application/json': { schema } } },
            'x-cli': { positional: ['name', 'base'] },
          },
        },
      },
      components: { schemas: { 'Base.Name': { properties: { base: {} } }, 'Org/Base': { properties: { base: {} } }, ...extra } },
    });
    const pos = (schema: Record<string, unknown>, extra?: Record<string, unknown>) =>
      extractMetadata(s(schema, extra), {}, 'h').operations[0].cli?.positional;
    // OpenAPI 3.1 top-level $ref with sibling properties
    expect(pos({ $ref: '#/components/schemas/Base%2EName', properties: { name: {} } })).toEqual(['name', 'base']);
    // JSON Pointer escape
    expect(pos({ $ref: '#/components/schemas/Org~1Base', properties: { name: {} } })).toEqual(['name', 'base']);
    // nested $ref with siblings inside a composition
    expect(pos({ allOf: [{ $ref: '#/components/schemas/Base%2EName', properties: { name: {} } }] })).toEqual(['name', 'base']);
    expect(
      pos({ $ref: '#/components/schemas/C' }, { C: { allOf: [{ $ref: '#/components/schemas/Org~1Base' }, { properties: { name: {} } }] } })
    ).toEqual(['name', 'base']);
    expect(() => pos({ $ref: '#/components/schemas/Missing' })).toThrow(/does not resolve to a component schema/);
  });

  it('fails the bundle on an unresolvable collision', () => {
    const bad = {
      paths: {
        '/a': { get: { operationId: 'getFoo' } },
        '/b': { get: { operationId: 'getFOO' } },
        '/c': { get: { operationId: 'getGetFoo' } },
      },
    };
    expect(() => extractMetadata(bad, {}, 'h')).toThrow(/duplicate command 'get-foo get'/);
  });

  it('fails the bundle on a malformed x-cli', () => {
    const bad = { paths: { '/a': { get: { operationId: 'getA', 'x-cli': { command: 'a get' } } } } };
    expect(() => extractMetadata(bad, {}, 'h')).toThrow(/#\/paths\/~1a\/get\/x-cli\/command/);
  });
});

describe('cli naming options', () => {
  const op = (operationId: string, path: string, extra: Partial<CliNamingInput> = {}): CliNamingInput => ({
    operationId, method: 'post', path, pathParams: [], ...extra,
  });

  it('defaults are the documented defaults (explicit defaults give identical output for every vector)', () => {
    for (const c of vectors.cases) {
      const implicit = computeCliNaming(c.operations);
      expect(computeCliNaming(c.operations, {})).toEqual(implicit);
      expect(
        computeCliNaming(c.operations, { verbs: DEFAULT_CLI_VERBS, collisionFallback: 'operation-id', facts: false })
      ).toEqual(implicit);
      expect(JSON.stringify(implicit)).not.toContain('positionalFacts');
    }
  });

  it('uses a configured verb list, longest first, at a word boundary', () => {
    const ops = [op('frobWidget', '/w'), op('frobnicateWidget', '/w2'), op('searchWidgets', '/w3')];
    const out = computeCliNaming(ops, { verbs: ['frob', 'frobnicate'] });
    expect(out.map((c) => c?.command)).toEqual([
      ['widget', 'frob'],
      ['widget', 'frobnicate'],
      // `search` is not configured: the leading lowercase word is still the verb.
      ['widgets', 'search'],
    ]);
    // A configured list replaces the default: `reset` is no longer a known verb.
    expect(computeCliNaming([op('resetaClock', '/c')], { verbs: ['get'] })[0]?.verb).toBe('reseta');
    expect(computeCliNaming([op('resetaClock', '/c')])[0]?.verb).toBe('reseta');
  });

  it('a configured verb changes the split where the default would not', () => {
    // The fallback takes the leading [a-z]+ run, so a verb containing digits is
    // only recognised when configured: this case discriminates config from default.
    const ops = [op('get2Widget', '/w')];
    expect(computeCliNaming(ops, { verbs: ['get2'] })[0]).toMatchObject({ verb: 'get2', command: ['widget', 'get2'] });
    const dflt = computeCliNaming(ops)[0];
    expect(dflt?.verb).toBe('get');
    expect(dflt?.command).not.toEqual(['widget', 'get2']);
    // Longest configured verb wins over a shorter configured prefix.
    expect(computeCliNaming([op('get2xWidget', '/w')], { verbs: ['get2', 'get2x'] })[0]?.verb).toBe('get2x');
    expect(computeCliNaming([op('get2xWidget', '/w')], { verbs: ['get2'] })[0]?.verb).not.toBe('get2x');
  });

  it('rejects an invalid verb list', () => {
    for (const verbs of [['Get'], [''], ['two words'], 'get' as unknown as string[]]) {
      expect(() => computeCliNaming([op('getX', '/x')], { verbs })).toThrow(CliNamingError);
    }
    expect(() => computeCliNaming([op('getX', '/x')], { verbs: ['Get'] })).toThrow(/options\.verbs\[0\]/);
  });

  it("collisionFallback 'error' throws on any derived collision, in any input order", () => {
    const ops = [op('getFoo', '/a'), op('getFOO', '/b')];
    expect(computeCliNaming(ops).map((c) => c?.command)).toEqual([['get-foo', 'get'], ['foo', 'get']]);
    for (const o of [ops, [...ops].reverse()]) {
      expect(() => computeCliNaming(o, { collisionFallback: 'error' })).toThrow(CliNamingError);
      expect(() => computeCliNaming(o, { collisionFallback: 'error' })).toThrow(/duplicate command 'foo get'/);
    }
    // ...including a derived name that equals an x-cli.command.
    const withExplicit = [op('getFoo', '/a'), op('other', '/b', { vendorExtensions: { 'x-cli': { command: ['foo', 'get'] } } })];
    expect(() => computeCliNaming(withExplicit, { collisionFallback: 'error' })).toThrow(/duplicate command 'foo get'/);
    // No collision: identical to the default.
    const clean = [op('getFoo', '/a'), op('getBar', '/b')];
    expect(computeCliNaming(clean, { collisionFallback: 'error' })).toEqual(computeCliNaming(clean));
  });

  it('rejects an unknown collisionFallback', () => {
    expect(() =>
      computeCliNaming([op('getX', '/x')], { collisionFallback: 'first' as unknown as 'error' })
    ).toThrow(/options\.collisionFallback/);
    expect(() =>
      computeCliNaming([op('getX', '/x')], { collisionFallback: null as unknown as 'error' })
    ).toThrow(/options\.collisionFallback/);
  });

  it('x-cli.command takes precedence over the operationId-derived name', () => {
    const out = computeCliNaming([op('getWidget', '/w', { vendorExtensions: { 'x-cli': { command: ['gizmo', 'show'] } } })]);
    expect(out[0]).toMatchObject({ resource: 'gizmo', verb: 'show', command: ['gizmo', 'show'] });
  });
});

describe('cli neutral facts (options.facts)', () => {
  const multipart = {
    paths: {
      '/folders/{folderId}/uploads': {
        post: {
          operationId: 'createUpload',
          parameters: [
            { name: 'folderId', in: 'path', required: true, schema: { $ref: '#/components/schemas/FolderId' } },
            { name: 'overwrite', in: 'query', schema: { type: 'boolean' } },
          ],
          requestBody: {
            content: {
              'multipart/form-data': {
                schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' }, label: { type: ['string', 'null'] } } },
              },
            },
          },
          'x-cli': { positional: ['folderId', 'file', 'overwrite'] },
        },
      },
    },
    components: { schemas: { FolderId: { type: 'string' } } },
  };

  it('emits positional location and type and body content types for a multipart operation', () => {
    const cli = extractMetadata(multipart, {}, 'h', undefined, { facts: true }).operations[0].cli;
    expect(cli?.positional).toEqual(['folderId', 'file', 'overwrite']);
    expect(cli?.positionalFacts).toEqual([
      { name: 'folderId', in: 'path', types: ['string'] },
      { name: 'file', in: 'body', types: ['string'] },
      { name: 'overwrite', in: 'query', types: ['boolean'] },
    ]);
    expect(cli?.bodyContentTypes).toEqual(['multipart/form-data']);
  });

  it('emits no facts by default, so the cli shape is unchanged', () => {
    const cli = extractMetadata(multipart, {}, 'h').operations[0].cli;
    expect(Object.keys(cli ?? {}).sort()).toEqual(['aliases', 'audience', 'command', 'positional', 'resource', 'verb']);
  });

  it('reports multi-type and undeclared types, and an empty body list without a body', () => {
    const s = {
      paths: {
        '/w/{id}': {
          get: {
            operationId: 'getW',
            parameters: [{ name: 'id', in: 'path', required: true }],
            'x-cli': { positional: ['id'] },
          },
        },
      },
    };
    const cli = extractMetadata(s, {}, 'h', undefined, { facts: true }).operations[0].cli;
    expect(cli?.positionalFacts).toEqual([{ name: 'id', in: 'path', types: [] }]);
    expect(cli?.bodyContentTypes).toEqual([]);
    const label = computeCliNaming(
      [{ operationId: 'createX', method: 'post', path: '/x', pathParams: [], bodyFields: ['label'],
        inputTypes: { 'body:label': ['string', 'null', 'string'] }, vendorExtensions: { 'x-cli': { positional: ['label'] } } }],
      { facts: true }
    )[0];
    expect(label?.positionalFacts).toEqual([{ name: 'label', in: 'body', types: ['null', 'string'] }]);
  });

  it('visits each shared composition schema once (no exponential diamond traversal)', () => {
    // S0 -> allOf [S1, S1] -> ... -> S30 -> Leaf: 2^30 paths, 31 distinct schemas.
    let leafTypeReads = 0;
    const schemas: Record<string, unknown> = {
      Leaf: { get type() { leafTypeReads++; return 'integer'; } },
    };
    const depth = 30;
    for (let i = 0; i < depth; i++) {
      const next = i + 1 === depth ? 'Leaf' : `S${i + 1}`;
      schemas[`S${i}`] = { allOf: [{ $ref: `#/components/schemas/${next}` }, { $ref: `#/components/schemas/${next}` }] };
    }
    const s = {
      components: { schemas },
      paths: { '/w/{id}': { get: { operationId: 'getW', parameters: [{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/S0' } }], 'x-cli': { positional: ['id'] } } } },
    };
    const cli = extractMetadata(s, schemas, 'h', undefined, { facts: true }).operations[0].cli;
    expect(cli?.positionalFacts).toEqual([{ name: 'id', in: 'path', types: ['integer'] }]);
    // Other metadata passes also read Leaf once; an exponential walk would read it 2^30 times.
    expect(leafTypeReads).toBeLessThanOrEqual(4);
  });

  it('still throws on a cyclic $ref chain through shared composition', () => {
    const schemas = { A: { allOf: [{ $ref: '#/components/schemas/B' }] }, B: { anyOf: [{ $ref: '#/components/schemas/A' }] } };
    const s = { components: { schemas }, paths: { '/w/{id}': { get: { operationId: 'getW', parameters: [{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/A' } }] } } } };
    expect(() => extractMetadata(s, schemas, 'h', undefined, { facts: true })).toThrow(/Cyclic \$ref chain/);
  });

  it('throws on cycles hidden by equivalent or interior pointers (parameter and body)', () => {
    const variants: Record<string, unknown>[] = [
      // Percent-encoded spelling of the same pointer.
      { A: { $ref: '#/components/schemas/%41' } },
      // Interior pointer back into the active schema.
      { A: { allOf: [{ $ref: '#/components/schemas/A/allOf/0' }] } },
    ];
    for (const schemas of variants) {
      const param = { components: { schemas }, paths: { '/w/{id}': { get: { operationId: 'getW', parameters: [{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/A' } }] } } } };
      expect(() => extractMetadata(param, schemas, 'h', undefined, { facts: true })).toThrow(/Cyclic/);
      const body = { components: { schemas }, paths: { '/w': { post: { operationId: 'postW', requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/A' } } } } } } } };
      expect(() => extractMetadata(body, schemas, 'h', undefined, { facts: true })).toThrow(/Cyclic/);
    }
  });

  it('throws on a dangling $ref in a parameter schema', () => {
    const s = { paths: { '/w/{id}': { get: { operationId: 'getW', parameters: [{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/Nope' } }] } } } };
    expect(() => extractMetadata(s, {}, 'h', undefined, { facts: true })).toThrow(/schema types of GET \/w\/\{id\} parameter id/);
  });

  it('does not resolve input schema types when facts is off (2.6.0 behaviour)', () => {
    // Interior / non-component $refs in parameter and body-field schemas bundled
    // fine under 2.6.0; type extraction must not newly reject them by default.
    const interior = '#/components/schemas/X/properties/y';
    const s = {
      components: { schemas: { X: { type: 'object', properties: { y: { type: 'string' } } } } },
      paths: {
        '/w/{id}': {
          post: {
            operationId: 'postW',
            parameters: [
              { name: 'id', in: 'path', schema: { $ref: interior } },
              { name: 'q', in: 'query', schema: { $ref: interior } },
            ],
            requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { f: { $ref: interior } } } } } },
          },
        },
      },
    };
    const op = extractMetadata(s, (s.components.schemas as Record<string, unknown>), 'h').operations[0];
    expect(op.cli).toBeDefined();
    const withFacts = extractMetadata(s, s.components.schemas, 'h', undefined, { facts: true }).operations[0];
    expect(withFacts.cli?.positionalFacts).toEqual([{ name: 'id', in: 'path', types: ['string'] }]);
  });

  const op1 = (parameters: unknown[], extra: Record<string, unknown> = {}, schemas: Record<string, unknown> = {}) => ({
    components: { schemas },
    paths: { '/w/{id}': { post: { operationId: 'postW', parameters, ...extra } } },
  });

  it('resolves interior component pointers and still throws on dangling ones', () => {
    const schemas = { X: { type: 'object', properties: { y: { type: 'integer' } } } };
    const ok = op1([{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/X/properties/y' } }], {}, schemas);
    expect(extractMetadata(ok, schemas, 'h', undefined, { facts: true }).operations[0].cli?.positionalFacts)
      .toEqual([{ name: 'id', in: 'path', types: ['integer'] }]);
    const bad = op1([{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/X/properties/nope' } }], {}, schemas);
    expect(() => extractMetadata(bad, schemas, 'h', undefined, { facts: true })).toThrow(/does not resolve/);
  });

  it('percent-decodes the whole fragment before splitting pointer tokens', () => {
    const schemas = { X: { type: 'object', properties: { y: { type: 'integer' } } } };
    const ok = op1([{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/X%2Fproperties%2Fy' } }], {}, schemas);
    expect(extractMetadata(ok, schemas, 'h', undefined, { facts: true }).operations[0].cli?.positionalFacts)
      .toEqual([{ name: 'id', in: 'path', types: ['integer'] }]);
  });

  it('accepts boolean schema targets like inline boolean schemas, but rejects scalar targets', () => {
    const schemas: Record<string, unknown> = { AnyValue: true, Bad: 42 };
    const ok = op1(
      [{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/AnyValue' } }],
      { requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { f: { $ref: '#/components/schemas/AnyValue' } } } } } } },
      schemas
    );
    expect(extractMetadata(ok, schemas, 'h', undefined, { facts: true }).operations[0].cli?.positionalFacts)
      .toEqual([{ name: 'id', in: 'path', types: [] }]);
    const bad = op1([{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/Bad' } }], {}, schemas);
    expect(() => extractMetadata(bad, schemas, 'h', undefined, { facts: true })).toThrow(/does not resolve/);
  });

  it('collects types through allOf/oneOf/anyOf in parameters and body fields, and throws on cycles', () => {
    const schemas = { Scalar: { type: 'string' }, Num: { type: 'integer' }, A: { allOf: [{ $ref: '#/components/schemas/B' }] }, B: { $ref: '#/components/schemas/A' } };
    const s = op1(
      [
        { name: 'id', in: 'path', schema: { allOf: [{ $ref: '#/components/schemas/Scalar' }] } },
        { name: 'q', in: 'query', schema: { oneOf: [{ $ref: '#/components/schemas/Num' }, { anyOf: [{ type: 'null' }] }] } },
      ],
      {
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { f: { allOf: [{ $ref: '#/components/schemas/Scalar' }] } } } } } },
        'x-cli': { positional: ['id', 'q', 'f'] },
      },
      schemas
    );
    expect(extractMetadata(s, schemas, 'h', undefined, { facts: true }).operations[0].cli?.positionalFacts).toEqual([
      { name: 'id', in: 'path', types: ['string'] },
      { name: 'q', in: 'query', types: ['integer', 'null'] },
      { name: 'f', in: 'body', types: ['string'] },
    ]);
    const cyc = op1([{ name: 'id', in: 'path', schema: { $ref: '#/components/schemas/A' } }], {}, schemas);
    expect(() => extractMetadata(cyc, schemas, 'h', undefined, { facts: true })).toThrow(/Cyclic/);
  });

  it('reads content-based parameter schemas and rejects a multi-entry content map', () => {
    const s = op1(
      [
        { name: 'id', in: 'path', schema: { type: 'string' } },
        { name: 'filter', in: 'query', content: { 'application/json': { schema: { type: 'object' } } } },
      ],
      { 'x-cli': { positional: ['id', 'filter'] } }
    );
    expect(extractMetadata(s, {}, 'h', undefined, { facts: true }).operations[0].cli?.positionalFacts?.[1])
      .toEqual({ name: 'filter', in: 'query', types: ['object'] });
    const bad = op1([{ name: 'id', in: 'path', content: { 'a/b': { schema: { type: 'string' } }, 'c/d': {} } }]);
    expect(() => extractMetadata(bad, {}, 'h', undefined, { facts: true })).toThrow(/exactly one media type/);
  });

  it('throws on an explicit positional shared by several input locations', () => {
    const base = { operationId: 'createX', method: 'post', path: '/x', pathParams: [] as string[] };
    for (const [q, b] of [[['n'], ['n']]] as const) {
      expect(() =>
        computeCliNaming([{ ...base, queryParams: [...q], bodyFields: [...b], vendorExtensions: { 'x-cli': { positional: ['n'] } } }], { facts: true })
      ).toThrow(/positional\/0: .*'n'.*ambiguous: it matches query, body/);
    }
    expect(() =>
      computeCliNaming([{ ...base, path: '/x/{n}', pathParams: ['n'], queryParams: ['n'], vendorExtensions: { 'x-cli': { positional: ['n'] } } }], { facts: true })
    ).toThrow(/ambiguous: it matches path, query/);
    // A derived (path-template) positional keeps its path location.
    const derived = computeCliNaming([{ ...base, operationId: 'getX', method: 'get', path: '/x/{n}', pathParams: ['n'], queryParams: ['n'] }], { facts: true })[0];
    expect(derived?.positionalFacts).toEqual([{ name: 'n', in: 'path', types: [] }]);
  });

  it('collects body fields from every request body media type (form, xml, vendor types)', () => {
    for (const ct of ['application/x-www-form-urlencoded', 'multipart/form-data', 'application/xml', 'application/vnd.custom']) {
      const s = op1([{ name: 'id', in: 'path', schema: { type: 'string' } }], {
        requestBody: { content: { [ct]: { schema: { type: 'object', properties: { f: { type: 'integer' } } } } } },
        'x-cli': { positional: ['id', 'f'] },
      });
      expect(extractMetadata(s, {}, 'h', undefined, { facts: true }).operations[0].cli?.positionalFacts?.[1], ct)
        .toEqual({ name: 'f', in: 'body', types: ['integer'] });
    }
  });

  it('throws when a positional matches both a query parameter and a form field', () => {
    const s = op1(
      [
        { name: 'id', in: 'path', schema: { type: 'string' } },
        { name: 'n', in: 'query', schema: { type: 'string' } },
      ],
      {
        requestBody: { content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', properties: { n: { type: 'string' } } } } } },
        'x-cli': { positional: ['id', 'n'] },
      }
    );
    expect(() => extractMetadata(s, {}, 'h', undefined, { facts: true })).toThrow(/'n'.*ambiguous: it matches query, body/);
  });

  it('rejects a non-boolean facts option', () => {
    for (const facts of ['false', 1, null]) {
      expect(() => computeCliNaming([], { facts } as never)).toThrow(/options\.facts: expected a boolean/);
    }
  });
});

describe('x-cli.table hint', () => {
  const spec = (xCli?: unknown) => ({
    paths: {
      '/things': {
        get: {
          operationId: 'searchThings',
          ...(xCli === undefined ? {} : { 'x-cli': xCli }),
          'x-mcp': false,
        },
      },
    },
  });

  it('accepts a valid hint and passes it to spec-metadata unchanged', () => {
    const table = { columns: ['key', { path: 'spec.name', header: 'NAME' }, { path: 'state' }] };
    const m = extractMetadata(spec({ table }), {}, 'h');
    const op = m.operations.find((o) => o.operationId === 'searchThings')!;
    expect(op.vendorExtensions?.['x-cli']).toEqual({ table });
    // A display-only hint leaves naming and the x-mcp operator default alone.
    expect(op.cli).toEqual(extractMetadata(spec(), {}, 'h').operations[0]!.cli);
    expect(op.cli?.audience).toBe('operator');
  });

  it('leaves output unchanged without the hint', () => {
    const m = extractMetadata(spec(), {}, 'h');
    expect(m.operations[0]!.vendorExtensions).toEqual({ 'x-mcp': false });
    expect(m.operations[0]!.cli?.audience).toBe('operator');
  });

  it.each([
    ['not an object', 'cols', /x-cli\/table: x-cli\.table must be an object/],
    ['unknown key', { columns: ['a'], width: 3 }, /x-cli\/table\/width: unknown x-cli\.table key 'width'/],
    ['missing columns', {}, /x-cli\/table\/columns: x-cli\.table\.columns must be a non-empty array/],
    ['empty columns', { columns: [] }, /x-cli\.table\.columns must be a non-empty array/],
    ['column of wrong type', { columns: [3] }, /x-cli\/table\/columns\/0: x-cli\.table column must be a path or \{path, header\}/],
    ['column without path', { columns: [{ header: 'H' }] }, /columns\/0\/path: x-cli\.table column needs a string path/],
    ['unknown column key', { columns: [{ path: 'a', width: 2 }] }, /columns\/0\/width: unknown x-cli\.table column key 'width'/],
    ['non-string header', { columns: [{ path: 'a', header: 1 }] }, /columns\/0\/header: x-cli\.table column header must be a string/],
    ['empty path', { columns: [''] }, /x-cli\.table column path '' is not a dotted field path/],
    ['empty path segment', { columns: ['a..b'] }, /x-cli\.table column path 'a\.\.b' is not a dotted field path/],
  ])('rejects a malformed hint: %s', (_name, table, msg) => {
    expect(() => extractMetadata(spec({ table }), {}, 'h')).toThrow(CliNamingError);
    expect(() => extractMetadata(spec({ table }), {}, 'h')).toThrow(msg);
  });
});
