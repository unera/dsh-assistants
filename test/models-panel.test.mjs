// The models tab, rendered for real with a hook stub — the same failure mode the
// panels test exists for: a component that throws while the host boundary swallows it
// looks like a blank tab, not like a bug.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const noop = () => {};

/**
 * Evaluate `src/client/models.js` with `react` and `./api.js` replaced by stubs.
 *
 * The module has no other imports, so stripping the import lines and handing the
 * needed bindings to a `new Function` is enough — no bundler, no browser.
 *
 * @param {object} [options]
 * @param {object} [options.catalog] answer `getModels()` would give
 * @returns {Promise<object>} the module exports
 */
async function loadModels(options = {}) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const source = await readFile(path.join(root, 'src/client/models.js'), 'utf8');
  const body = source
    .replace(/^import .*$/gm, '')
    // The two export forms this module uses become property writes. A plain
    // `replaceAll('export ', 'module.exports.')` produced `module.exports.const`, which
    // is a syntax error rather than a test failure — hence the anchored patterns.
    .replace(/^export const (\w+)/gm, 'const $1 = module.exports.$1')
    .replace(/^export function (\w+)\s*\(/gm, 'const $1 = module.exports.$1 = function $1(');
  const factory = new Function(
    'h',
    'useEffect',
    'useState',
    'getModels',
    `
    const module = { exports: {} };
    ${body}
    return module.exports;
    `
  );
  return factory(
    (type, props, ...children) => ({ type, props: props ?? {}, children }),
    // The panel fetches in an effect; the stub does not run it, so the render under
    // test is the loading state — exactly what the browser shows first.
    () => {},
    (initial) => {
      if (typeof initial !== 'function') return [initial, noop];
      // useState in ModelsPanel holds the catalogue object.
      return [options.catalog ?? { loading: true, available: false, providers: [], error: null }, noop];
    },
    async () => ({ ok: false, available: false, providers: [], error: 'llm-unavailable' })
  );
}

const t = (key) => key;

/** Repository root, for the source-level guard below. */
function root() {
  return fileURLToPath(new URL('..', import.meta.url));
}

/** Collect every element matching `predicate` from a rendered tree. */
function collect(node, predicate, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, predicate, found);
    return found;
  }
  if (predicate(node)) found.push(node);
  for (const child of node.children ?? []) collect(child, predicate, found);
  return found;
}

const byClass = (name) => (node) => node.props?.className === name;

const catalog = {
  loading: false,
  available: true,
  error: null,
  providers: [
    {
      id: 'p-1',
      name: 'Provider One',
      models: [
        { id: 'm-fast', name: 'Fast', defaultEffort: 'low', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
        { id: 'm-deep', name: 'Deep', defaultEffort: null, efforts: [] }
      ]
    },
    { id: 'p-2', name: 'Provider Two', models: [] }
  ]
};

const models = {
  policy: 'card',
  advanced: { provider: 'p-1', model: 'm-fast', effort: 'high' },
  simple: { provider: '', model: '', effort: '' }
};

test('the models tab renders the policy and both slots', async () => {
  const api = await loadModels({ catalog });
  const tree = api.ModelsPanel({ t, models, onChange: noop });
  const selects = collect(tree, (node) => node.type === 'select');
  // The policy plus provider/model/effort for each of two slots.
  assert.equal(selects.length, 7, `expected seven selects, got ${selects.length}`);
  const labels = collect(tree, byClass('da-field__label')).map((node) => node.children[0]);
  assert.ok(labels.includes('models.policy'));
  assert.ok(labels.includes('models.tier.advanced'));
  assert.ok(labels.includes('models.tier.simple'));
  // Every policy is offered, in the documented order, with the stored one selected.
  assert.deepEqual(selects[0].children.map((option) => option.props.value), ['inherit', 'card', 'advanced', 'simple']);
  assert.equal(selects[0].props.value, 'card');
  // The advanced slot carries the stored route; the empty slot offers nothing.
  assert.equal(selects[1].props.value, 'p-1');
  assert.equal(selects[2].props.value, 'm-fast');
  assert.equal(selects[3].props.value, 'high');
  assert.equal(selects[4].props.value, '');
  assert.equal(selects[5].props.disabled, true, 'no provider means no models to choose');
});

test('only providers that offer models are listed, plus whatever is already saved', async () => {
  const api = await loadModels({ catalog });
  // p-2 advertises nothing, so it is not a choice — but a route already pointing at it
  // stays visible instead of looking as if nothing were set.
  assert.deepEqual(api.providerChoices(catalog, { provider: '' }).map((entry) => entry.id), ['p-1']);
  assert.deepEqual(api.providerChoices(catalog, { provider: 'p-2' }).map((entry) => entry.id), ['p-1', 'p-2']);
  assert.deepEqual(api.providerChoices(null, { provider: 'p-1' }).map((entry) => entry.id), []);
});

test('a chosen provider offers its models, and a chosen model its efforts', async () => {
  const api = await loadModels({ catalog });
  const options = api.routeOptions(catalog, models.advanced);
  assert.deepEqual(options.providers.map((provider) => provider.id), ['p-1', 'p-2']);
  assert.deepEqual(options.models.map((model) => model.id), ['m-fast', 'm-deep']);
  assert.deepEqual(options.efforts.map((effort) => effort.id), ['low', 'high']);
  // Nothing chosen yet, or no catalogue at all: empty lists, no throw.
  assert.deepEqual(api.routeOptions(catalog, { provider: '', model: '' }).models, []);
  assert.deepEqual(api.routeOptions(null, models.advanced).providers, []);
});

test('changing the provider clears a model it no longer offers, and keeps the same one', async () => {
  const api = await loadModels({ catalog });
  const switched = api.withProvider(models, 'advanced', 'p-2');
  assert.deepEqual(switched.advanced, { provider: 'p-2', model: '', effort: '' });
  assert.equal(switched.policy, 'card', 'the rest of the settings are untouched');
  const same = api.withProvider(models, 'advanced', 'p-1');
  assert.deepEqual(same.advanced, { provider: 'p-1', model: 'm-fast', effort: 'high' });
});

test('changing the model resets the effort to the model default', async () => {
  const api = await loadModels({ catalog });
  const next = api.withModel(models, 'advanced', 'm-deep');
  assert.deepEqual(next.advanced, { provider: 'p-1', model: 'm-deep', effort: '' });
  assert.deepEqual(next.simple, models.simple);
});

test('a catalogue the host did not report says so instead of showing empty selects', async () => {
  const api = await loadModels();
  const tree = api.ModelsPanel({ t, models, onChange: noop });
  const hints = collect(tree, byClass('da-hint')).map((node) => node.children[0]);
  assert.ok(hints.includes('models.hint'));
  assert.ok(hints.includes('models.loading'), 'the loading note is visible while the catalogue is unknown');
  const selects = collect(tree, (node) => node.type === 'select');
  assert.equal(selects[0].props.disabled, undefined, 'the policy stays editable');
  assert.equal(selects[1].props.disabled, true, 'a route cannot be picked without a catalogue');
});

test('the models tab renders the page save button, so the choice can be stored', async () => {
  const api = await loadModels({ catalog });
  const button = { type: 'button', props: { className: 'da-button da-button--primary' }, children: ['common.save'] };
  const withSlot = api.ModelsPanel({ t, models, onChange: noop, saveSlot: button });
  const footers = collect(withSlot, byClass('da-footer'));
  assert.equal(footers.length, 1, 'one footer holding the one save button');
  assert.deepEqual(footers[0].children, [button]);
  // Without a slot nothing is invented: the panel is also rendered outside the page.
  assert.deepEqual(collect(api.ModelsPanel({ t, models, onChange: noop }), byClass('da-footer')), []);
});

test('every editing tab of the page passes the save slot it renders', () => {
  // Source-level, because the failure is invisible in a render: a tab that edits drafts
  // but never renders the button silently loses the work at the next reload.
  const page = readFileSync(join(root(), 'src/client/page.js'), 'utf8');
  assert.match(page, /h\(ModelsPanel, \{[^}]*saveSlot[^}]*\}/s, 'the models tab passes saveSlot');
  assert.match(page, /h\(PersonaScreen, \{[^}]*saveSlot/s, 'the persona screens pass it too');
});

test('the page asks "anything to save" and "what to send" from one draft', () => {
  // The bug this pins: the dirty check and the payload were built from two separate
  // object literals, so a collection missing from the first made its tab permanently
  // un-saveable — the button stayed grey while the form was full.
  const page = readFileSync(join(root(), 'src/client/page.js'), 'utf8');
  // Two `const draft` literals live in this file (a rule form uses the name too), so
  // pick the page's own — the one that lists the collections.
  const drafts = [...page.matchAll(/const draft = \{([^}]*)\}/g)].map((match) => match[1]);
  const draft = drafts.find((text) => text.includes('assistants'));
  assert.ok(draft, 'the page builds one draft object');
  for (const key of ['assistants', 'users', 'rules', 'memory', 'summaries', 'models']) {
    assert.match(draft, new RegExp(`\\b${key}\\b`), `the draft carries ${key}`);
  }
  assert.match(page, /changedTabs\(data, draft\)/, 'the dirty check reads the draft');
  assert.match(page, /fullPayload\(data, draft\)/, 'the save sends the same draft');
});

test('the save row sits on the page surface, not on a darker theme layer', () => {
  // layer-1 painted a black band under a grey form; the row belongs to the page.
  const css = readFileSync(join(root(), 'src/client/styles.js'), 'utf8');
  // The page has two `.da-footer` rules (one inside a media query), so pick the one
  // that actually paints the row.
  const rules = [...css.matchAll(/\.da-footer \{[^}]*\}/g)].map((match) => match[0]);
  const rule = rules.find((text) => text.includes('border-top'));
  assert.ok(rule, 'the footer rule exists');
  assert.match(rule, /background: transparent/);
  assert.doesNotMatch(rule, /dsw-alias-bg-layer-1/);
  assert.match(rule, /position: static/, 'a transparent sticky row would cover content');
});
