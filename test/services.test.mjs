import test from 'node:test';
import assert from 'node:assert/strict';

import { SERVICE_CANDIDATES, hasService, probeServices } from '../lib/services.mjs';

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
