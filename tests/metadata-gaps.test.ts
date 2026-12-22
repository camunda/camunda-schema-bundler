import { describe, it, expect } from 'vitest';
import { extractMetadata } from '../src/metadata.js';

function run(parameters: unknown[], componentParameters: Record<string, unknown> = {}) {
  const spec: Record<string, unknown> = {
    openapi: '3.1.0',
    paths: { '/x': { get: { operationId: 'getX', parameters, responses: { '200': { description: 'ok' } } } } },
    components: { schemas: { Key: { type: 'string' } }, parameters: componentParameters },
  };
  const md = extractMetadata(spec, (spec.components as { schemas: Record<string, unknown> }).schemas, 'h');
  return md.operations.find((o) => o.operationId === 'getX')!;
}

describe('metadata gaps (#77)', () => {
  const shared = { name: 'key', in: 'query', description: 'Shared.', schema: { $ref: '#/components/schemas/Key' } };

  it('carries a description override on a parameter $ref', () => {
    const op = run([{ $ref: '#/components/parameters/Key', description: 'Overridden.' }], { Key: shared });
    expect(op.parameters[0].description).toBe('Overridden.');
    expect(op.queryParams[0].description).toBe('Overridden.');
  });

  it('uses the override closest to the use site through a ref chain', () => {
    const op = run([{ $ref: '#/components/parameters/Alias' }], {
      Alias: { $ref: '#/components/parameters/Key', description: 'Alias text.' },
      Key: shared,
    });
    expect(op.parameters[0].description).toBe('Alias text.');
  });

  it('keeps the component description without an override', () => {
    const op = run([{ $ref: '#/components/parameters/Key' }], { Key: shared });
    expect(op.parameters[0].description).toBe('Shared.');
  });

  it('throws on a non-string description override', () => {
    expect(() => run([{ $ref: '#/components/parameters/Key', description: 3 }], { Key: shared })).toThrow(
      /description override must be a string/
    );
  });

  it('throws on a non-string override deeper in the chain even when a closer override exists', () => {
    expect(() =>
      run([{ $ref: '#/components/parameters/Alias', description: 'Local' }], {
        Alias: { $ref: '#/components/parameters/Key', description: 3 },
        Key: shared,
      })
    ).toThrow(/description override must be a string/);
  });

  it('keeps boolean schemas as booleans', () => {
    const op = run([
      { name: 'any', in: 'query', schema: true },
      { name: 'none', in: 'query', content: { 'application/json': { schema: false } } },
    ]);
    expect(op.parameters.map((p) => p.schema)).toEqual([true, false]);
  });

  it('throws on a schema that is neither an object nor a boolean', () => {
    expect(() => run([{ name: 'bad', in: 'query', schema: 'string' }])).toThrow(/object or a boolean schema/);
  });

  it('keeps media-type examples of a content parameter', () => {
    const op = run([
      {
        name: 'filter',
        in: 'query',
        content: { 'application/json': { schema: { type: 'object' }, example: { a: 1 }, examples: undefined } },
      },
      {
        name: 'f2',
        in: 'query',
        content: { 'application/json': { schema: { type: 'object' }, examples: { one: { value: { b: 2 } } } } },
      },
    ]);
    expect(op.parameters[0].example).toEqual({ a: 1 });
    expect(op.parameters[1].examples).toEqual({ one: { value: { b: 2 } } });
  });

  it('throws when examples sit on both the parameter and its media type', () => {
    expect(() =>
      run([
        { name: 'f', in: 'query', example: 1, content: { 'application/json': { schema: {}, example: 2 } } },
      ])
    ).toThrow(/both the parameter and its media type/);
  });
});
