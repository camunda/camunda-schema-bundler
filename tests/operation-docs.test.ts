import { describe, it, expect } from 'vitest';
import { extractMetadata } from '../src/metadata.js';

const schemas: Record<string, unknown> = {
  LongKey: { type: 'string', description: 'A key' },
  Page: {
    type: 'object',
    properties: { limit: { type: 'integer' }, after: { type: 'string' } },
  },
  Node: {
    type: 'object',
    description: 'Recursive',
    properties: { children: { type: 'array', items: { $ref: '#/components/schemas/Node' } } },
  },
  SearchRequest: {
    type: 'object',
    required: ['page'],
    properties: {
      page: { $ref: '#/components/schemas/Page' },
      filter: { type: 'object', properties: { key: { $ref: '#/components/schemas/LongKey' } } },
    },
  },
  SearchResult: {
    type: 'object',
    properties: { items: { type: 'array', items: { $ref: '#/components/schemas/Node' } } },
  },
  Unused: { type: 'string' },
};

function makeSpec(extraSchemas: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    openapi: '3.0.3',
    paths: {
      '/things/{thingKey}/search': {
        parameters: [
          {
            name: 'thingKey',
            in: 'path',
            required: true,
            description: 'The thing key.',
            example: '2251799813685249',
            schema: { $ref: '#/components/schemas/LongKey' },
          },
        ],
        post: {
          operationId: 'searchThings',
          parameters: [
            {
              name: 'verbose',
              in: 'query',
              description: 'Verbose output.',
              examples: { on: { value: true } },
              schema: { type: 'boolean' },
            },
            { name: 'bare', in: 'query', schema: { type: 'string' } },
          ],
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/SearchRequest' } } },
          },
          responses: {
            '200': {
              content: { 'application/json': { schema: { $ref: '#/components/schemas/SearchResult' } } },
            },
          },
        },
      },
    },
    components: { schemas: { ...schemas, ...extraSchemas } },
  };
}

describe('operation parameter docs and component schemas (#75)', () => {
  const spec = makeSpec();
  const md = extractMetadata(spec, (spec.components as { schemas: Record<string, unknown> }).schemas, 'h');
  const op = md.operations.find((o) => o.operationId === 'searchThings')!;

  it('bumps schemaVersion to 2.2.0', () => {
    expect(md.schemaVersion).toBe('2.2.0');
  });

  it('documents path and query parameters', () => {
    expect(op.parameters).toEqual([
      {
        name: 'thingKey',
        in: 'path',
        required: true,
        description: 'The thing key.',
        example: '2251799813685249',
        schema: { $ref: '#/components/schemas/LongKey' },
      },
      {
        name: 'verbose',
        in: 'query',
        required: false,
        description: 'Verbose output.',
        examples: { on: { value: true } },
        schema: { type: 'boolean' },
      },
      { name: 'bare', in: 'query', required: false, schema: { type: 'string' } },
    ]);
    expect(op.queryParams.find((q) => q.name === 'verbose')).toEqual({
      name: 'verbose',
      required: false,
      description: 'Verbose output.',
      examples: { on: { value: true } },
      schema: { type: 'boolean' },
    });
  });

  it('publishes the transitive, cycle-safe closure of referenced component schemas', () => {
    expect(Object.keys(md.schemas).sort()).toEqual(['LongKey', 'Node', 'Page', 'SearchRequest', 'SearchResult']);
    expect(md.schemas['SearchRequest']).toEqual(schemas['SearchRequest']);
    expect(md.schemas[op.requestBodySchemaRef!]).toBeDefined();
    expect(md.schemas[op.successResponseSchemaRef!]).toBeDefined();
    expect(md.integrity.totalSchemas).toBe(5);
  });

  it('deep-clones schemas so metadata is independent of the spec', () => {
    (md.schemas['Page'] as { type: string }).type = 'mutated';
    expect((schemas['Page'] as { type: string }).type).toBe('object');
  });

  it('throws on a dangling component schema ref', () => {
    const bad = makeSpec({ SearchResult: { $ref: '#/components/schemas/Missing' } });
    expect(() =>
      extractMetadata(bad, (bad.components as { schemas: Record<string, unknown> }).schemas, 'h')
    ).toThrow(/Missing/);
  });

  function withParam(param: Record<string, unknown>, extraSchemas: Record<string, unknown> = {}) {
    const s = makeSpec(extraSchemas);
    const post = (s.paths as Record<string, Record<string, { parameters: unknown[] }>>)['/things/{thingKey}/search'].post;
    post.parameters = [param];
    return () => extractMetadata(s, (s.components as { schemas: Record<string, unknown> }).schemas, 'h');
  }

  it.each([['a string', 'nope'], ['an array', [1]]])('throws when parameter examples is %s', (_l, examples) => {
    expect(withParam({ name: 'q', in: 'query', examples, schema: { type: 'string' } })).toThrow(
      /parameter 'q' examples must be an object map/
    );
  });

  it('throws on malformed percent-encoding in a schema $ref', () => {
    expect(withParam({ name: 'q', in: 'query', schema: { $ref: '#/components/schemas/Bad%ZZ' } })).toThrow(
      /malformed percent-encoding/
    );
  });

  it('publishes the root component of an interior pointer ref', () => {
    const m = withParam({ name: 'q', in: 'query', schema: { $ref: '#/components/schemas/Page/properties/limit' } })();
    expect(m.schemas['Page']).toBeDefined();
  });

  it('throws on an interior pointer ref whose root component is missing', () => {
    expect(withParam({ name: 'q', in: 'query', schema: { $ref: '#/components/schemas/Gone/properties/x' } })).toThrow(
      /Gone/
    );
  });

  it('takes a content-based parameter schema from its single media type', () => {
    const m = withParam({
      name: 'q',
      in: 'query',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } },
    })();
    const o = m.operations.find((x) => x.operationId === 'searchThings')!;
    expect(o.parameters.find((x) => x.name === 'q')!.schema).toEqual({ $ref: '#/components/schemas/Page' });
    expect(m.schemas['Page']).toBeDefined();
  });

  it('throws on a content-based parameter with multiple media types', () => {
    expect(
      withParam({
        name: 'q',
        in: 'query',
        content: { 'application/json': { schema: {} }, 'text/plain': { schema: {} } },
      })
    ).toThrow(/exactly one media type/);
  });

  it('throws on an interior pointer ref whose target is missing although the root exists', () => {
    expect(
      withParam({ name: 'q', in: 'query', schema: { $ref: '#/components/schemas/Page/properties/missing' } })
    ).toThrow(/Page\/properties\/missing/);
  });

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'publishes a component named %s (no prototype collision)',
    (name) => {
      const extra = JSON.parse(`{"${name}": {"type": "string"}}`) as Record<string, unknown>;
      const m = withParam({ name: 'q', in: 'query', schema: { $ref: `#/components/schemas/${name}` } }, extra)();
      expect(Object.prototype.hasOwnProperty.call(m.schemas, name)).toBe(true);
      expect((m.schemas as Record<string, { type: string }>)[name].type).toBe('string');
    }
  );

  it.each(['constructor', '__proto__'])('throws on a dangling ref to a component named %s', (name) => {
    expect(withParam({ name: 'q', in: 'query', schema: { $ref: `#/components/schemas/${name}` } })).toThrow(
      new RegExp(`'${name}' does not resolve`)
    );
  });

  it.each([
    ['example', { example: { $ref: '#/components/schemas/NotReal' } }],
    ['default', { default: { $ref: '#/components/schemas/NotReal' } }],
    ['enum', { enum: [{ $ref: '#/components/schemas/NotReal' }] }],
    ['const', { const: { $ref: '#/components/schemas/NotReal' } }],
    ['examples', { examples: [{ $ref: '#/components/schemas/NotReal' }] }],
    ['x- extension', { 'x-meta': { $ref: '#/components/schemas/NotReal' } }],
  ])('ignores $ref-shaped literal payload in %s', (_l, literal) => {
    const m = withParam({ name: 'q', in: 'query', schema: { type: 'object', ...literal } })();
    expect(m.schemas['NotReal']).toBeUndefined();
  });

  it('still follows refs in properties named like literal keywords', () => {
    const m = withParam({
      name: 'q',
      in: 'query',
      schema: { type: 'object', properties: { example: { $ref: '#/components/schemas/Page' } } },
    })();
    expect(m.schemas['Page']).toBeDefined();
  });
});

describe('parameter vendor extensions (#78)', () => {
  function docsFor(param: Record<string, unknown>) {
    const spec: Record<string, unknown> = {
      openapi: '3.0.3',
      paths: {
        '/things/{thingKey}': {
          get: {
            operationId: 'getThing',
            parameters: [param],
            responses: { '204': { description: 'ok' } },
          },
        },
      },
      components: { schemas: {} },
    };
    const md = extractMetadata(spec, {}, 'h');
    return md.operations.find((o) => o.operationId === 'getThing')!;
  }

  it('forwards parameter-level x- extensions (deep-cloned) to parameters[] and queryParams[]', () => {
    const meta = { owner: 'team' };
    const op = docsFor({
      name: 'tenantId',
      in: 'query',
      'x-added-in-version': '8.9.0',
      'x-meta': meta,
      schema: { type: 'string', 'x-added-in-version': '8.8.0' },
    });
    expect(op.parameters[0]).toEqual({
      name: 'tenantId',
      in: 'query',
      required: false,
      'x-added-in-version': '8.9.0',
      'x-meta': { owner: 'team' },
      schema: { type: 'string', 'x-added-in-version': '8.8.0' },
    });
    expect(op.queryParams[0]['x-added-in-version']).toBe('8.9.0');
    meta.owner = 'mutated';
    expect(op.parameters[0]['x-meta']).toEqual({ owner: 'team' });
  });

  it('does not forward non-extension keys', () => {
    const op = docsFor({ name: 'q', in: 'query', deprecated: true, schema: { type: 'string' } });
    expect(op.parameters[0]).not.toHaveProperty('deprecated');
  });
});
