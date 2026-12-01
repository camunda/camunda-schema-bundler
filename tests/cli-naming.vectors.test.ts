/**
 * Runs the published shared test vectors (fixtures/cli-naming.json) that
 * d8ctl uses to keep its runtime-extension naming identical, and guards the
 * order-independence of the collision rule for every case.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeCliNaming, CliNamingError, type CliNamingInput } from '../src/cli-naming.js';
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
    expect(meta.schemaVersion).toBe('2.1.0');
    const byId = Object.fromEntries(meta.operations.map((o) => [o.operationId, o.cli]));
    expect(byId).toEqual({
      pinClock: { resource: 'clock', verb: 'pin', command: ['clock', 'pin'], aliases: [], audience: 'public', positional: [] },
      probeClock: null,
      getSecret: null,
    });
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
