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
});
