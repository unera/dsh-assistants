import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createPlugin, personaPromptToolValue } from '../index.mjs';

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
    get() {},
    logger: { warn: (message) => warnings.push(message), info() {} }
  };
  const dispose = createPlugin({ home: mkdtempSync(join(tmpdir(), 'dsh-assistants-test-')) }).mount(ctx);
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
  assert.deepEqual(definitions.map((d) => d.name), ['memory_save', 'persona_prompt']);
  for (const definition of definitions) {
    assert.deepEqual(typeArrays(definition.parameters), [], `${definition.name} parameters`);
    assert.deepEqual(typeArrays(definition.output.schema), [], `${definition.name} output`);
  }
  dispose?.();
});

test('one rejected tool does not take the other one down', () => {
  const { definitions, warnings, dispose } = registeredDefinitions((definition) => {
    if (definition.name === 'memory_save') throw new Error('tool "memory_save" is already registered');
    return () => {};
  });
  assert.deepEqual(definitions.map((d) => d.name), ['memory_save', 'persona_prompt']);
  assert.ok(warnings.some((w) => w.includes('cannot register memory_save')));
  assert.ok(!warnings.some((w) => w.includes('persona_prompt')));
  dispose?.();
});

test('persona_prompt value matches its output schema', () => {
  const value = personaPromptToolValue({
    ok: true,
    assistantId: 'a-1',
    userId: null,
    text: 'body',
    memoryKeys: { about: 'x' },
    sections: [],
    truncated: false
  });
  assert.deepEqual(value, { ok: true, assistantId: 'a-1', text: 'body' });
  assert.deepEqual(personaPromptToolValue({ ok: false, error: 'unknown-assistant', assistantId: 'zz' }), {
    ok: false,
    assistantId: 'zz',
    error: 'unknown-assistant'
  });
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
  const persona = definitions.find((d) => d.name === 'persona_prompt');
  const sample = personaPromptToolValue({ ok: true, assistantId: 'a-1', userId: 'u-1', text: 'body', sections: [] });
  assert.deepEqual(host.validateJsonSchemaValue(persona.output.schema, sample, 'value'), []);
  dispose?.();
});
