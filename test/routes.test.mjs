import test from 'node:test';
import assert from 'node:assert/strict';

import { createRoutes } from '../lib/routes.mjs';
import { createResolver } from '../lib/resolve.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import * as memory from '../lib/memory.mjs';
import { fakeIm, memoryLog, stateWith, storeWith } from './helpers.mjs';
import { renderPrompt } from '../lib/prompt.mjs';
import { aboutUserKey, forUserKey } from '../lib/memory.mjs';

function harness({ imTable = {}, state = stateWith() } = {}) {
  const { home, store, log } = storeWith(state);
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm(imTable) });
  const resolver = createResolver({ store, identity, log });
  const clientReports = { last: null };
  const routes = createRoutes({ store, resolver, memory, log, clientReports });
  return { home, store, resolver, identity, routes, log, clientReports };
}

/** Minimal IncomingMessage/ServerResponse pair for the handler. */
async function call(handler, method, url, body = null) {
  const chunks = body === null ? [] : [Buffer.from(JSON.stringify(body))];
  const request = {
    method,
    url,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    }
  };
  const captured = { status: 0, headers: null, body: '' };
  const response = {
    writeHead(status, headers) {
      captured.status = status;
      captured.headers = headers;
    },
    end(text) {
      captured.body = text;
    }
  };
  await handler(request, response);
  let parsed = null;
  try {
    parsed = JSON.parse(captured.body);
  } catch {
    parsed = null;
  }
  return { ...captured, json: parsed };
}

test('GET /__as/state returns personas, rules and memory', async () => {
  const { routes, store } = harness();
  store.addMemory('au:a-kesha:u-unera', 'факт');
  const answer = await call(routes.handler, 'GET', '/__as/state');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);
  assert.equal(answer.json.assistants.length, 2);
  assert.equal(answer.json.users.length, 2);
  assert.equal(answer.json.memory['au:a-kesha:u-unera'].length, 1);
  assert.equal(answer.json.defaults.assistant, 'a-kesha');
});

test('POST /__as/save applies personas and rules and reports problems', async () => {
  const { routes, store, resolver } = harness();
  const answer = await call(routes.handler, 'POST', '/__as/save', {
    assistants: [{ id: 'a-go', name: 'Гоша', prompt: 'Ты Гоша.' }],
    defaults: { assistant: 'a-go', user: 'u-unera' }
  });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.json.saved, ['assistants', 'defaults']);
  assert.equal(store.state.assistants.length, 1);
  const resolved = resolver.forSession('session-x');
  assert.equal(resolved.assistant.id, 'a-go');
});

test('POST /__as/save rejects an empty body and a bad persona does not crash the route', async () => {
  const { routes, store } = harness();
  const empty = await call(routes.handler, 'POST', '/__as/save', {});
  assert.equal(empty.status, 400);
  const bad = await call(routes.handler, 'POST', '/__as/save', { assistants: [{ id: 'bad id!' }] });
  assert.equal(bad.status, 200);
  assert.equal(store.state.assistants.length, 0, 'the bad persona was skipped');
  assert.match(bad.json.problems.join('; '), /is not a valid id/);
});

test('POST /__as/session sets and clears a manual override', async () => {
  const { routes, store, resolver } = harness();
  const set = await call(routes.handler, 'POST', '/__as/session', { session: 'session-1', assistant: 'a-ada' });
  assert.equal(set.status, 200);
  assert.deepEqual(store.state.sessions['session-1'], { assistant: 'a-ada', source: 'manual' });
  assert.equal(resolver.forSession('session-1').assistant.id, 'a-ada');
  const cleared = await call(routes.handler, 'POST', '/__as/session', { session: 'session-1', assistant: null });
  assert.equal(cleared.status, 200);
  assert.equal(store.state.sessions['session-1'], undefined);
  const missing = await call(routes.handler, 'POST', '/__as/session', {});
  assert.equal(missing.status, 400);
});

test('POST /__as/memory adds and deletes a row for the session pair', async () => {
  const { routes, store } = harness();
  const added = await call(routes.handler, 'POST', '/__as/memory', { session: 'session-1', text: 'любит краткость' });
  assert.equal(added.status, 200);
  assert.equal(added.json.key, 'au:a-kesha:u-unera');
  assert.equal(store.memoryOf('au:a-kesha:u-unera').length, 1);

  const removed = await call(routes.handler, 'POST', '/__as/memory', {
    session: 'session-1',
    action: 'delete',
    id: added.json.id
  });
  assert.equal(removed.status, 200);
  assert.equal(store.memoryOf('au:a-kesha:u-unera').length, 0);

  const noPair = await call(routes.handler, 'POST', '/__as/memory', { text: 'x' });
  assert.equal(noPair.status, 400);
});

test('GET /__as/diag explains one session', async () => {
  const { routes } = harness({
    imTable: {
      'session-im': { channel: 'dsh-telegram', botId: 'bot-1', conversationKey: 'group:-1:64', senderId: '777' }
    }
  });
  const answer = await call(routes.handler, 'GET', '/__as/diag?session=session-im');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.session.transport, 'im:telegram');
  assert.equal(answer.json.session.assistant.id, 'a-kesha');
  assert.equal(answer.json.session.assistant.icon, '🦜');
  assert.equal(answer.json.session.user.id, 'u-marish', 'sender rule wins over the bot rule');
  assert.equal('icon' in answer.json.session.user, true);
  assert.equal(answer.json.session.userRule.ruleIndex, 1);
});

test('an unknown route is a 404 with a readable message', async () => {
  const { routes } = harness();
  const answer = await call(routes.handler, 'GET', '/__as/nope');
  assert.equal(answer.status, 404);
  assert.match(answer.json.error, /no route/);
});

test('POST /__as/client-report is logged and shows up in diag', async () => {
  const { routes, log } = harness();
  const report = {
    ok: false,
    mounted: ['settings.section'],
    failed: [{ slot: 'sidebar.panellist', message: 'not mounted on this host' }]
  };
  const answer = await call(routes.handler, 'POST', '/__as/client-report', report);
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);

  const diag = await call(routes.handler, 'GET', '/__as/diag');
  assert.equal(diag.json.client.ok, false);
  assert.deepEqual(diag.json.client.mounted, ['settings.section']);
  assert.equal(diag.json.client.failed[0].slot, 'sidebar.panellist');
  assert.equal(typeof diag.json.client.at, 'number');
});

test('the client report keeps the real error kind and the context keys', async () => {
  const { routes } = harness();
  await call(routes.handler, 'POST', '/__as/client-report', {
    ok: false,
    mounted: ['settings.section'],
    failed: [{ slot: 'styles', kind: 'error', message: 'effect is not a function', stack: 'at apply' }],
    context: ['effect', 'slots', 'locale']
  });
  const diag = await call(routes.handler, 'GET', '/__as/diag');
  const failed = diag.json.client.failed[0];
  assert.equal(failed.kind, 'error');
  assert.equal(failed.message, 'effect is not a function');
  assert.equal(failed.stack, 'at apply');
  assert.deepEqual(diag.json.client.context, ['effect', 'slots', 'locale']);
});

test('the state route carries the bot list, like /__as/bots does', async () => {
  const { home, store } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log: memoryLog(), dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log: memoryLog() });
  const botDirectory = {
    list: async () => ({
      available: true,
      bots: [
        { id: 'telegram_3037d8760e6c374ca9c3eacd', channel: 'telegram', label: 'DSH Assistant (telegram)' },
        { id: 'telegram_fc1c8555661d95141ea6b56d', channel: 'telegram', label: 'Ада (telegram)' }
      ]
    })
  };
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log: memoryLog(),
    bots: () => botDirectory
  });

  const state = await call(routes.handler, 'GET', '/__as/state');
  assert.equal(state.json.bots.available, true);
  assert.equal(state.json.bots.bots.length, 2, 'the page can build its transport list from here');

  const bots = await call(routes.handler, 'GET', '/__as/bots');
  assert.deepEqual(bots.json.bots, state.json.bots.bots, 'both routes agree');
});

test('the preview route renders the pair and writes nothing', async () => {
  const { routes, store } = harness();
  const before = JSON.stringify(store.state);
  const answer = await call(
    routes.handler,
    'GET',
    '/__as/preview?assistant=a-kesha&user=u-unera'
  );
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);
  assert.match(answer.json.text, /Твоё имя — Кеша/);
  assert.match(answer.json.text, /Имя — UNera/);
  assert.ok(Array.isArray(answer.json.parts) && answer.json.parts.length >= 2);
  assert.equal(JSON.stringify(store.state), before, 'preview does not touch the state');
});

test('a preview without a user has no user section and no memory', async () => {
  const { routes, store } = harness();
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'знание про UNera');
  const answer = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha');
  assert.match(answer.json.text, /Твоё имя — Кеша/);
  assert.doesNotMatch(answer.json.text, /Имя — UNera/);
  assert.doesNotMatch(answer.json.text, /знание про UNera/);
});

test('the preview omits pair memory without assistant context', async () => {
  const { routes, store } = harness();
  store.addMemory('au::u-unera', 'общая память UNera');
  store.addMemory('ua:u-unera:', 'общие правила ответа');
  const answer = await call(routes.handler, 'GET', '/__as/preview?user=u-unera');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.assistant, null);
  assert.match(answer.json.text, /Имя — UNera/);
  assert.doesNotMatch(answer.json.text, /общая память UNera/);
  assert.doesNotMatch(answer.json.text, /общие правила ответа/);
});

test('the preview shows both pair memories, and another assistant\'s memory never leaks', async () => {
  const { routes, store } = harness();
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'Кеша знает: UNera любит краткость');
  store.addMemory(forUserKey('a-kesha', 'u-unera'), 'Отвечай без воды');
  store.addMemory(aboutUserKey('a-ada', 'u-unera'), 'Ада знает: секрет');
  const answer = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha&user=u-unera');
  assert.match(answer.json.text, /Кеша знает: UNera любит краткость/);
  assert.match(answer.json.text, /Отвечай без воды/);
  assert.doesNotMatch(answer.json.text, /секрет/, 'another pair stays out');
});

test('the preview is byte-identical to the section rendered for the same pair', async () => {
  const { routes, store } = harness();
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'факт');
  const answer = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha&user=u-unera');
  const direct = renderPrompt({
    assistant: store.state.assistants.find((entry) => entry.id === 'a-kesha'),
    user: store.state.users.find((entry) => entry.id === 'u-unera'),
    aboutUser: store.memoryOf(aboutUserKey('a-kesha', 'u-unera')),
    forUser: store.memoryOf(forUserKey('a-kesha', 'u-unera'))
  });
  assert.equal(answer.json.text, direct.text);
});

test('an unknown assistant is a 404, and a subagent parameter changes nothing', async () => {
  const { routes } = harness();
  assert.equal((await call(routes.handler, 'GET', '/__as/preview?assistant=nobody')).status, 404);
  const plain = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha');
  const withSub = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha&subagent=a-ada');
  assert.equal(withSub.json.text, plain.json.text, 'the preview has no subagent mode any more');
  assert.doesNotMatch(withSub.json.text, /субагент/);
});

test('saving a memory list from the page keeps its order on disk', async () => {
  const { routes, store } = harness();
  store.addMemory('au:a-kesha:u-unera', 'первое');
  store.addMemory('au:a-kesha:u-unera', 'второе');
  const rows = store.memoryOf('au:a-kesha:u-unera');
  const reordered = [
    { id: rows[1].id, text: rows[1].text, at: rows[1].at },
    { id: rows[0].id, text: 'первое (правка)', at: rows[0].at }
  ];
  const answer = await call(routes.handler, 'POST', '/__as/save', { memory: { 'au:a-kesha:u-unera': reordered } });
  assert.equal(answer.status, 200);
  assert.deepEqual(store.memoryOf('au:a-kesha:u-unera').map((row) => row.text), [
    rows[1].text,
    'первое (правка)'
  ]);
});

test('the summary route recomputes through the model and stores it with its count', async () => {
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'любит краткость');
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'живёт в Германии');
  const summariser = {
    summarise: async ({ forUser = [], aboutUser = [] }) => ({
      ok: true,
      text: `сводка по ${aboutUser.length + forUser.length} записям`
    })
  };
  const routes = createRoutes({ store, resolver, memory, log, summariser });

  const answer = await call(routes.handler, 'POST', '/__as/summary', {
    assistant: 'a-kesha',
    user: 'u-unera',
    kind: 'au'
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.summary.text, 'сводка по 2 записям');
  assert.equal(answer.json.summary.count, 2, 'the count is what marks a summary stale later');
  assert.equal(store.summaryOf('rau:a-kesha:u-unera').text, 'сводка по 2 записям');
});

test('without a model the summary route says so instead of inventing one', async () => {
  const { routes } = harness();
  const answer = await call(routes.handler, 'POST', '/__as/summary', {
    assistant: 'a-kesha',
    user: 'u-unera',
    kind: 'au'
  });
  assert.equal(answer.status, 503);
  assert.equal(answer.json.error, 'llm-unavailable');
});

test('a hand-written summary is saved through the ordinary save, and the state shows it', async () => {
  const { routes, store } = harness();
  const answer = await call(routes.handler, 'POST', '/__as/save', {
    summaries: { 'rau:a-kesha:u-unera': { text: 'написано человеком', at: 5, count: 0 } }
  });
  assert.equal(answer.status, 200);
  assert.equal(store.summaryOf('rau:a-kesha:u-unera').text, 'написано человеком');
  const state = await call(routes.handler, 'GET', '/__as/state');
  assert.equal(state.json.summaries['rau:a-kesha:u-unera'].text, 'написано человеком');
});

test('the preview prefers the summary over the raw rows', async () => {
  const { routes, store } = harness();
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'сырой факт');
  store.setSummary('rau:a-kesha:u-unera', 'сжатая сводка', 1);
  const answer = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha&user=u-unera');
  assert.match(answer.json.text, /сжатая сводка/);
  assert.doesNotMatch(answer.json.text, /сырой факт/);
});

test('diag reports what the plugin can see, and whether summaries can run', async () => {
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    services: () => ({
      candidates: [
        { name: 'llm', get: 'absent', property: 'absent', kind: 'absent' },
        { name: 'sessions', get: 'object', property: 'object', kind: 'object' }
      ],
      contextKeys: ['get', 'inject', 'logger'],
      rootKeys: []
    }),
    summariser: { available: () => false, summarise: async () => ({ ok: false, error: 'llm-unavailable' }) }
  });
  const answer = await call(routes.handler, 'GET', '/__as/diag');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.summariser.available, false);
  const services = answer.json.services;
  assert.equal(services.candidates.find((row) => row.name === 'llm').kind, 'absent');
  assert.equal(services.candidates.find((row) => row.name === 'sessions').kind, 'object');
  assert.deepEqual(services.contextKeys, ['get', 'inject', 'logger']);
});

test('a failing summary names what it saw: service, method, route', async () => {
  const { routes } = harness(); // no summariser at all
  const answer = await call(routes.handler, 'POST', '/__as/summary', {
    assistant: 'a-kesha',
    user: 'u-unera',
    kind: 'au'
  });
  assert.equal(answer.status, 503);
  assert.equal(answer.json.error, 'llm-unavailable');
  assert.equal(answer.json.detail.created, false, 'the route can tell "no summariser" from "no model"');

  const diag = await call(routes.handler, 'GET', '/__as/diag');
  assert.equal(diag.json.summariser.created, false);
});

test('the preview returns the whole system prompt when the host can assemble it', async () => {
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    fullPrompt: {
      build: async () => ({
        available: true,
        text: 'ты модель\n\nНАША СЕКЦИЯ',
        total: 24,
        ours: { name: 'dsh-assistants:personas', length: 11 },
        sections: [
          { name: 'harness:identity', length: 10, ours: false },
          { name: 'dsh-assistants:personas', length: 11, ours: true }
        ]
      })
    }
  });
  const answer = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha&user=u-unera');
  assert.equal(answer.json.full.available, true);
  assert.match(answer.json.full.text, /НАША СЕКЦИЯ/);
  assert.equal(answer.json.full.ours.length, 11);
  assert.equal(answer.json.full.sections.length, 2);
});

test('when the host prompt cannot be assembled the preview says why', async () => {
  const { routes } = harness();
  const answer = await call(routes.handler, 'GET', '/__as/preview?assistant=a-kesha');
  assert.equal(answer.json.full.available, false);
  assert.equal(answer.json.full.error, 'system-prompt-unavailable');
  assert.match(answer.json.text, /Твоё имя — Кеша/, 'our own section is still there');
});

test('both kind spellings are accepted, and the previous summary is used', async () => {
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const seen = [];
  store.addMemory(forUserKey('a-kesha', 'u-unera'), 'без воды');
  store.setSummary('rua:u-unera:a-kesha', 'старая сводка', 1);
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    summariser: {
      available: () => true,
      summarise: async (options) => {
        seen.push(options);
        return { ok: true, text: 'новая сводка' };
      }
    }
  });

  for (const kind of ['forUser', 'ua', 'aboutUser', 'au']) {
    const answer = await call(routes.handler, 'POST', '/__as/summary', {
      assistant: 'a-kesha',
      user: 'u-unera',
      kind
    });
    assert.equal(answer.status, 200, `${kind} must be accepted`);
  }
  assert.deepEqual(seen.map((options) => options.full), [false, false, false, false]);
  assert.equal(seen[0].previous.text, 'старая сводка', 'the incremental input carries the old summary');
});

test('session-info says whether the conversation has started', async () => {
  const events = [{ type: 'turn/start' }];
  const routes = createRoutes({
    store: storeWith(stateWith()).store,
    resolver: createResolver({
      store: storeWith(stateWith()).store,
      identity: createIdentityResolver({ home: storeWith(stateWith()).home, log: memoryLog() })
    }),
    memory,
    log: memoryLog(),
    sessionsOf: () => ({
      get: (id) => {
        if (id === 's-started') return { session: { events: [...events, { type: 'user/message' }] } };
        if (id === 's-empty') return { session: { events } };
        return null; // not in the registry
      }
    })
  });

  const started = await call(routes.handler, 'GET', '/__as/session-info?session=s-started');
  assert.equal(started.json.hasMessages, true);
  const empty = await call(routes.handler, 'GET', '/__as/session-info?session=s-empty');
  assert.equal(empty.json.hasMessages, false);
  const unknown = await call(routes.handler, 'GET', '/__as/session-info?session=nope');
  assert.equal(unknown.json.unknown, true, 'an unknown session keeps the pickers editable');
  assert.equal((await call(routes.handler, 'GET', '/__as/session-info')).status, 400);
});

function resolveHarness() {
  const { home, store, log } = storeWith(
    stateWith({
      assistants: [
        { id: 'a-kesha', name: 'Кеша' },
        { id: 'a-ada', name: 'Ада' }
      ],
      users: [
        { id: 'u-unera', name: 'UNera' },
        { id: 'u-marish', name: 'Мариш' }
      ],
      rules: {
        assistants: [
          { transport: 'web', assign: 'a-kesha' },
          { transport: 'im:telegram', bot_id: 'telegram_fc1c', assign: 'a-ada' }
        ],
        users: [{ transport: 'web', assign: 'u-unera' }]
      },
      defaults: { assistant: null, user: null }
    })
  );
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  return { routes: createRoutes({ store, resolver, memory, log }), store };
}

test('a web session is preselected by the first matching rule', async () => {
  const { routes } = resolveHarness();
  const answer = await call(routes.handler, 'GET', '/__as/resolve?transport=web');
  assert.equal(answer.json.ok, true);
  assert.equal(answer.json.assistant, 'a-kesha');
  assert.equal(answer.json.user, 'u-unera');
  assert.equal(answer.json.assistantPersona.name, 'Кеша');
  assert.equal(answer.json.axes.assistant.ruleIndex, 1);
  assert.match(answer.json.axes.assistant.reason, /transport=web/);
});

test('a rule that names a group does not match a web session', async () => {
  const { routes, store } = resolveHarness();
  store.save({
    rules: {
      assistants: [{ transport: 'web', group_id: '-1004337494578', assign: 'a-kesha' }],
      users: []
    }
  });
  const answer = await call(routes.handler, 'GET', '/__as/resolve?transport=web');
  assert.equal(answer.json.assistant, null, 'the extra condition makes the rule miss');
  assert.equal(answer.json.user, null);
});

test('a rule for another transport preselects nothing on the web', async () => {
  const { routes, store } = resolveHarness();
  store.save({
    rules: {
      assistants: [{ transport: 'im:telegram', assign: 'a-ada' }],
      users: [{ transport: 'im:telegram', assign: 'u-marish' }]
    }
  });
  const answer = await call(routes.handler, 'GET', '/__as/resolve?transport=web');
  assert.equal(answer.json.assistant, null);
  assert.equal(answer.json.user, null);
});

test('a bound session answers from its own state, not from the rules', async () => {
  const { routes, store } = resolveHarness();
  store.setSession('s-1', { assistant: 'a-ada', user: 'u-marish' });
  const answer = await call(routes.handler, 'GET', '/__as/resolve?session=s-1');
  assert.equal(answer.json.source, 'manual');
  assert.equal(answer.json.bound, true);
  assert.equal(answer.json.assistant, 'a-ada');
  assert.equal(answer.json.user, 'u-marish');
});

test('session-info answers on a real session and names the binding source', async () => {
  const { routes, store } = resolveHarness();
  store.setSession('s-real', { assistant: 'a-kesha', user: 'u-unera', source: 'rules' });
  const answer = await call(routes.handler, 'GET', '/__as/session-info?session=s-real');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);
  assert.equal(answer.json.hasMessages, false);
  assert.deepEqual(answer.json.binding, { assistant: 'a-kesha', user: 'u-unera', source: 'rules' });
  assert.equal(answer.json.source, 'rules');
});

test('an unbound session takes its pair from the rules, never from the first entry', async () => {
  const { routes } = resolveHarness();
  const answer = await call(routes.handler, 'GET', '/__as/resolve?session=s-new');
  assert.equal(answer.json.bound, false);
  assert.equal(answer.json.assistant, 'a-kesha', 'the web rule wins, not the first assistant');
  assert.equal(answer.json.user, 'u-unera');
});

test('a started session is not rebound by a plain write', async () => {
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    sessionsOf: () => ({ get: () => ({ session: { events: [{ type: 'user/message' }] } }) })
  });
  store.setSession('s-started', { assistant: 'a-kesha', user: 'u-unera', source: 'picker' });
  const answer = await call(routes.handler, 'POST', '/__as/session', { session: 's-started', assistant: 'a-ada' });
  assert.equal(answer.status, 409);
  assert.equal(answer.json.error, 'session-already-started');
  assert.equal(store.state.sessions['s-started'].assistant, 'a-kesha', 'the binding stayed');
  const forced = await call(routes.handler, 'POST', '/__as/session', { session: 's-started', assistant: 'a-ada', force: true });
  assert.equal(forced.status, 200);
  assert.equal(store.state.sessions['s-started'].assistant, 'a-ada');
});

test('the prompt route renders through the same function as the section', async () => {
  const { home, store, log } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-kesha' }], users: [{ transport: 'web', assign: 'u-unera' }] } })
  );
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  let last = null;
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    promptFn: (sessionId) => {
      last = { session: sessionId, source: 'rules' };
      return renderPrompt({ assistant: store.state.assistants[0], user: store.state.users[0] });
    },
    lastRenderOf: () => last
  });
  const answer = await call(routes.handler, 'GET', '/__as/prompt?session=s-1');
  assert.equal(answer.status, 200);
  assert.match(answer.json.text, /Твоё имя — Кеша/);
  assert.equal(answer.json.chars, answer.json.text.length);
  assert.equal(answer.json.render.source, 'rules');
  const diag = await call(routes.handler, 'GET', '/__as/diag');
  assert.equal(diag.json.lastRender.session, 's-1');
});

test('the session route records an explicit "no pair" and resolve says bound', async () => {
  const { routes, store } = resolveHarness();
  const answer = await call(routes.handler, 'POST', '/__as/session', {
    session: 's-none',
    assistant: null,
    user: null,
    none: true,
    source: 'picker'
  });
  assert.equal(answer.status, 200);
  assert.equal(store.state.sessions['s-none'].none, true);
  assert.equal(store.state.sessions['s-none'].source, 'picker');

  const resolved = await call(routes.handler, 'GET', '/__as/resolve?session=s-none');
  assert.equal(resolved.json.bound, true, 'a decision of "none" is still a decision');
  assert.equal(resolved.json.source, 'picker');
  assert.equal(resolved.json.assistant, null);
  assert.equal(resolved.json.user, null);
});

test('sentinel picker ids persist independent empty axes through session and resolve', async () => {
  const { routes, store } = resolveHarness();
  const assistant = await call(routes.handler, 'POST', '/__as/session', {
    session: 's-sentinel', assistant: 'a-none', user: 'u-unera', source: 'picker'
  });
  assert.equal(assistant.status, 200);
  assert.equal(store.state.sessions['s-sentinel'].noneAssistant, true);
  assert.equal(store.state.sessions['s-sentinel'].user, 'u-unera');
  const first = await call(routes.handler, 'GET', '/__as/resolve?session=s-sentinel');
  assert.equal(first.json.assistant, null);
  assert.equal(first.json.user, 'u-unera');

  const user = await call(routes.handler, 'POST', '/__as/session', {
    session: 's-sentinel', assistant: 'a-kesha', user: 'u-none', source: 'picker'
  });
  assert.equal(user.status, 200);
  assert.equal(store.state.sessions['s-sentinel'].noneUser, true);
  assert.equal(store.state.sessions['s-sentinel'].assistant, 'a-kesha');
  const second = await call(routes.handler, 'GET', '/__as/resolve?session=s-sentinel');
  assert.equal(second.json.assistant, 'a-kesha');
  assert.equal(second.json.user, null);
});
