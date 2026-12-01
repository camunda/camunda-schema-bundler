/**
 * Golden test (camunda-schema-bundler#65): for the spec d8ctl 0.13.0 was
 * built from (specHash sha256:dcfd1b01…0266), every operation's `cli` name
 * must equal d8ctl 0.13.0's catalog (`d8ctl catalog --json`, namespace
 * `cluster`).
 *
 * Fixtures:
 * - d8ctl-0.13.0/paths.json — the `paths` of d8ctl v0.13.0's committed
 *   `external-spec/bundled/rest-api.bundle.json`, trimmed to what naming
 *   reads (operationId, path/query parameters, x-* extensions).
 * - d8ctl-0.13.0/catalog-names.json — (operationId → resource, verb,
 *   positional, operatorOnly) from `d8ctl catalog --json` of 0.13.0.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMetadata } from '../src/metadata.js';

const dir = join(import.meta.dirname, 'fixtures', 'd8ctl-0.13.0');
const spec = JSON.parse(readFileSync(join(dir, 'paths.json'), 'utf8'));
const golden = JSON.parse(readFileSync(join(dir, 'catalog-names.json'), 'utf8')) as {
  commands: {
    operationId: string;
    resource: string;
    verb: string;
    positional: string[];
    operatorOnly: boolean;
  }[];
};

describe('cli naming golden: d8ctl 0.13.0 catalog', () => {
  const meta = extractMetadata(spec, {}, 'golden');

  it('names exactly the operations d8ctl 0.13.0 exposes', () => {
    const named = meta.operations.filter((o) => o.cli).map((o) => o.operationId).sort();
    expect(named).toEqual(golden.commands.map((c) => c.operationId).sort());
  });

  it('every (operationId → resource, verb, positional, audience) matches the catalog', () => {
    const byId = new Map(meta.operations.map((o) => [o.operationId, o]));
    const actual = golden.commands.map((g) => {
      const cli = byId.get(g.operationId)?.cli;
      if (!cli) throw new Error(`no cli for ${g.operationId}`);
      return {
        operationId: g.operationId,
        resource: cli.resource,
        verb: cli.verb,
        positional: cli.positional,
        operatorOnly: cli.audience === 'operator',
      };
    });
    expect(actual).toEqual(golden.commands);
  });

  it('every operation carries a cli key', () => {
    for (const op of meta.operations) expect(op).toHaveProperty('cli');
  });
});
