import test from 'node:test';
import assert from 'node:assert/strict';

import { createPermissionApplier } from '../lib/permission.mjs';

test('default access reads the user permission field, with none as read-only', () => {
  const applier = createPermissionApplier();
  assert.equal(applier.defaultForUser({ id: 'u-unera', permission: 'danger-full-access' }), 'danger-full-access');
  assert.equal(applier.defaultForUser({ id: 'u-marish', permission: 'workspace-write' }), 'workspace-write');
  assert.equal(applier.defaultForUser(null), 'read-only');
  assert.equal(applier.defaultForUser({ id: 'u-none', permission: null }), 'read-only');
});

test('a host manual access change overrides later user default changes', () => {
  const sessions = new Map([['s', { id: 's', permission: 'danger-full-access' }]]);
  const service = {
    current: (session) => session.permission,
    set: (session, preset) => {
      session.permission = preset;
    }
  };
  const applier = createPermissionApplier({
    resolveService: () => service,
    resolveSession: (id) => sessions.get(id)
  });

  assert.equal(applier.apply('s', 'workspace-write').result, 'applied');
  sessions.get('s').permission = 'read-only';
  assert.equal(applier.apply('s', 'danger-full-access').result, 'manual-override');
  assert.equal(sessions.get('s').permission, 'read-only');
});

test('automatic access is recalculated when the selected user changes', () => {
  const sessions = new Map([['s', { id: 's', permission: null }]]);
  const applied = [];
  const service = {
    current: (session) => session.permission,
    set: (session, preset) => {
      session.permission = preset;
      applied.push(preset);
    }
  };
  const applier = createPermissionApplier({
    resolveService: () => service,
    resolveSession: (id) => sessions.get(id)
  });

  assert.equal(applier.apply('s', 'danger-full-access').result, 'applied');
  assert.equal(applier.apply('s', 'workspace-write').result, 'applied');
  assert.deepEqual(applied, ['danger-full-access', 'workspace-write']);
});
