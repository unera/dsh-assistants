import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const loadJson = async (file) => JSON.parse(await readFile(join(root, file), 'utf8'));

test('package metadata describes a DSH bundle and client plugin', async () => {
  const manifest = await loadJson('package.json');

  assert.equal(manifest.name, '@dr-co/dsh-assistants');
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.deepEqual(manifest.dsh.client, {
    inject: [
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-chat',
      '@deepseek-ai/dsh-client-ui-sidebar'
    ],
    platform: 'web'
  });
  assert.ok(manifest.files.includes('cordis.patch.yml'));
  assert.ok(manifest.files.includes('README.md'));
  assert.ok(manifest.files.includes('LICENSE'));
});

test('bundle patch has the plugin row exposed to the host index', async () => {
  const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8');

  assert.match(patch, /id:\s*dsh-assistants/);
  assert.match(patch, /name:\s*['"]@dr-co\/dsh-assistants['"]/);
  assert.match(patch, /promptLimit:\s*6000/);
});
