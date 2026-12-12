#!/usr/bin/env node
/**
 * Regenerate tests/fixtures/served-inline-tenant/rest-api.yaml (#73).
 *
 * A running cluster serves its OpenAPI document with every `$ref` inlined
 * (https://github.com/camunda/camunda/issues/73332), so the `oneOf` variants
 * of e.g. createProcessInstance have no component name. This script takes a
 * bundled upstream spec and reproduces that shape for the operations whose
 * request-body union variants carry an optional tenantId: it keeps their
 * request bodies with every `#/components/schemas/*` ref inlined, replaces
 * their responses with a minimal one, and drops the components.
 *
 * Usage:
 *   node dist/cli.js --fetch --ref main --output-dir .scratch/spec \
 *     --output-spec .scratch/bundled.json
 *   node scripts/make-served-inline-tenant-fixture.mjs .scratch/bundled.json <upstream-sha>
 */
import fs from 'node:fs';
import path from 'node:path';

const OPS = ['createProcessInstance', 'suspendProcessDefinitions', 'resumeProcessDefinitions'];
const [, , input, sha] = process.argv;
if (!input || !sha) throw new Error('usage: make-served-inline-tenant-fixture.mjs <bundled.json> <upstream-sha>');

const spec = JSON.parse(fs.readFileSync(input, 'utf8'));
const schemas = spec.components?.schemas ?? {};
const PREFIX = '#/components/schemas/';

function inline(node, stack) {
  if (Array.isArray(node)) return node.map((n) => inline(n, stack));
  if (!node || typeof node !== 'object') return node;
  if (typeof node.$ref === 'string') {
    if (!node.$ref.startsWith(PREFIX)) throw new Error(`unexpected $ref ${node.$ref}`);
    const name = node.$ref.slice(PREFIX.length);
    if (stack.includes(name)) throw new Error(`recursive schema ${name}: cannot inline`);
    const target = schemas[name];
    if (!target) throw new Error(`unknown schema ${name}`);
    const { $ref: _ref, ...siblings } = node;
    const resolved = inline(target, [...stack, name]);
    return Object.keys(siblings).length ? { ...resolved, ...inline(siblings, stack) } : resolved;
  }
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, inline(v, stack)]));
}

const paths = {};
const found = new Set();
for (const [p, item] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (!OPS.includes(op?.operationId)) continue;
    found.add(op.operationId);
    paths[p] ??= {};
    paths[p][method] = {
      operationId: op.operationId,
      requestBody: inline(op.requestBody, []),
      responses: { '200': { description: 'OK' } },
    };
  }
}
const missing = OPS.filter((o) => !found.has(o));
if (missing.length) throw new Error(`operations not found: ${missing.join(', ')}`);

const out = {
  openapi: spec.openapi,
  info: {
    title: `Served-shape fixture (inlined $refs) from camunda/camunda@${sha}`,
    version: spec.info?.version ?? '0',
  },
  paths,
};
const dest = path.join('tests', 'fixtures', 'served-inline-tenant', 'rest-api.yaml');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${dest}`);
