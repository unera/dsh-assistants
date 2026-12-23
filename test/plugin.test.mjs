import test from 'node:test';
import assert from 'node:assert/strict';

import { createPlugin, SECTION_NAME } from '../index.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import { fakeIm, memoryLog, stateWith, storeWith } from './helpers.mjs';

function harness({ imTable = {}, state = stateWith(), autoInject = true, effectMode = 'immediate', declaredInjections = null, config = {} } = {}) {
  const { home, store, log } = storeWith(state);
  // Identity arrives as `dsh-im/session-pre-bind` events, not from a service, so
  // the fake IM table is replayed into the resolver exactly as the messenger would.
  const identityStore = {
    data: new Map(),
    remember(key, record) { this.data.set(key, record); },
    get(key) { return this.data.get(key) ?? null; }
  };
  const identity = createIdentityResolver({ home, log, identityStore });
  for (const [sessionId, entry] of Object.entries(imTable)) identity.remember(sessionId, entry);
  const permissionCalls = [];
  const permission = {
    available: () => true,
    catalogue: () => ['danger-full-access', 'workspace-write'],
    apply(sessionId, preset) {
      permissionCalls.push({ sessionId, preset });
      return preset === null ? { result: 'skipped' } : { result: 'applied' };
    }
  };
  const plugin = createPlugin({ home, ...config }, { store, identity, permission, log });

  const sections = [];
  const tools = [];
  const routes = [];
  const handlers = new Map();
  const sessions = new Map();
  const fakePermissionService = {
    names: ['danger-full-access', 'workspace-write'],
    current: (session) => session?.permission ?? null,
    set: (session, preset) => {
      session.permission = preset;
    }
  };

  const injections = new Map();
  const effects = [];
  const services = {
    tools: null,
    connection: null
  };

  const ctx = {
    inject(names, callback) {
      if (declaredInjections !== null && !names.every((name) => declaredInjections.includes(name))) return;
      const key = names.join(',');
      injections.set(key, () => {
        const scoped = {
          ...services,
          get: (serviceName) => services[serviceName] ?? null,
          effect(factory) {
            if (effectMode === 'deferred') {
              const dispose = () => {
                const cleanup = factory();
                cleanup?.();
              };
              effects.push(dispose);
              return dispose;
            }
            const dispose = factory();
            effects.push(dispose);
            return dispose;
          }
        };
        callback(scoped);
      });
    },
    get(serviceName) {
      if (serviceName === 'systemPrompt') {
        return {
          section(definition) {
            sections.push(definition);
            return () => {
              definition.disposed = true;
            };
          }
        };
      }
      if (serviceName === 'tools') return services.tools;
      if (serviceName === 'connection') return services.connection;
      if (serviceName === 'permissionPresets') return fakePermissionService;
      if (serviceName === 'sessions') {
        return {
          get(sessionId) {
            return sessions.get(sessionId) ?? null;
          }
        };
      }
      return null;
    },
    on(event, handler) {
      handlers.set(event, handler);
    }
  };

  services.tools = {
    register(definition) {
      tools.push(definition);
      return () => {
        definition.unregistered = true;
      };
    }
  };
  services.connection = {
    fetch: {
      register(definition) {
        routes.push(definition);
        return () => {
          definition.unregistered = true;
        };
      }
    }
  };

  const dispose = plugin.mount(ctx);
  const fire = (key) => {
    const callback = injections.get(key);
    if (callback === undefined) return false;
    callback();
    return true;
  };
  if (autoInject) {
    fire('tools');
    fire('connection');
  }
  // The host disposes the scoped effects it created inside `ctx.inject`; a test
  // has to do that itself, exactly like unloading a plugin does.
  const disposeAll = () => {
    dispose();
    for (const stop of effects.reverse()) {
      try {
        stop();
      } catch {
        // already stopped
      }
    }
  };
  return {
    plugin, store, log, identity, permissionCalls, sections, tools, routes, handlers, sessions,
    dispose, disposeAll, home, fire,
    pendingInjections: () => [...injections.keys()]
  };
}

const agentOf = (sessionId, extra = {}) => ({ id: sessionId, session: { id: sessionId, ...extra } });

test('the prompt section resolves per session, not globally', () => {
  const { sections, sectionsText } = (() => {
    const harnessed = harness({
      imTable: {
        'session-ada': {
          channel: 'dsh-telegram',
          botId: 'bot-ada',
          conversationKey: 'group:-1003909414176',
          senderId: '777'
        }
      }
    });
    return { sections: harnessed.sections, sectionsText: harnessed };
  })();
  const section = sections.find((entry) => entry.name === SECTION_NAME);
  assert.ok(section, 'a section was registered');

  const state = stateWith({
    rules: {
      assistants: [{ bot_id: 'bot-ada', assign: 'a-ada' }],
      users: [{ bot_id: 'bot-ada', assign: 'u-marish' }]
    },
    defaults: { assistant: 'a-kesha', user: 'u-unera' }
  });
  const harnessed = harness({
    state,
    imTable: {
      'session-ada': {
        channel: 'dsh-telegram',
        botId: 'bot-ada',
        conversationKey: 'group:-1003909414176',
        senderId: '777'
      }
    }
  });
  const textOf = (sessionId) =>
    harnessed.sections[0].text({ agent: agentOf(sessionId) });

  assert.match(textOf('session-ada'), /Ты Ада\./);
  assert.match(textOf('session-ada'), /Имя: Мариш\./);
  assert.match(textOf('session-plain'), /Ты Кеша\./);
  assert.match(textOf('session-plain'), /Имя: UNera\./);
  harnessed.dispose();
});

test('a session with no id renders nothing at all', () => {
  const { sections, dispose } = harness();
  assert.equal(sections[0].text({}), '');
  dispose();
});

test('a store change is visible on the next assembly without a restart', () => {
  const { sections, store, dispose } = harness();
  const text = () => sections[0].text({ agent: agentOf('session-1') });
  assert.match(text(), /Ты Кеша\./);
  // The rules own the choice, so changing the rule is what a person does here;
  // `defaults` only matters when no rule matched.
  store.save({ rules: { assistants: [{ assign: 'a-ada' }], users: [{ assign: 'u-unera' }] } });
  assert.match(text(), /Ты Ада\./);
  dispose();
});

test('a parentless session takes BOTH axes from the admin rules', () => {
  const { sections, store, dispose } = harness();
  // A plain web session is not in the identity store, so the resolver reports
  // `transport=unknown`. That answer used to be accepted (assistant rule for
  // `unknown` matches, user rule does not) and the user was silently lost; the
  // web rules must answer both axes instead.
  store.save({ rules: { assistants: [{ transport: 'web', assign: 'a-ada' }], users: [{ transport: 'web', assign: 'u-marish' }] } });
  const text = sections[0].text({ agent: agentOf('session-no-parent') });
  assert.match(text, /Ты Ада\./, 'assistant from the web rule');
  assert.match(text, /Имя: Мариш\./, 'user from the web rule');
  dispose();
});

test('a rule-resolved pair is not frozen into a session binding', () => {
  const { sections, store, dispose } = harness();
  const text = () => sections[0].text({ agent: agentOf('session-no-freeze') });
  assert.match(text(), /Ты Кеша\./);
  assert.equal(store.state.sessions['session-no-freeze'], undefined);
  dispose();
});

test('choosing a user for a session changes the pair the memory is read from', () => {
  const { sections, plugin, store, dispose } = harness();
  plugin.memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-unera', text: 'знание про UNera' });
  plugin.memoryStore.save({ bucket: 'au', assistantId: 'a-kesha', userId: 'u-marish', text: 'знание про Мариш' });
  const text = () => sections[0].text({ agent: agentOf('session-2') });
  assert.match(text(), /знание про UNera/);
  store.setSession('session-2', { user: 'u-marish' });
  const after = text();
  assert.match(after, /знание про Мариш/);
  assert.doesNotMatch(after, /знание про UNera/);
  dispose();
});

test('dsha_save writes the SQLite bucket and refuses subagents', async () => {
  const { tools, plugin, dispose } = harness();
  const tool = tools.find((entry) => entry.name === 'dsha_save');
  assert.ok(tool, 'the tool is registered');

  const main = await tool.execute({ text: 'любит короткие ответы' }, { agent: agentOf('session-main') });
  assert.equal(main.ok, true);
  assert.equal(main.bucket, 'about-user');
  assert.equal(plugin.memoryStore.list({ userId: 'u-unera', bucket: 'au' }).length, 1);

  const forUser = await tool.execute(
    { text: 'без списков', target: 'for-this-user' },
    { agent: agentOf('session-main') }
  );
  assert.equal(forUser.bucket, 'for-this-user');
  assert.equal(plugin.memoryStore.list({ userId: 'u-unera', assistantId: 'a-kesha', bucket: 'ua' }).length, 1);

  const child = await tool.execute(
    { text: 'мнение субагента' },
    { agent: agentOf('session-child', { delegationDepth: 1, parentSession: 'session-main' }) }
  );
  assert.equal(child.ok, false);
  assert.match(child.error, /subagents cannot write memory/);

  const withParent = await tool.execute(
    { text: 'мнение субагента' },
    { agent: agentOf('session-child2', { parentSession: 'session-main' }) }
  );
  assert.equal(withParent.ok, false);

  const noSession = await tool.execute({ text: 'x' }, {});
  assert.equal(noSession.ok, false);

  dispose();
});

test('the access mode comes from the chosen user and is applied at session creation', () => {
  const { handlers, permissionCalls, dispose } = harness();
  const created = handlers.get('agent/created');
  assert.ok(created, 'the plugin listens to agent/created');
  created({ agent: agentOf('session-new') });
  assert.deepEqual(permissionCalls.at(-1), { sessionId: 'session-new', preset: 'danger-full-access' });
  dispose();
});

test('a session whose user is not resolved keeps its current access, not read-only', () => {
  const { home, store } = storeWith(
    stateWith({ defaults: { assistant: 'a-kesha', user: null }, rules: { assistants: [{ assign: 'a-kesha' }], users: [] } }),
    { log: memoryLog() }
  );
  const applied = [];
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const dispose = plugin.mount({
    get(serviceName) {
      if (serviceName === 'permissionPresets') {
        return {
          names: ['danger-full-access', 'workspace-write', 'read-only'],
          current: (target) => target.permission,
          set: (target, preset) => { target.permission = preset; applied.push(preset); }
        };
      }
      if (serviceName === 'sessions') return { get: () => ({ id: 'session-x', permission: 'danger-full-access' }) };
      return null;
    },
    inject(names, callback) {
      callback({ get: () => null, effect: (factory) => factory() });
    },
    on: () => {}
  });
  const outcome = plugin.applyPermission('session-x');
  assert.equal(outcome.result, 'skipped');
  assert.deepEqual(applied, [], 'no permission is written while the user is unknown');
  dispose();
});

test('mounting tears everything down', () => {
  const { sections, tools, routes, store, disposeAll } = harness();
  disposeAll();
  assert.equal(sections[0].disposed, true);
  assert.equal(tools[0].unregistered, true);
  assert.equal(routes.every((route) => route.unregistered === true), true);
  assert.equal(store.source !== undefined, true);
});

test('mount dispose stops pending summary work', () => {
  const { home, store } = storeWith(stateWith(), { log: memoryLog() });
  let stopped = 0;
  const plugin = createPlugin({ home }, {
    store,
    summaryQueue: { schedule() {}, flush: async () => {}, stop: () => { stopped += 1; } }
  });
  const dispose = plugin.mount({ get: () => null, on: () => {} });
  dispose();
  assert.equal(stopped, 1);
});

test('routes and the tool are registered when the services appear later', () => {
  const { fire, routes, tools, disposeAll } = harness({ autoInject: false });
  assert.equal(routes.length, 0, 'nothing is registered at apply time');
  assert.equal(tools.length, 0);

  assert.equal(fire('connection'), true);
  assert.equal(routes.length, 17);
  assert.deepEqual(routes.map((route) => route.path).sort(), [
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
  ], 'exact routes under /api, no open prefix');

  assert.equal(fire('tools'), true);
  assert.equal(tools.length, 8);
  assert.deepEqual(tools.map((tool) => tool.name), ['dsha_save', 'dsha_search', 'dsha_update', 'dsha_forget', 'dsha_list', 'dsha_move', 'dsha_subagent_fork', 'dsha_subagent']);
  disposeAll();
});

test('model tools are available before a deferred tools effect runs', () => {
  const { fire, handlers, tools, disposeAll } = harness({ autoInject: false, effectMode: 'deferred' });
  handlers.get('agent/created')({ agent: agentOf('session-new') });

  assert.equal(fire('tools'), true);
  assert.deepEqual(tools.map((tool) => tool.name), ['dsha_save', 'dsha_search', 'dsha_update', 'dsha_forget', 'dsha_list', 'dsha_move', 'dsha_subagent_fork', 'dsha_subagent']);

  disposeAll();
  assert.equal(tools.every((tool) => tool.unregistered === true), true);
});

test('a host lifecycle exposes model tools declared by the plugin before first turn', async () => {
  const module = await import('../index.mjs');
  const { fire, tools, disposeAll, pendingInjections } = harness({
    autoInject: false,
    effectMode: 'deferred',
    declaredInjections: module.inject
  });

  assert.deepEqual(module.inject, ['systemPrompt', 'tools']);
  assert.equal(pendingInjections().includes('tools'), true);
  assert.equal(fire('tools'), true);
  assert.deepEqual(tools.map((tool) => tool.name), ['dsha_save', 'dsha_search', 'dsha_update', 'dsha_forget', 'dsha_list', 'dsha_move', 'dsha_subagent_fork', 'dsha_subagent']);

  disposeAll();
  assert.equal(tools.every((tool) => tool.unregistered === true), true);
});

test('a host without a connection service warns instead of failing silently', () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith(), { log });
  const plugin = createPlugin({ home }, { store, log });
  // A host whose context has no `inject` at all: the plugin must warn and keep going.
  const dispose = plugin.mount({ get: () => null, on: () => {} });
  assert.match(log.text(), /no connection service: the HTTP routes are not served/);
  assert.equal(typeof plugin.promptFor('session-1').text, 'string');
  dispose();
});

test('a resolved connection without fetch.register() is a warning, not a crash', () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith(), { log });
  const plugin = createPlugin({ home }, { store, log });
  const dispose = plugin.mount({
    get: () => null,
    on: () => {},
    inject(names, callback) {
      callback({ connection: {}, tools: {}, get: () => ({}) });
    }
  });
  assert.match(log.text(), /connection resolved without fetch\.register\(\)/);
  assert.match(log.text(), /tools service resolved without register/);
  dispose();
});

test('im identity and the access mode come from the session-pre-bind event', () => {
  const log = memoryLog();
  const { home, store } = storeWith(
    stateWith({
      rules: {
        assistants: [{ bot_id: 'bot-1', assign: 'a-ada' }],
        users: [{ bot_id: 'bot-1', assign: 'u-marish' }]
      }
    }),
    { log }
  );
  const applied = [];
  const session = { id: 'session-im', permission: 'danger-full-access' };
  const plugin = createPlugin({ home }, { store, log });
  const handlers = new Map();
  const getService = (serviceName) => {
    if (serviceName === 'permissionPresets') {
      return {
        names: ['danger-full-access', 'workspace-write'],
        current: (target) => target.permission,
        set: (target, preset) => {
          target.permission = preset;
          applied.push(preset);
        }
      };
    }
    if (serviceName === 'sessions') {
      return { get: (id) => (id === 'session-im' ? session : null) };
    }
    return null;
  };
  const dispose = plugin.mount({
    get: getService,
    inject(names, callback) {
      callback({ get: getService, effect: (factory) => factory() });
    },
    on(event, handler) {
      handlers.set(event, handler);
    }
  });

  // The messenger announces the binding before the Session exists.
  handlers.get('dsh-im/session-pre-bind')({
    sessionId: 'session-im',
    channel: 'telegram',
    botId: 'bot-1',
    conversationKey: 'group:-1',
    chatId: '-1',
    senderId: '777'
  });

  const resolved = plugin.resolver.forSession('session-im');
  assert.equal(resolved.transport, 'im:telegram');
  assert.equal(resolved.assistant.id, 'a-ada');
  assert.equal(resolved.user.id, 'u-marish');

  const outcome = plugin.applyPermission('session-im');
  assert.equal(outcome.result, 'applied');
  assert.deepEqual(applied, ['workspace-write'], 'the mode comes from the user persona');
  dispose();
});

test('the dshcli session-bind event assigns the cli transport and its pair', () => {
  const log = memoryLog();
  const { home, store } = storeWith(
    stateWith({
      rules: {
        assistants: [{ transport: 'cli', assign: 'a-ada' }],
        users: [{ transport: 'cli', assign: 'u-marish' }]
      }
    }),
    { log }
  );
  const session = { id: 'session-cli', permission: 'workspace-write' };
  const plugin = createPlugin({ home }, { store, log });
  const handlers = new Map();
  const getService = (serviceName) => {
    if (serviceName === 'permissionPresets') {
      return { names: ['danger-full-access', 'workspace-write'], current: (target) => target.permission, set: () => {} };
    }
    if (serviceName === 'sessions') return { get: (id) => (id === 'session-cli' ? session : null) };
    return null;
  };
  const dispose = plugin.mount({
    get: getService,
    inject(names, callback) {
      callback({ get: getService, effect: (factory) => factory() });
    },
    on(event, handler) {
      handlers.set(event, handler);
    }
  });

  // The dshcli plugin announces its own sessions: transport 'cli'.
  assert.equal(typeof handlers.get('dshcli/session-bind'), 'function');
  handlers.get('dshcli/session-bind')({ sessionId: 'session-cli', transport: 'cli' });

  const resolved = plugin.resolver.forSession('session-cli');
  assert.equal(resolved.transport, 'cli');
  assert.equal(resolved.assistant.id, 'a-ada');
  assert.equal(resolved.user.id, 'u-marish');
  dispose();
});

test('a session-pre-bind event refreshes the cached resolver and permission', async () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith({
    rules: {
      assistants: [{ bot_id: 'bot-1', assign: 'a-ada' }],
      users: [{ bot_id: 'bot-1', assign: 'u-marish' }]
    }
  }), { log });
  const applied = [];
  const session = { id: 'session-async', permission: 'danger-full-access' };
  const plugin = createPlugin({ home }, { store, log });
  const handlers = new Map();
  const dispose = plugin.mount({
    get: () => null,
    inject(names, callback) {
      callback({
        get: (serviceName) =>
          serviceName === 'permissionPresets'
            ? { names: ['danger-full-access', 'workspace-write'], current: (target) => target.permission,
              set: (target, preset) => { target.permission = preset; applied.push(preset); } }
            : serviceName === 'sessions'
              ? { get: (id) => id === session.id ? session : null }
              : null,
        effect: () => {}
      });
    },
    on(event, handler) {
      if (event === 'agent/created') handlers.set('agent/created', handler);
      if (event === 'dsh-im/session-pre-bind') handlers.set('dsh-im/session-pre-bind', handler);
    }
  });
  handlers.get('agent/created')({ agent: { session: { id: session.id } } });
  assert.equal(plugin.resolver.forSession(session.id).transport, 'unknown');

  handlers.get('dsh-im/session-pre-bind')({
    sessionId: session.id,
    channel: 'telegram',
    botId: 'bot-1',
    conversationKey: 'group:-1',
    chatId: '-1',
    senderId: '777'
  });
  assert.equal(plugin.resolver.forSession(session.id).assistant.id, 'a-ada');
  assert.equal(plugin.resolver.forSession(session.id).user.id, 'u-marish');
  assert.equal(applied.at(-1), 'workspace-write', 'the event reapplies permission');
  dispose();
});

test('the bot list stops being unavailable as soon as dshIm appears', async () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith(), { log });
  const plugin = createPlugin({ home }, { store, log });
  let provide = null;
  const dispose = plugin.mount({
    get: () => null,
    on: () => {},
    logger: { warn: (m) => log.warn(m), info: (m) => log.info(m), debug: () => {}, error: () => {} },
    inject(names, callback) {
      if (!names.includes('dshIm')) return;
      // Nothing is mounted yet; the host calls this later, when the provider comes up.
      provide = () =>
        callback({
          get: () => ({
            listBots: async () => [
              { botId: 'telegram_3037d8760e6c374ca9c3eacd', channel: 'telegram' },
              { botId: 'telegram_aaaaaaaabbbbbbbbcccccccc', channel: 'telegram' }
            ]
          }),
          effect: (factory) => factory()
        });
    }
  });

  const call = async () => {
    const { body } = await plugin.routes.bots();
    return body;
  };

  const before = await call();
  assert.equal(before.available, false, 'no provider yet');

  provide?.();
  const after = await call();
  assert.equal(after.available, true);
  assert.equal(after.bots.length, 2, 'both telegram bots are listed');
  dispose();
});

test('without dshIm the list stays unavailable and warns once', async () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith(), { log });
  const plugin = createPlugin({ home }, { store, log });
  const dispose = plugin.mount({ get: () => null, on: () => {}, inject: () => {} });

  const call = async () => {
    const { body } = await plugin.routes.bots();
    return body;
  };

  assert.equal((await call()).available, false);
  await call();
  const warnings = log.text().split('\n').filter((line) => line.includes('dshIm is unavailable'));
  assert.equal(warnings.length, 1, 'one warning, not one per request');
  dispose();
});

test('a memory write keeps raw rows and never schedules summary work', async () => {
  let scheduled = 0;
  let called = 0;
  const { home, store } = storeWith(stateWith(), { log: memoryLog() });
  const identity = createIdentityResolver({ home, log: memoryLog(), dshIm: fakeIm({}) });
  const plugin = createPlugin({ home }, {
    store,
    identity,
    summaryQueue: { schedule() { scheduled += 1; }, flush: async () => {} },
    summariser: { summarise: async () => { called += 1; return { ok: true, text: 'unused' }; } }
  });
  const tool = plugin.memoryToolDefinition();
  const exec = { agent: { id: 's1', session: { id: 's1' } } };

  await tool.execute({ text: 'факт про человека' }, exec);
  await tool.execute({ text: 'ещё факт' }, exec);

  assert.equal(scheduled, 0);
  assert.equal(called, 0);
  assert.equal(plugin.memoryStore.list({ userId: 'u-unera', bucket: 'au' }).length, 2);
});

test('our section renders the same with and without another persona plugin', () => {
  // Nothing here reads dsh-agent-profiles: the render is a pure function of our own
  // store, so the text must not change when that plugin is switched off.
  const before = harness().plugin.promptFor('session-1').text;
  const after = harness().plugin.promptFor('session-1').text;
  assert.equal(before, after);
  assert.match(before, /Твоё имя — Кеша/);

  const { home, store } = storeWith(stateWith({ assistants: [{ id: 'a-kesha', name: 'Кеша', prompt: 'свой текст' }] }));
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const text = plugin.promptFor('session-x').text;
  assert.match(text, /Твоё имя — Кеша/, 'the name comes from our own field');
  assert.match(text, /свой текст/);
});

test('a context whose agent id differs from the session key still renders its persona', () => {
  const { home, store } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-kesha' }], users: [{ transport: 'web', assign: 'u-unera' }] } })
  );
  store.setSession('session-abc', { assistant: 'a-ada', user: 'u-marish', source: 'picker' });
  const plugin = createPlugin({ home }, { store, log: memoryLog() });

  // `agent-…` is not a session key; the session id lives one level down.
  const rendered = plugin.promptFor('agent-x', { id: 'agent-x', session: { id: 'session-abc' } });
  assert.match(rendered.text, /Твоё имя — Ада/, 'the binding was found through the session id');
  assert.match(rendered.text, /Имя — Мариш/);
});

test('without any binding the rules fill the section instead of leaving it empty', () => {
  const { home, store } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-kesha' }], users: [{ transport: 'web', assign: 'u-unera' }] } })
  );
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const rendered = plugin.promptFor('agent-unknown', { id: 'agent-unknown', session: { id: 'session-unknown' } });
  assert.match(rendered.text, /Твоё имя — Кеша/);
  assert.match(rendered.text, /Имя — UNera/);
});

test('a session-<uuid> binding is found when the agent carries the bare uuid', () => {
  const { home, store } = storeWith(stateWith());
  store.setSession('session-1234', { assistant: 'a-ada', user: 'u-marish', source: 'manual' });
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const rendered = plugin.promptFor('1234', { id: '1234' });
  assert.match(rendered.text, /Твоё имя — Ада/);
});

test('an explicit "none" in the pickers leaves the section empty, rules notwithstanding', () => {
  const { home, store } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-kesha' }], users: [{ transport: 'web', assign: 'u-unera' }] } })
  );
  store.setSession('session-none', { assistant: null, user: null, source: 'picker', none: true });
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const rendered = plugin.promptFor('session-none', { id: 'session-none' });
  // Only the fixed guidance block may remain; no persona, no user, no memory.
  assert.doesNotMatch(rendered.text, /Твоё имя/);
  assert.doesNotMatch(rendered.text, /Имя —/);
  assert.equal(rendered.text.slice(0, rendered.text.indexOf('# Список') < 0 ? rendered.text.length : rendered.text.indexOf('# Список')).includes('Кеша'), false, 'the web rule did not fill the gap');
});

test('axis-specific none sentinels suppress both persona sections in the web prompt', () => {
  const { home, store } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-ada' }], users: [{ transport: 'web', assign: 'u-marish' }] } })
  );
  store.setSession('session-no-no', { noneAssistant: true, noneUser: true, source: 'picker' });
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const rendered = plugin.promptFor('agent-no-no', { id: 'agent-no-no', session: { id: 'session-no-no' } });
  assert.doesNotMatch(rendered.text, /Тебя зовут|Твоё имя/);
  assert.doesNotMatch(rendered.text, /Имя —/);
  assert.doesNotMatch(rendered.text.slice(0, rendered.text.indexOf('# Список') < 0 ? rendered.text.length : rendered.text.indexOf('# Список')), /Ада|Мариш|UNera|Кеша/);
});

test('an explicit picker choice beats a rule that says otherwise', () => {
  const { home, store } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-ada' }], users: [{ transport: 'web', assign: 'u-marish' }] } })
  );
  store.setSession('session-picked', { assistant: 'a-kesha', user: 'u-unera', source: 'picker' });
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const rendered = plugin.promptFor('session-picked', { id: 'session-picked' });
  assert.match(rendered.text, /Твоё имя — Кеша/);
  assert.match(rendered.text, /Имя — UNera/);
  assert.doesNotMatch(rendered.text.slice(0, rendered.text.indexOf('# Список') < 0 ? rendered.text.length : rendered.text.indexOf('# Список')), /Ада/);
});

test('with nothing chosen the rules still decide', () => {
  const { home, store } = storeWith(
    stateWith({ rules: { assistants: [{ transport: 'web', assign: 'a-ada' }], users: [{ transport: 'web', assign: 'u-marish' }] } })
  );
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const rendered = plugin.promptFor('session-fresh', { id: 'session-fresh' });
  assert.match(rendered.text, /Твоё имя — Ада/);
  assert.match(rendered.text, /Имя — Мариш/);
});

test('the section is registered once and its text() counts calls', () => {
  const { home, store } = storeWith(stateWith());
  const plugin = createPlugin({ home }, { store, log: memoryLog() });
  const sections = [];
  plugin.mount({
    get: (name) => (name === 'systemPrompt' ? { section: (definition) => { sections.push(definition); return () => {}; } } : null),
    on: () => {}
  });
  assert.equal(sections.length, 1, 'registered exactly once');
  assert.equal(plugin.sectionStatsOf().registered, true);
  assert.equal(plugin.sectionStatsOf().calls, 0);

  const text = sections[0].text({ agent: { id: 'session-1', session: { id: 'session-1' } } });
  assert.equal(typeof text, 'string');
  assert.match(text, /# кто ты/);
  assert.match(text, /# с кем ты общаешься/);
  // The directory and the launch rules are gone from the section.
  assert.doesNotMatch(text, /# Запуск сабагентов/);
  assert.doesNotMatch(text, /# доступные ассистенты и пользователи/);
  assert.doesNotMatch(text, /persona_prompt/);
  const stats = plugin.sectionStatsOf();
  assert.equal(stats.calls, 1);
  assert.equal(stats.lastCall.session, 'session-1');
  assert.equal(stats.chars, text.length);
});

test('the host bundle exports no default, so the loader cannot miss inject', async () => {
  const module = await import('../index.mjs');
  assert.equal('default' in module, false, 'only named exports');
  assert.deepEqual(module.inject, ['systemPrompt', 'tools']);
});

test('the bundle has no default export and no default artefact', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /export\s+default/, 'the host entry exports names only');
  const module = await import('../index.mjs');
  assert.equal('default' in module, false);
});

test('a session-unbind detaches the row and hands the conversation over', () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith({
    rules: {
      assistants: [{ bot_id: 'bot-1', assign: 'a-ada' }],
      users: [{ bot_id: 'bot-1', assign: 'u-marish' }]
    }
  }), { log });
  const plugin = createPlugin({ home }, { store, log });
  const handlers = new Map();
  const dispose = plugin.mount({
    get: () => null,
    inject(names, callback) {
      callback({ get: () => null, effect: (factory) => factory() });
    },
    on(event, handler) {
      handlers.set(event, handler);
    }
  });

  const announce = (sessionId) => handlers.get('dsh-im/session-pre-bind')({
    sessionId,
    channel: 'telegram',
    botId: 'bot-1',
    conversationKey: 'group:-1003909414176:65',
    chatId: '-1003909414176',
    threadId: '65',
    senderId: '161161619'
  });

  announce('session-old');
  announce('session-new');
  // The messenger switched the chat: the old binding is detached first.
  handlers.get('dsh-im/session-unbind')({
    sessionId: 'session-old',
    channel: 'telegram',
    botId: 'bot-1',
    conversationKey: 'group:-1003909414176:65',
    chatId: '-1003909414176',
    threadId: '65'
  });

  assert.equal(plugin.identity.ownerOf('group:-1003909414176:65'), 'session-new');
  assert.equal(
    plugin.resolver.forSession('session-old').transport,
    'im:telegram',
    'the detached session still knows which chat it was created in'
  );

  handlers.get('dsh-im/session-unbind')({ sessionId: 'session-new' });
  assert.equal(plugin.identity.ownerOf('group:-1003909414176:65'), null);
  dispose();
});

test('a malformed session-unbind payload is ignored', () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith({ rules: {} }), { log });
  const plugin = createPlugin({ home }, { store, log });
  const handlers = new Map();
  const dispose = plugin.mount({
    get: () => null,
    inject(names, callback) {
      callback({ get: () => null, effect: (factory) => factory() });
    },
    on(event, handler) {
      handlers.set(event, handler);
    }
  });
  assert.doesNotThrow(() => handlers.get('dsh-im/session-unbind')(null));
  assert.doesNotThrow(() => handlers.get('dsh-im/session-unbind')({ sessionId: 42 }));
  dispose();
});

test('an unbind detaches only the conversation it names', () => {
  const log = memoryLog();
  const { home, store } = storeWith(stateWith({
    rules: {
      assistants: [{ bot_id: 'bot-1', assign: 'a-ada' }],
      users: [{ bot_id: 'bot-1', assign: 'u-marish' }]
    }
  }), { log });
  const plugin = createPlugin({ home }, { store, log });
  const handlers = new Map();
  const dispose = plugin.mount({
    get: () => null,
    inject(names, callback) {
      callback({ get: () => null, effect: (factory) => factory() });
    },
    on(event, handler) {
      handlers.set(event, handler);
    }
  });

  const key = (thread) => `group:-1004337494578:${thread}`;
  const announce = (sessionId, thread) => handlers.get('dsh-im/session-pre-bind')({
    sessionId,
    channel: 'telegram',
    botId: 'bot-1',
    conversationKey: key(thread),
    chatId: '-1004337494578',
    threadId: String(thread),
    senderId: '161161619'
  });

  // One session serves two topics at once — the channel allows that.
  announce('session-shared', 120);
  announce('session-shared', 4919);
  assert.equal(plugin.identity.ownerOf(key(120)), 'session-shared');
  assert.equal(plugin.identity.ownerOf(key(4919)), 'session-shared');

  // The other topic is reassigned; only 4919 is detached.
  handlers.get('dsh-im/session-unbind')({
    sessionId: 'session-shared',
    channel: 'telegram',
    botId: 'bot-1',
    conversationKey: key(4919),
    chatId: '-1004337494578',
    threadId: '4919'
  });

  assert.equal(plugin.identity.ownerOf(key(4919)), null, 'the reassigned topic lost its owner');
  assert.equal(plugin.identity.ownerOf(key(120)), 'session-shared', 'the other topic keeps it');
  assert.equal(
    plugin.resolver.forSession('session-shared').transport,
    'im:telegram',
    'the session still knows a chat it is bound to'
  );
  dispose();
});

test('dsha_save writes memory and assistant-notes with public bucket names', async () => {
  const { tools, plugin, dispose } = harness();
  const tool = tools.find((entry) => entry.name === 'dsha_save');

  const mem = await tool.execute({ text: 'обсуждали книгу из лекции', target: 'memory', ttl: 'long' }, { agent: agentOf('session-main') });
  assert.equal(mem.ok, true);
  assert.equal(mem.bucket, 'memory');
  assert.equal(plugin.memoryStore.get(mem.id).ttlClass, 'long');

  const an = await tool.execute({ text: 'заметка себе про способ думать', target: 'assistant-notes' }, { agent: agentOf('session-main') });
  assert.equal(an.ok, true);
  assert.equal(an.bucket, 'assistant-notes');
  const note = plugin.memoryStore.get(an.id);
  assert.equal(note.assistantId, 'a-kesha');
  assert.equal(note.userId, 'u-nouser', 'the note is assistant-scoped, not tied to a user');

  dispose();
});

test('memory and assistant-notes targets are refused when the banks are off', async () => {
  const { tools, plugin, dispose } = harness({ config: { memoryBanks: false } });
  const tool = tools.find((entry) => entry.name === 'dsha_save');
  const mem = await tool.execute({ text: 'x', target: 'memory' }, { agent: agentOf('session-main') });
  assert.equal(mem.ok, false);
  assert.match(mem.error, /disabled/);
  const an = await tool.execute({ text: 'x', target: 'assistant-notes' }, { agent: agentOf('session-main') });
  assert.equal(an.ok, false);
  assert.match(an.error, /disabled/);
  // au/ua keep working.
  const fact = await tool.execute({ text: 'обычный факт', target: 'about-user' }, { agent: agentOf('session-main') });
  assert.equal(fact.ok, true);
  assert.equal(plugin.memoryStore.list({ userId: 'u-unera', bucket: 'au' }).length, 1);
  dispose();
});

test('a note can be written with no resolved user', async () => {
  const noUser = stateWith({
    defaults: { assistant: 'a-kesha', user: null },
    rules: { assistants: [{ assign: 'a-kesha' }], users: [] }
  });
  const { tools, plugin, dispose } = harness({ state: noUser });
  const tool = tools.find((entry) => entry.name === 'dsha_save');
  const an = await tool.execute({ text: 'заметка без пользователя', target: 'assistant-notes' }, { agent: agentOf('session-main') });
  assert.equal(an.ok, true);
  assert.equal(an.bucket, 'assistant-notes');
  const note = plugin.memoryStore.get(an.id);
  assert.equal(note.assistantId, 'a-kesha');
  assert.equal(note.userId, 'u-nouser', 'the writing user is not stored');
  dispose();
});

test('dsha_search and dsha_list render the rows, not just a count', async () => {
  const { tools, dispose } = harness();
  const save = tools.find((entry) => entry.name === 'dsha_save');
  const search = tools.find((entry) => entry.name === 'dsha_search');
  const list = tools.find((entry) => entry.name === 'dsha_list');
  const agent = agentOf('session-main');

  const fact = await save.execute({ text: 'любит Вернадского и ноосферу', target: 'about-user' }, { agent });
  assert.equal(fact.ok, true);

  const found = await search.execute({ query: 'Вернадского' }, { agent });
  assert.equal(found.ok, true);
  assert.ok(found.rows.length > 0, 'the row is found');
  const rendered = search.output.render({ query: 'Вернадского' }, found);
  assert.equal(rendered.length, 1);
  assert.match(rendered[0].text, new RegExp(`#${fact.id} · about-user`));
  assert.match(rendered[0].text, /любит Вернадского и ноосферу/);
  assert.doesNotMatch(rendered[0].text, /match\(es\)/);

  const listed = await list.execute({ bucket: 'about-user' }, { agent });
  assert.equal(listed.ok, true);
  const listedText = list.output.render({ bucket: 'about-user' }, listed)[0].text;
  assert.match(listedText, /любит Вернадского и ноосферу/);
  assert.doesNotMatch(listedText, /row\(s\)/);

  const empty = search.output.render({ query: 'ничего такого' }, { ok: true, rows: [] });
  assert.equal(empty[0].text, 'no rows match this query');
  const failed = search.output.render({ query: 'x' }, { ok: false, error: 'boom' });
  assert.equal(failed[0].text, 'search failed: boom');
  dispose();
});

test('dsha_save render distinguishes saved from an unchanged dedupe', async () => {
  const { tools, dispose } = harness();
  const tool = tools.find((entry) => entry.name === 'dsha_save');
  const saved = tool.output.render({}, { ok: true, bucket: 'about-user', deduped: false });
  assert.equal(saved[0].text, 'saved (about-user)');
  const dup = tool.output.render({}, { ok: true, bucket: 'about-user', deduped: true });
  assert.equal(dup[0].text, 'already stored, unchanged (about-user)');
  dispose();
});
