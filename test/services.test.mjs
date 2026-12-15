import test from 'node:test';
import assert from 'node:assert/strict';

import { SERVICE_CANDIDATES, detailsOf, hasService, probeServices } from '../lib/services.mjs';

test('a service visible through get() is reported as such', () => {
  const probe = probeServices({ get: (name) => (name === 'sessions' ? { get() {} } : undefined) });
  const sessions = probe.candidates.find((row) => row.name === 'sessions');
  assert.equal(sessions.get, 'object');
  assert.equal(sessions.kind, 'object');
  assert.equal(hasService(probe, 'sessions'), true);
});

test('an absent service stays absent, without throwing', () => {
  const probe = probeServices({ get: () => undefined });
  assert.equal(hasService(probe, 'llm'), false);
  assert.equal(probe.candidates.find((row) => row.name === 'llm').kind, 'absent');
});

test('a service exposed as a property is found too', () => {
  const probe = probeServices({ get: () => undefined, webServer: { register() {} } });
  assert.equal(probe.candidates.find((row) => row.name === 'webServer').property, 'object');
  assert.equal(hasService(probe, 'webServer'), true);
});

test('a throwing getter does not break the probe', () => {
  const probe = probeServices({
    get() {
      throw new Error('boom');
    }
  });
  assert.equal(probe.candidates.every((row) => row.get === 'error'), true);
});

test('the context keys are reported, and a missing root is an empty list', () => {
  const probe = probeServices({ get: () => undefined, slots: {}, locale: {} });
  assert.ok(probe.contextKeys.includes('slots'));
  assert.deepEqual(probe.rootKeys, []);
  assert.equal(SERVICE_CANDIDATES.includes('llm'), true);
});

test('detailsOf reports the methods and the current selection of the model service', () => {
  const details = detailsOf({
    currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }),
    stream: async () => {}
  });
  assert.equal(details.present, true);
  assert.equal(details.methods.stream, true);
  assert.equal(details.methods.complete, false);
  assert.equal(details.methods.currentSelection, true);
  assert.deepEqual(details.selection, { provider: 'deepseek', model: 'deepseek-chat' });
  assert.deepEqual(detailsOf(null), { present: false });
  assert.equal(detailsOf({ currentSelection: () => { throw new Error('x'); } }).selection.error, 'x');
});

test('the probe includes the two services the summariser needs', () => {
  const probe = probeServices({ get: (name) => (name === 'llm' ? { stream() {} } : undefined) });
  assert.equal(probe.llm.present, true);
  assert.equal(probe.llm.methods.stream, true);
  assert.equal(probe.agentDefaultModel.present, false);
});

test('a context that throws on root or fiber still yields a probe, not a 400', () => {
  const ctx = {
    get: () => undefined,
    slots: {},
    get root() {
      throw new Error('cannot get property "root" without inject');
    },
    get fiber() {
      throw new Error('cannot get property "fiber" without inject');
    }
  };
  const probe = probeServices(ctx);
  assert.deepEqual(probe.rootKeys, []);
  assert.deepEqual(probe.fiberKeys, []);
  assert.ok(probe.contextKeys.includes('slots'));
});
