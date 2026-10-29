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

test('without describeBot the id is the label, and nothing throws', async () => {
  const directory = createBotDirectory({
    resolveService: () => ({
      listBots: async () => [{ botId: 'telegram_1', channel: 'telegram' }],
      describeBot: async () => ({})
    })
  });
  const { bots } = await directory.list();
  assert.equal(bots[0].name, null);
  assert.match(bots[0].label, /telegram_1 \(telegram\)/);
});

test('a throwing describeBot still lists the bot, unnamed', async () => {
  const directory = createBotDirectory({
    resolveService: () => ({
      listBots: async () => [{ botId: 'telegram_1', channel: 'telegram' }],
      describeBot: async () => {
        throw new Error('capability-unavailable');
      }
    })
  });
  const { bots } = await directory.list();
  assert.equal(bots.length, 1);
  assert.equal(bots[0].name, null);
});
