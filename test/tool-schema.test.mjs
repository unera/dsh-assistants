import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createPlugin } from '../index.mjs';

// Collect the tool definitions the plugin hands to the host tools service.
function registeredDefinitions(register = () => () => {}) {
  const definitions = [];
  const warnings = [];
  const tools = {
    register(definition) {
      definitions.push(definition);
      return register(definition);
    }
  };
  const ctx = {
    inject(names, callback) {
      if (names.includes('tools')) callback({ tools, effect() {} });
    },
    on() {},
    effect() {},
    get() {}
  };
  // `log` goes through `deps`, which is the documented hook: the default sink is the
  // host console, so a test that wants to inspect the lines has to inject one.
  const log = { warn: (message) => warnings.push(message), info() {}, debug() {}, error() {} };
  const dispose = createPlugin({ home: mkdtempSync(join(tmpdir(), 'dsh-assistants-test-')) }, { log }).mount(ctx);
  return { definitions, warnings, dispose };
}

function typeArrays(schema, path = 'schema', found = []) {
  if (schema === null || typeof schema !== 'object') return found;
  if (Array.isArray(schema.type)) found.push(`${path}.type`);
  for (const [key, value] of Object.entries(schema)) {
    if (value !== null && typeof value === 'object') typeArrays(value, `${path}.${key}`, found);
  }
  return found;
}

// The real host validator, when a DSH install is reachable from this machine.
async function hostTools() {
  const candidates = [];
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
    candidates.push(join(root, '@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js'));
  } catch {
    // no npm on PATH
  }
  for (const file of candidates) {
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  return null;
}

test('tool schemas use single type strings (DSH rejects type arrays)', () => {
  const { definitions, dispose } = registeredDefinitions();
  assert.deepEqual(definitions.map((d) => d.name), [
    'pair_memory_save', 'memory_search', 'memory_update', 'memory_forget', 'memory_list', 'memory_move'
  ]);
  for (const definition of definitions) {
    assert.deepEqual(typeArrays(definition.parameters), [], `${definition.name} parameters`);
    assert.deepEqual(typeArrays(definition.output.schema), [], `${definition.name} output`);
  }
  dispose?.();
});

test('a rejected tool is logged, not thrown', () => {
  const { warnings, dispose } = registeredDefinitions(() => {
    throw new Error('tool "pair_memory_save" is already registered');
  });
  assert.ok(warnings.some((w) => w.includes('cannot register pair_memory_save')));
  dispose?.();
});

test('the installed DSH host accepts every tool definition', async (t) => {
  const host = await hostTools();
  if (host === null) {
    t.skip('no DSH install found');
    return;
  }
  const { definitions, dispose } = registeredDefinitions();
  for (const definition of definitions) {
    assert.doesNotThrow(() => host.assertSupportedJsonSchema(definition.output.schema), definition.name);
  }
  dispose?.();
});

test('the plugin takes over the mneme memory tools but keeps save distinct', () => {
  // The plugin replaces dsh-mneme (spec §1), so it takes over four of its names;
  // the save tool keeps its own name so it never collides with mneme's memory_save.
  const stillMneme = ['memory_save', 'memory_get', 'memory_delete', 'memory_archive', 'memory_register_document', 'memory_runtime'];
  const { definitions, dispose } = registeredDefinitions();
  const names = definitions.map((definition) => definition.name);
  assert.equal(names.includes('pair_memory_save'), true);
  assert.equal(names.includes('memory_search'), true);
  assert.equal(names.includes('memory_update'), true);
  assert.equal(names.includes('memory_forget'), true);
  assert.equal(names.includes('memory_list'), true);
  for (const name of stillMneme) assert.equal(names.includes(name), false, name);
  dispose?.();
});
