import test from 'node:test';
import assert from 'node:assert/strict';

import { channelOfId, createBotDirectory } from '../lib/bots.mjs';

test('two configured telegram bots come back with distinct ids', async () => {
  const directory = createBotDirectory({
    resolveService: () => ({
      listBots: async () => [
        { botId: 'telegram_3037d8760e6c374ca9c3eacd', channel: 'telegram' },
        { botId: 'telegram_aaaaaaaabbbbbbbbcccccccc', channel: 'telegram' }
      ]
    })
  });
  const { available, bots } = await directory.list();
  assert.equal(available, true);
  assert.equal(bots.length, 2);
  assert.deepEqual(bots.map((bot) => bot.id), [
    'telegram_3037d8760e6c374ca9c3eacd',
    'telegram_aaaaaaaabbbbbbbbcccccccc'
  ]);
  assert.equal(new Set(bots.map((bot) => bot.label)).size, 2, 'labels differ too');
});

test('describeBot adds a readable name when the channel supports it', async () => {
  const directory = createBotDirectory({
    resolveService: () => ({
      listBots: async () => [{ botId: 'telegram_1', channel: 'telegram' }],
      describeBot: async () => ({ account: { name: 'Кеша', username: 'kesha_bot' } })
    })
  });
  const { bots } = await directory.list();
  assert.equal(bots[0].label, 'Кеша (@kesha_bot, telegram)');
});

test('a missing dshIm yields an empty list and says so once', async () => {
  const warnings = [];
  const directory = createBotDirectory({ resolveService: () => null, log: { warn: (m) => warnings.push(m) } });
  assert.deepEqual(await directory.list(), { available: false, bots: [], error: 'bots-unavailable' });
  await directory.list();
  assert.equal(warnings.length, 1, 'warned once, not per request');
});

test('a throwing listBots does not break the page', async () => {
  const directory = createBotDirectory({
    resolveService: () => ({
      listBots: async () => {
        throw new Error('boom');
      }
    })
  });
  const answer = await directory.list();
  assert.equal(answer.available, false);
  assert.deepEqual(answer.bots, []);
});

test('the channel is read out of the bot id when the entry has none', async () => {
  assert.equal(channelOfId('telegram_abc'), 'telegram');
  assert.equal(channelOfId('discord_123'), 'discord');
  assert.equal(channelOfId('wecom-app_x'), 'wecom-app');
  assert.equal(channelOfId('nodash'), '');
  assert.equal(channelOfId(''), '');
  assert.equal(channelOfId(null), '');

  const directory = createBotDirectory({ resolveService: () => ({ listBots: async () => [{ botId: 'matrix_1' }] }) });
  const { bots } = await directory.list();
  assert.equal(bots[0].channel, 'matrix');
});

test('a bot name is read from the channel config when describeBot has none', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = mkdtempSync(join(tmpdir(), 'dsh-bots-'));
  mkdirSync(join(home, 'integrations', 'dsh-telegram'), { recursive: true });
  writeFileSync(
    join(home, 'integrations', 'dsh-telegram', 'config.json'),
    JSON.stringify({
      version: 1,
      bots: [
        { botId: 'telegram_3037d8760e6c374', name: 'DSH Assistant', username: 'unera_dsh_assistant_bot' },
        { botId: 'telegram_fc1c8555661d951', name: 'Ада', username: 'marishai_bot' }
      ]
    })
  );
  const directory = createBotDirectory({
    home,
    resolveService: () => ({
      // describeBot throws for this channel: exactly the live case.
      describeBot: async () => {
        throw new Error('capability-unavailable');
      },
      listBots: async () => [
        { botId: 'telegram_3037d8760e6c374ca9c3eacd', channel: 'telegram' },
        { botId: 'telegram_fc1c8555661d95141ea6b56d', channel: 'telegram' }
      ]
    })
  });
  const { bots } = await directory.list();
  assert.equal(bots[0].name, 'DSH Assistant');
  assert.equal(bots[1].name, 'Ада');
  assert.equal(bots[0].label, 'DSH Assistant (@unera_dsh_assistant_bot, telegram)');
  assert.equal(bots[1].label, 'Ада (@marishai_bot, telegram)');
  assert.equal(new Set(bots.map((bot) => bot.label)).size, 2);
});

test('without a config the id is the label, and nothing throws', async () => {
  const directory = createBotDirectory({
    home: '/nonexistent-dsh-home',
    resolveService: () => ({
      listBots: async () => [{ botId: 'telegram_1', channel: 'telegram' }],
      describeBot: async () => ({})
    })
  });
  const { bots } = await directory.list();
  assert.equal(bots[0].name, null);
  assert.match(bots[0].label, /telegram_1 \(telegram\)/);
});

test('the config lookup matches the truncated id dsh-im stores', async () => {
  const { nameFromConfig, channelConfigPath } = await import('../lib/bots.mjs');
  const config = { bots: [{ botId: 'telegram_3037d8760e6c374', name: 'DSH Assistant', username: 'x' }] };
  assert.equal(nameFromConfig(config, 'telegram_3037d8760e6c374ca9c3eacd').name, 'DSH Assistant');
  assert.deepEqual(nameFromConfig(config, 'telegram_other'), { name: null, username: null });
  assert.deepEqual(nameFromConfig(null, 'telegram_1'), { name: null, username: null });
  assert.equal(channelConfigPath('/h', 'telegram'), '/h/integrations/dsh-telegram/config.json');
  assert.equal(channelConfigPath('/h', ''), null);
  assert.equal(channelConfigPath('', 'telegram'), null);
});
