import test from 'node:test';
import assert from 'node:assert/strict';

import { createRoutes, registerRoutes } from '../lib/routes.mjs';
import { createResolver } from '../lib/resolve.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import { createMemoryStore } from '../lib/memory-store.mjs';
import * as memory from '../lib/memory.mjs';
import { fakeIm, memoryLog, stateWith, storeWith } from './helpers.mjs';
import { renderPrompt } from '../lib/prompt.mjs';
import { aboutUserKey, forUserKey } from '../lib/memory.mjs';

function harness({ imTable = {}, state = stateWith() } = {}) {
  const { home, store, log } = storeWith(state);
  const identityStore = {
    data: new Map(),
    remember(key, record) { this.data.set(key, record); },
    get(key) { return this.data.get(key) ?? null; }
  };
  const identity = createIdentityResolver({ home, log, identityStore });
  for (const [sessionId, entry] of Object.entries(imTable)) identity.remember(sessionId, entry);
  const resolver = createResolver({ store, identity, log });
  const clientReports = { last: null };
  const memoryStore = createMemoryStore({ file: `${home}/storages/dsh-assistants-memory.sqlite`, log });
  const routes = createRoutes({ store, resolver, memory, log, clientReports, memoryStore });
  return { home, store, resolver, identity, routes, log, clientReports, memoryStore };
}

/** Drive one operation directly, the way `registerRoutes` would. */
async function call(routes, path, body = null) {
  const operation = {
    '/api/assistants/state': () => routes.state(),
    '/api/assistants/diag': () => routes.diag(body ?? {}),
    '/api/assistants/client-report': () => routes.clientReport(body ?? {}),
    '/api/assistants/preview': () => routes.preview(body ?? {}),
    '/api/assistants/summary': () => routes.summary(),
    '/api/assistants/prompt': () => routes.prompt(body ?? {}),
    '/api/assistants/resolve': () => routes.resolve(body ?? {}),
    '/api/assistants/session-info': () => routes.sessionInfo(body ?? {}),
    '/api/assistants/bots': () => routes.bots(),
    '/api/assistants/save': () => routes.save(body ?? {}),
    '/api/assistants/session': () => routes.session(body ?? {}),
    '/api/assistants/memory': () => routes.memory(body ?? {}),
    '/api/assistants/memory/embedding': () => routes.embedding(),
    '/api/assistants/memory/embedding/download': () => routes.embeddingDownload(),
    '/api/assistants/memory/embedding/reindex': () => routes.embeddingReindex(body ?? {}),
    '/api/assistants/memory/rows': () => routes.memoryRows(body ?? {}),
    '/api/assistants/models': () => routes.models()
  }[path];
  if (operation === undefined) return { status: 404, json: { ok: false, error: `no route for ${path}` } };
  const { status, body: result } = await operation();
  return { status, json: result };
}

/** A fake connection that records what `registerRoutes` mounted and can drive it. */
function fakeConnection() {
  const record = [];
  const connection = {
    fetch: {
      register(definition) {
        record.push(definition);
        return () => {};
      }
    }
  };
  return { connection, record };
}

async function callApi(record, path, body = null) {
  const route = record.find((entry) => entry.path === path);
  if (route === undefined) throw new Error(`no route ${path}`);
  const verb = body === null ? 'GET' : 'POST';
  const request = new Request(`https://dsh.example${path}`, {
    method: verb,
    headers: { 'content-type': 'application/json' },
    body: verb === 'POST' ? JSON.stringify(body ?? {}) : undefined
  });
  const response = await route.fetch(request);
  const text = await response.text();
  return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
}

test('GET state returns personas, rules and memory', async () => {
  const { routes, store, memoryStore } = harness();
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'факт' });
  const answer = await call(routes, '/api/assistants/state');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);
  assert.equal(answer.json.assistants.length, 2);
  assert.equal(answer.json.users.length, 2);
  assert.equal(answer.json.memory['au:a-kesha:u-unera'].length, 1);
  assert.equal(answer.json.defaults.assistant, 'a-kesha');
});

test('save applies personas and rules and reports problems', async () => {
  const { routes, store, resolver } = harness();
  const answer = await call(routes, '/api/assistants/save', {
    assistants: [{ id: 'a-go', name: 'Гоша', prompt: 'Ты Гоша.' }],
    defaults: { assistant: 'a-go', user: 'u-unera' }
  });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.json.saved, ['assistants', 'defaults']);
  assert.equal(store.state.assistants.length, 1);
  const resolved = resolver.forSession('session-x');
  assert.equal(resolved.assistant.id, 'a-go');
});

test('save rejects an empty body and a bad persona does not crash the route', async () => {
  const { routes, store } = harness();
  const empty = await call(routes, '/api/assistants/save', {});
  assert.equal(empty.status, 400);
  const bad = await call(routes, '/api/assistants/save', { assistants: [{ id: 'bad id!' }] });
  assert.equal(bad.status, 200);
  assert.equal(store.state.assistants.length, 0, 'the bad persona was skipped');
  assert.match(bad.json.problems.join('; '), /is not a valid id/);
});

test('session sets and clears a manual override', async () => {
  const { routes, store, resolver } = harness();
  const set = await call(routes, '/api/assistants/session', { session: 'session-1', assistant: 'a-ada' });
  assert.equal(set.status, 200);
  assert.deepEqual(store.state.sessions['session-1'], { assistant: 'a-ada', source: 'manual' });
  assert.equal(resolver.forSession('session-1').assistant.id, 'a-ada');
  const cleared = await call(routes, '/api/assistants/session', { session: 'session-1', assistant: null });
  assert.equal(cleared.status, 200);
  assert.equal(store.state.sessions['session-1'], undefined);
  const missing = await call(routes, '/api/assistants/session', {});
  assert.equal(missing.status, 400);
});

test('memory adds and deletes a row for the session pair', async () => {
  const { routes, memoryStore } = harness();
  const added = await call(routes, '/api/assistants/memory', { session: 'session-1', text: 'любит краткость' });
  assert.equal(added.status, 200);
  assert.equal(added.json.bucket, 'about-user');
  assert.equal(memoryStore.list({ userId: 'u-unera', bucket: 'au' }).length, 1);

  const removed = await call(routes, '/api/assistants/memory', {
    session: 'session-1',
    action: 'delete',
    id: String(added.json.id)
  });
  assert.equal(removed.status, 200);
  assert.equal(memoryStore.list({ userId: 'u-unera', bucket: 'au' }).length, 0, 'the row is archived and no longer listed');

  const noPair = await call(routes, '/api/assistants/memory', { text: 'x' });
  assert.equal(noPair.status, 400);
});

test('diag explains one session', async () => {
  const { routes } = harness({
    imTable: {
      'session-im': { channel: 'dsh-telegram', botId: 'bot-1', conversationKey: 'group:-1:64', senderId: '777' }
    }
  });
  const answer = await call(routes, '/api/assistants/diag', { session: 'session-im' });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.session.transport, 'im:telegram');
  assert.equal(answer.json.session.assistant.id, 'a-kesha');
  assert.equal(answer.json.session.assistant.icon, '🦜');
  assert.equal(answer.json.session.user.id, 'u-marish', 'sender rule wins over the bot rule');
  assert.equal('icon' in answer.json.session.user, true);
  assert.equal(answer.json.session.userRule.ruleIndex, 1);
});

test('client-report is logged and shows up in diag', async () => {
  const { routes, log } = harness();
  const report = {
    ok: false,
    mounted: ['settings.section'],
    failed: [{ slot: 'sidebar.panellist', message: 'not mounted on this host' }]
  };
  const answer = await call(routes, '/api/assistants/client-report', report);
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);

  const diag = await call(routes, '/api/assistants/diag');
  assert.equal(diag.json.client.ok, false);
  assert.deepEqual(diag.json.client.mounted, ['settings.section']);
  assert.equal(diag.json.client.failed[0].slot, 'sidebar.panellist');
  assert.equal(typeof diag.json.client.at, 'number');
});

test('the client report keeps the real error kind and the context keys', async () => {
  const { routes } = harness();
  await call(routes, '/api/assistants/client-report', {
    ok: false,
    mounted: ['settings.section'],
    failed: [{ slot: 'styles', kind: 'error', message: 'effect is not a function', stack: 'at apply' }],
    context: ['effect', 'slots', 'locale']
  });
  const diag = await call(routes, '/api/assistants/diag');
  const failed = diag.json.client.failed[0];
  assert.equal(failed.kind, 'error');
  assert.equal(failed.message, 'effect is not a function');
  assert.equal(failed.stack, 'at apply');
  assert.deepEqual(diag.json.client.context, ['effect', 'slots', 'locale']);
});

test('the state route carries the bot list, like the bots route does', async () => {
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

  const state = await call(routes, '/api/assistants/state');
  assert.equal(state.json.bots.available, true);
  assert.equal(state.json.bots.bots.length, 2, 'the page can build its transport list from here');

  const bots = await call(routes, '/api/assistants/bots');
  assert.deepEqual(bots.json.bots, state.json.bots.bots, 'both routes agree');
});

test('the preview route renders the pair and writes nothing', async () => {
  const { routes, store } = harness();
  const before = JSON.stringify(store.state);
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha', user: 'u-unera' });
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
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha' });
  assert.match(answer.json.text, /Твоё имя — Кеша/);
  assert.doesNotMatch(answer.json.text, /Имя — UNera/);
  assert.doesNotMatch(answer.json.text, /знание про UNera/);
});

test('the preview omits pair memory without assistant context', async () => {
  const { routes, store } = harness();
  store.addMemory('au::u-unera', 'общая память UNera');
  store.addMemory('ua:u-unera:', 'общие правила ответа');
  const answer = await call(routes, '/api/assistants/preview', { user: 'u-unera' });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.assistant, null);
  assert.match(answer.json.text, /Имя — UNera/);
  assert.doesNotMatch(answer.json.text, /общая память UNera/);
  assert.doesNotMatch(answer.json.text, /общие правила ответа/);
});

test('the preview shows shared about-user facts and pair-scoped rules', async () => {
  const { routes, memoryStore } = harness();
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'Кеша знает: UNera любит краткость' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-kesha', userId: 'u-unera', text: 'Отвечай без воды' });
  memoryStore.save({ bucket: 'au', assistantId: 'a-ada', userId: 'u-unera', text: 'Ада знает: секрет' });
  memoryStore.save({ bucket: 'ua', assistantId: 'a-ada', userId: 'u-unera', text: 'Правило Ады: отвечать длинно' });
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha', user: 'u-unera' });
  assert.match(answer.json.text, /Кеша знает: UNera любит краткость/);
  assert.match(answer.json.text, /Ада знает: секрет/, 'about-user facts are shared across assistants');
  assert.match(answer.json.text, /Отвечай без воды/);
  assert.doesNotMatch(answer.json.text, /Правило Ады/, 'another assistant\'s for-this-user rules never leak');
});

test('the preview is byte-identical to the section rendered for the same pair', async () => {
  const { routes, store, memoryStore } = harness();
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'факт' });
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha', user: 'u-unera' });
  const direct = renderPrompt({
    assistant: store.state.assistants.find((entry) => entry.id === 'a-kesha'),
    user: store.state.users.find((entry) => entry.id === 'u-unera'),
    aboutUser: memoryStore.list({ userId: 'u-unera', bucket: 'au' }).map((row) => ({ id: row.id, text: row.body })),
    forUser: memoryStore.list({ userId: 'u-unera', assistantId: 'a-kesha', bucket: 'ua' }).map((row) => ({ id: row.id, text: row.body }))
  });
  assert.equal(answer.json.text, direct.text);
});

test('an unknown assistant is a 404, and a subagent parameter changes nothing', async () => {
  const { routes } = harness();
  assert.equal((await call(routes, '/api/assistants/preview', { assistant: 'nobody' })).status, 404);
  const plain = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha' });
  const withSub = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha', subagent: 'a-ada' });
  assert.equal(withSub.json.text, plain.json.text, 'the preview has no subagent mode any more');
  assert.doesNotMatch(withSub.json.text, /субагент/);
});

test('editing memory through the page save reaches the model store', async () => {
  const { routes, memoryStore } = harness();
  const first = memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'первое' });
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'второе' });
  const rows = memoryStore.memoryMap()['au:a-kesha:u-unera'];
  const edited = rows.map((row) => (row.id === String(first.id) ? { ...row, text: 'первое (правка)' } : row));
  const answer = await call(routes, '/api/assistants/save', { memory: { 'au:a-kesha:u-unera': edited } });
  assert.equal(answer.status, 200);
  const texts = memoryStore.list({ userId: 'u-unera', bucket: 'au' }).map((row) => row.body);
  assert.ok(texts.includes('первое (правка)'));
  assert.ok(texts.includes('второе'));
});

test('the summary route is disabled and never calls the model', async () => {
  let calls = 0;
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const routes = createRoutes({
    store, resolver, memory, log,
    summariser: { summarise: async () => { calls += 1; return { ok: true, text: 'unused' }; } }
  });
  const answer = await call(routes, '/api/assistants/summary', {
    assistant: 'a-kesha', user: 'u-unera', kind: 'au'
  });
  assert.equal(answer.status, 410);
  assert.equal(answer.json.error, 'summary-disabled');
  assert.equal(calls, 0);
});

test('a hand-written summary is saved through the ordinary save, and the state shows it', async () => {
  const { routes, store } = harness();
  const answer = await call(routes, '/api/assistants/save', {
    summaries: { 'rau:a-kesha:u-unera': { text: 'написано человеком', at: 5, count: 0 } }
  });
  assert.equal(answer.status, 200);
  assert.equal(store.summaryOf('rau:a-kesha:u-unera').text, 'написано человеком');
  const state = await call(routes, '/api/assistants/state');
  assert.equal(state.json.summaries['rau:a-kesha:u-unera'].text, 'написано человеком');
});

test('the preview keeps raw rows when an old summary exists', async () => {
  const { routes, store, memoryStore } = harness();
  memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'сырой факт' });
  store.setSummary('rau:a-kesha:u-unera', 'сжатая сводка', 1);
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha', user: 'u-unera' });
  assert.match(answer.json.text, /сырой факт/);
  assert.doesNotMatch(answer.json.text, /сжатая сводка/);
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
  const answer = await call(routes, '/api/assistants/diag');
  assert.equal(answer.status, 200);
  assert.equal(answer.json.summariser.available, false);
  const services = answer.json.services;
  assert.equal(services.candidates.find((row) => row.name === 'llm').kind, 'absent');
  assert.equal(services.candidates.find((row) => row.name === 'sessions').kind, 'object');
  assert.deepEqual(services.contextKeys, ['get', 'inject', 'logger']);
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
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha', user: 'u-unera' });
  assert.equal(answer.json.full.available, true);
  assert.match(answer.json.full.text, /НАША СЕКЦИЯ/);
  assert.equal(answer.json.full.ours.length, 11);
  assert.equal(answer.json.full.sections.length, 2);
});

test('when the host prompt cannot be assembled the preview says why', async () => {
  const { routes } = harness();
  const answer = await call(routes, '/api/assistants/preview', { assistant: 'a-kesha' });
  assert.equal(answer.json.full.available, false);
  assert.equal(answer.json.full.error, 'system-prompt-unavailable');
  assert.match(answer.json.text, /Твоё имя — Кеша/, 'our own section is still there');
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

  const started = await call(routes, '/api/assistants/session-info', { session: 's-started' });
  assert.equal(started.json.hasMessages, true);
  const empty = await call(routes, '/api/assistants/session-info', { session: 's-empty' });
  assert.equal(empty.json.hasMessages, false);
  const unknown = await call(routes, '/api/assistants/session-info', { session: 'nope' });
  assert.equal(unknown.json.unknown, true, 'an unknown session keeps the pickers editable');
  assert.equal((await call(routes, '/api/assistants/session-info', {})).status, 400);
});

test('a 0.2.2 session is read as a Session, not as an Agent', async () => {
  // `SessionStore.get(id)` returns the Session itself in 0.2.2 — `snapshotEvents()` sits on
  // it, and there is no `.session` wrapper and no `getSnapshot().blank`. Reading the 0.2.1
  // shape made every conversation look empty, so the "already started" guard never fired and
  // a model could be retargeted mid-conversation.
  const session = (events) => ({ id: 's-022', snapshotEvents: () => events });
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
        if (id === 's-started') return session([{ type: 'turn/start' }, { type: 'user/message' }]);
        if (id === 's-empty') return session([{ type: 'turn/start' }]);
        return null;
      }
    })
  });

  const started = await call(routes, '/api/assistants/session-info', { session: 's-started' });
  assert.equal(started.json.hasMessages, true, 'the human has spoken: the conversation is not blank');
  assert.equal(started.json.messages, 1);
  const empty = await call(routes, '/api/assistants/session-info', { session: 's-empty' });
  assert.equal(empty.json.hasMessages, false);
  assert.equal(empty.json.unknown, false, 'the host answered, so this is a fact and not a guess');
})

test('a session with messages is guarded even when its pair came from the rules', async () => {
  // The guard used to require a stored binding, so a session resolved by rules — the normal
  // case on Telegram — could be reassigned in the middle of the conversation. Found live:
  // POST /api/assistants/session answered 200 on a session with 217 messages.
  const { home, store, log } = storeWith(stateWith());
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm({}) });
  const resolver = createResolver({ store, identity, log });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    sessionsOf: () => ({ get: () => ({ snapshotEvents: () => [{ type: 'user/message' }] }) })
  });
  // deliberately no store.setSession: nothing manual about this conversation
  const answer = await call(routes, '/api/assistants/session', { session: 's-rules-only', assistant: 'a-ada' });
  assert.equal(answer.status, 409);
  assert.equal(answer.json.error, 'session-already-started');
  assert.equal(store.state.sessions['s-rules-only'], undefined, 'nothing was written');
  const forced = await call(routes, '/api/assistants/session', { session: 's-rules-only', assistant: 'a-ada', force: true });
  assert.equal(forced.status, 200, 'force stays the escape hatch');
})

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
          { transport: 'unknown', assign: 'a-kesha' },
          { transport: 'im:telegram', bot_id: 'telegram_fc1c', assign: 'a-ada' }
        ],
        users: [
          { transport: 'web', assign: 'u-unera' },
          { transport: 'unknown', assign: 'u-unera' }
        ]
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
  const answer = await call(routes, '/api/assistants/resolve', { transport: 'web' });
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
  const answer = await call(routes, '/api/assistants/resolve', { transport: 'web' });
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
  const answer = await call(routes, '/api/assistants/resolve', { transport: 'web' });
  assert.equal(answer.json.assistant, null);
  assert.equal(answer.json.user, null);
});

test('a bound session answers from its own state, not from the rules', async () => {
  const { routes, store } = resolveHarness();
  store.setSession('s-1', { assistant: 'a-ada', user: 'u-marish' });
  const answer = await call(routes, '/api/assistants/resolve', { session: 's-1' });
  assert.equal(answer.json.source, 'manual');
  assert.equal(answer.json.bound, true);
  assert.equal(answer.json.assistant, 'a-ada');
  assert.equal(answer.json.user, 'u-marish');
});

test('session-info answers on a real session and names the binding source', async () => {
  const { routes, store } = resolveHarness();
  store.setSession('s-real', { assistant: 'a-kesha', user: 'u-unera', source: 'rules' });
  const answer = await call(routes, '/api/assistants/session-info', { session: 's-real' });
  assert.equal(answer.status, 200);
  assert.equal(answer.json.ok, true);
  assert.equal(answer.json.hasMessages, false);
  assert.deepEqual(answer.json.binding, { assistant: 'a-kesha', user: 'u-unera', source: 'rules' });
  assert.equal(answer.json.source, 'rules');
});

test('an unbound session takes its context from the resolver, never from the first entry', async () => {
  const { routes } = resolveHarness();
  // No IM answer for this session, so the resolver reports `unknown`: the picker must
  // show that, not pretend the session is a web one.
  const answer = await call(routes, '/api/assistants/resolve', { session: 's-new' });
  assert.equal(answer.json.bound, false);
  assert.equal(answer.json.transport, 'unknown');
  assert.equal(answer.json.assistant, 'a-kesha', 'the unknown rule wins, not the first assistant');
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
  const answer = await call(routes, '/api/assistants/session', { session: 's-started', assistant: 'a-ada' });
  assert.equal(answer.status, 409);
  assert.equal(answer.json.error, 'session-already-started');
  assert.equal(store.state.sessions['s-started'].assistant, 'a-kesha', 'the binding stayed');
  const forced = await call(routes, '/api/assistants/session', { session: 's-started', assistant: 'a-ada', force: true });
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
  const answer = await call(routes, '/api/assistants/prompt', { session: 's-1' });
  assert.equal(answer.status, 200);
  assert.match(answer.json.text, /Твоё имя — Кеша/);
  assert.equal(answer.json.chars, answer.json.text.length);
  assert.equal(answer.json.render.source, 'rules');
  const diag = await call(routes, '/api/assistants/diag');
  assert.equal(diag.json.lastRender.session, 's-1');
});

test('the session route records an explicit "no pair" and resolve says bound', async () => {
  const { routes, store } = resolveHarness();
  const answer = await call(routes, '/api/assistants/session', {
    session: 's-none',
    assistant: null,
    user: null,
    none: true,
    source: 'picker'
  });
  assert.equal(answer.status, 200);
  assert.equal(store.state.sessions['s-none'].none, true);
  assert.equal(store.state.sessions['s-none'].source, 'picker');

  const resolved = await call(routes, '/api/assistants/resolve', { session: 's-none' });
  assert.equal(resolved.json.bound, true, 'a decision of "none" is still a decision');
  assert.equal(resolved.json.source, 'picker');
  assert.equal(resolved.json.assistant, null);
  assert.equal(resolved.json.user, null);
});

test('sentinel picker ids persist independent empty axes through session and resolve', async () => {
  const { routes, store } = resolveHarness();
  const assistant = await call(routes, '/api/assistants/session', {
    session: 's-sentinel', assistant: 'a-none', user: 'u-unera', source: 'picker'
  });
  assert.equal(assistant.status, 200);
  assert.equal(store.state.sessions['s-sentinel'].noneAssistant, true);
  assert.equal(store.state.sessions['s-sentinel'].user, 'u-unera');
  const first = await call(routes, '/api/assistants/resolve', { session: 's-sentinel' });
  assert.equal(first.json.assistant, null);
  assert.equal(first.json.user, 'u-unera');

  const user = await call(routes, '/api/assistants/session', {
    session: 's-sentinel', assistant: 'a-kesha', user: 'u-none', source: 'picker'
  });
  assert.equal(user.status, 200);
  assert.equal(store.state.sessions['s-sentinel'].noneUser, true);
  assert.equal(store.state.sessions['s-sentinel'].assistant, 'a-kesha');
  const second = await call(routes, '/api/assistants/resolve', { session: 's-sentinel' });
  assert.equal(second.json.assistant, 'a-kesha');
  assert.equal(second.json.user, null);
});

test('memory is symmetric between the panel and the model tools', async () => {
  const { routes, memoryStore } = harness();
  // Tool write → panel read.
  memoryStore.save({ bucket: 'ua', assistantId: 'a-kesha', userId: 'u-unera', text: 'из инструмента' });
  let state = await call(routes, '/api/assistants/state');
  assert.equal(state.json.memory['ua:u-unera:a-kesha'].length, 1);

  // Panel write → tool read.
  const before = memoryStore.memoryMap();
  const edited = before['ua:u-unera:a-kesha'].map((row) => ({ ...row, text: 'из панели' }));
  await call(routes, '/api/assistants/save', { memory: { 'ua:u-unera:a-kesha': edited } });
  const rows = memoryStore.list({ userId: 'u-unera', assistantId: 'a-kesha', bucket: 'ua' });
  assert.deepEqual(rows.map((row) => row.body), ['из панели']);
});

test('registerRoutes mounts exact /api/assistants routes and answers them', async () => {
  const { routes } = harness();
  const { connection, record } = fakeConnection();
  const disposers = registerRoutes(connection, routes);
  assert.equal(disposers.length, 17);
  assert.deepEqual(record.map((entry) => entry.path).sort(), [
    '/api/assistants/bots',
    '/api/assistants/client-report',
    '/api/assistants/diag',
    '/api/assistants/memory',
    '/api/assistants/memory/embedding',
    '/api/assistants/memory/embedding/download',
    '/api/assistants/memory/embedding/reindex',
    '/api/assistants/memory/rows',
    '/api/assistants/models',
    '/api/assistants/preview',
    '/api/assistants/prompt',
    '/api/assistants/resolve',
    '/api/assistants/save',
    '/api/assistants/session',
    '/api/assistants/session-info',
    '/api/assistants/state',
    '/api/assistants/summary'
  ]);
  for (const entry of record) {
    assert.equal(entry.requestBody, 'buffered');
    assert.ok(Array.isArray(entry.methods) && entry.methods.length > 0);
    assert.ok(entry.path.startsWith('/api/assistants/'));
  }
  const listed = await callApi(record, '/api/assistants/state');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.ok, true);
  const preview = await callApi(record, '/api/assistants/preview', { assistant: 'a-kesha', user: 'u-unera' });
  assert.equal(preview.status, 200);
  assert.match(preview.body.text, /Твоё имя — Кеша/);
});

test('the models route reports the host catalogue, and says so when there is none', async () => {
  // No `llm` service: the page must still load, with the policy alone editable.
  const absent = harness();
  const noLlm = await call(absent.routes, '/api/assistants/models');
  assert.equal(noLlm.status, 200);
  assert.equal(noLlm.json.available, false);
  assert.deepEqual(noLlm.json.providers, []);
  assert.equal(noLlm.json.error, 'llm-unavailable');

  const llm = {
    listProviders: () => [{ id: 'p-1', name: 'Provider One' }, { id: 'p-2', name: 'Provider Two' }],
    listModels: async (provider) => provider === 'p-1'
      ? [{ id: 'm-fast', name: 'Fast' }, { id: 'm-deep', name: 'Deep' }]
      : [],
    resolveModelInfo: async (provider, model) => ({
      reasoning: { defaultEffort: 'high', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] }
    })
  };
  const { home, store, resolver, log, memoryStore } = harness();
  const routes = createRoutes({ store, resolver, memory, log, memoryStore, llmOf: () => llm });
  const answer = await call(routes, '/api/assistants/models');
  assert.equal(answer.json.available, true);
  assert.deepEqual(answer.json.providers.map((entry) => entry.id), ['p-1', 'p-2']);
  assert.deepEqual(answer.json.providers[0].models.map((entry) => entry.id), ['m-fast', 'm-deep']);
  assert.deepEqual(answer.json.providers[0].models[0].efforts.map((entry) => entry.id), ['low', 'high']);
  assert.equal(answer.json.providers[0].models[0].defaultEffort, 'high');
  // A provider whose models cannot be listed is still offered, with no models.
  assert.deepEqual(answer.json.providers[1].models, []);
  // A throwing catalogue never breaks the page.
  const broken = createRoutes({
    store,
    resolver,
    memory,
    log,
    memoryStore,
    llmOf: () => ({ listProviders: () => { throw new Error('boom'); } })
  });
  const failed = await call(broken, '/api/assistants/models');
  assert.equal(failed.status, 200);
  assert.equal(failed.json.available, false);
  assert.match(failed.json.error, /boom/);
});

test('the model settings are saved and come back in the state', async () => {
  const { routes, store } = harness();
  const saved = await call(routes, '/api/assistants/save', {
    models: { policy: 'card', advanced: { provider: 'p-1', model: 'm-deep', effort: 'high' }, simple: {} }
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.saved, ['models']);
  assert.equal(store.state.models.policy, 'card');
  const state = await call(routes, '/api/assistants/state');
  assert.equal(state.json.models.policy, 'card');
  assert.equal(state.json.models.advanced.model, 'm-deep');
  assert.deepEqual(state.json.models.simple, { provider: '', model: '', effort: '' });
});

test('an assistant carries its own model tier, and "not assigned" is absence', async () => {
  const { routes, store } = harness();
  await call(routes, '/api/assistants/save', {
    assistants: [
      { id: 'a-kesha', name: 'Кеша', model: 'advanced', prompt: 'Ты Кеша.' },
      { id: 'a-ada', name: 'Ада', prompt: 'Ты Ада.' },
      { id: 'a-bad', name: 'Плохая', model: 'nonsense', prompt: '' }
    ]
  });
  assert.equal(store.state.assistants.find((entry) => entry.id === 'a-kesha').model, 'advanced');
  assert.equal('model' in store.state.assistants.find((entry) => entry.id === 'a-ada'), false);
  // An unknown tier is dropped instead of being kept as a mystery value.
  assert.equal('model' in store.state.assistants.find((entry) => entry.id === 'a-bad'), false);
});

test('a session the identity store does not know yet still resolves by the web rules', async () => {
  // The regression this pins: the composer sends the session id, the identity store has
  // nothing for it, and the rules were then evaluated for transport `unknown` — where an
  // assistant rule exists but no user rule does. The pickers opened with "Кеша" and
  // "нет" instead of the pair rule #4 gives.
  const { routes } = harness();
  const fresh = 'session-11111111-2222-3333-4444-555555555555';
  const declared = await call(routes, '/api/assistants/resolve', { session: fresh, transport: 'web' });
  assert.equal(declared.json.transport, 'web');
  assert.equal(declared.json.assistant, 'a-kesha');
  assert.equal(declared.json.user, 'u-unera', 'the web user rule, not "no-rule-matched"');
  // The axis reports a 1-based index: rules.users[2] is the plain web rule here.
  assert.equal(declared.json.axes.user.ruleIndex, 3);

  // An id with no declared transport is an older client's request: nothing is invented,
  // the answer stays `unknown` and the fixture's default user rule still applies.
  const silent = await call(routes, '/api/assistants/resolve', { session: fresh });
  assert.equal(silent.status, 200);
  assert.equal(silent.json.transport, 'unknown');
  assert.equal(silent.json.user, 'u-unera', 'the fixture default rule, not the web rule');
});

test('a session with a known identity keeps its own transport', async () => {
  const { routes } = harness({
    imTable: {
      'session-im-1': { transport: 'im:telegram', botId: 'bot-1', senderId: '777' }
    }
  });
  // The web composer asks about an IM session: the identity wins over the declared web.
  const answer = await call(routes, '/api/assistants/resolve', { session: 'session-im-1', transport: 'web' });
  assert.equal(answer.json.transport, 'im:telegram');
  assert.equal(answer.json.user, 'u-marish', 'the bot-1 + sender 777 rule');
});

test('choosing an assistant applies the model its card assigns', async () => {
  const selected = [];
  const saved = [];
  const control = {
    selectModel: async (request) => {
      selected.push(request);
      return { selected: { provider: request.provider, model: request.model } };
    }
  };
  const defaultModel = {
    currentSelection: () => ({ provider: 'p-0', model: 'm-default' }),
    saveSelection: async (value) => saved.push(value)
  };
  const { store, resolver, log, memoryStore } = harness();
  store.save({ models: { policy: 'card', advanced: { provider: 'p-1', model: 'm-deep', effort: 'high' }, simple: {} } });
  store.save({ assistants: store.state.assistants.map((entry) => entry.id === 'a-ada' ? { ...entry, model: 'advanced' } : entry) });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    memoryStore,
    sessionsOf: () => ({ get: (id) => (id === 'session-new' ? { session: { getSnapshot: () => ({ blank: true }) } } : undefined) }),
    modelControlOf: () => control,
    defaultModelOf: () => defaultModel
  });

  const answer = await call(routes, '/api/assistants/session', { session: 'session-new', assistant: 'a-ada', source: 'picker' });
  assert.equal(answer.status, 200);
  assert.deepEqual(selected, [{ sessionId: 'session-new', provider: 'p-1', model: 'm-deep', reasoningEffort: 'high' }]);
  assert.deepEqual(saved, [{ provider: 'p-0', model: 'm-default' }], 'the host default is put back: our choice is per-session');
  assert.equal(answer.json.model.applied, true);
  assert.equal(answer.json.model.tier, 'advanced');
});

test('no assigned model, a started session, or no model control means nothing is applied', async () => {
  const calls = [];
  const control = { selectModel: async (request) => { calls.push(request); return { selected: {} }; } };
  const make = (options) => {
    const { store, resolver, log, memoryStore } = harness();
    if (options.models !== undefined) store.save({ models: options.models });
    if (options.assistantModel !== undefined) {
      store.save({ assistants: store.state.assistants.map((entry) => entry.id === 'a-ada' ? { ...entry, model: options.assistantModel } : entry) });
    }
    return createRoutes({
      store,
      resolver,
      memory,
      log,
      memoryStore,
      sessionsOf: () => ({ get: () => ({ session: { getSnapshot: () => ({ blank: options.blank !== false }) } }) }),
      modelControlOf: () => (options.control === false ? null : control),
      defaultModelOf: () => null
    });
  };

  // Policy "default": nothing to apply, the host decides.
  const inherit = make({});
  const none = await call(inherit, '/api/assistants/session', { session: 's-1', assistant: 'a-ada' });
  assert.equal(none.json.model.applied, false);
  assert.equal(none.json.model.reason, 'no-model-assigned');

  // Card policy, assistant without a tier: still nothing.
  const unassigned = make({ models: { policy: 'card', advanced: { provider: 'p', model: 'm' }, simple: {} } });
  assert.equal((await call(unassigned, '/api/assistants/session', { session: 's-2', assistant: 'a-ada' })).json.model.reason, 'no-model-assigned');

  // A conversation that already started keeps its model.
  const started = make({
    models: { policy: 'advanced', advanced: { provider: 'p', model: 'm' }, simple: {} },
    blank: false
  });
  const kept = await call(started, '/api/assistants/session', { session: 's-3', assistant: 'a-ada' });
  assert.equal(kept.json.model.applied, false);
  assert.equal(kept.json.model.reason, 'session-started');

  // A host that never mounted the session controller.
  const noControl = make({
    models: { policy: 'advanced', advanced: { provider: 'p', model: 'm' }, simple: {} },
    control: false
  });
  const unavailable = await call(noControl, '/api/assistants/session', { session: 's-4', assistant: 'a-ada' });
  assert.equal(unavailable.json.model.applied, false);
  assert.equal(unavailable.json.model.reason, 'host-without-model-control');

  assert.deepEqual(calls, [], 'no model was touched in any of these cases');
});

test('a rejected model selection is reported, not thrown at the picker', async () => {
  const { store, resolver, log, memoryStore } = harness();
  store.save({ models: { policy: 'advanced', advanced: { provider: 'p', model: 'm-typo' }, simple: {} } });
  const routes = createRoutes({
    store,
    resolver,
    memory,
    log,
    memoryStore,
    sessionsOf: () => ({ get: () => ({ session: { getSnapshot: () => ({ blank: true }) } }) }),
    modelControlOf: () => ({ selectModel: async () => { throw new Error('unknown model'); } }),
    defaultModelOf: () => null
  });
  const answer = await call(routes, '/api/assistants/session', { session: 's-5', assistant: 'a-ada' });
  assert.equal(answer.status, 200, 'the binding itself was written');
  assert.equal(answer.json.model.applied, false);
  assert.equal(answer.json.model.reason, 'select-failed');
  assert.match(answer.json.model.error, /unknown model/);
});
