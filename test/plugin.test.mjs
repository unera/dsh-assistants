import test from 'node:test';
import assert from 'node:assert/strict';

import { createPlugin, SECTION_NAME } from '../index.mjs';
import { createIdentityResolver } from '../lib/identity.mjs';
import { aboutUserKey } from '../lib/memory.mjs';
import { fakeIm, memoryLog, stateWith, storeWith } from './helpers.mjs';

function harness({ imTable = {}, state = stateWith() } = {}) {
  const { home, store, log } = storeWith(state);
  const identity = createIdentityResolver({ home, log, dshIm: fakeIm(imTable) });
  const permissionCalls = [];
  const permission = {
    available: () => true,
    catalogue: () => ['danger-full-access', 'workspace-write'],
    apply(sessionId, preset) {
      permissionCalls.push({ sessionId, preset });
      return preset === null ? { result: 'skipped' } : { result: 'applied' };
    }
  };
  const plugin = createPlugin({ home }, { store, identity, permission, log });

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

  const ctx = {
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
      if (serviceName === 'tools') {
        return {
          register(definition) {
            tools.push(definition);
            return () => {
              definition.unregistered = true;
            };
          }
        };
      }
      if (serviceName === 'webServer') {
        return {
          register(definition) {
            routes.push(definition);
            return () => {
              definition.unregistered = true;
            };
          }
        };
      }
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

  const dispose = plugin.mount(ctx);
  return { plugin, store, log, identity, permissionCalls, sections, tools, routes, handlers, sessions, dispose, home };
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

test('choosing a user for a session changes the pair the memory is read from', () => {
  const { sections, store, dispose } = harness();
  store.addMemory(aboutUserKey('a-kesha', 'u-unera'), 'знание про UNera');
  store.addMemory(aboutUserKey('a-kesha', 'u-marish'), 'знание про Мариш');
  const text = () => sections[0].text({ agent: agentOf('session-2') });
  assert.match(text(), /знание про UNera/);
  store.setSession('session-2', { user: 'u-marish' });
  const after = text();
  assert.match(after, /знание про Мариш/);
  assert.doesNotMatch(after, /знание про UNera/);
  dispose();
});

test('memory_save writes the pair bucket and refuses subagents', async () => {
  const { tools, store, dispose } = harness();
  const tool = tools.find((entry) => entry.name === 'memory_save');
  assert.ok(tool, 'the tool is registered');

  const main = await tool.execute({ text: 'любит короткие ответы' }, { agent: agentOf('session-main') });
  assert.equal(main.ok, true);
  assert.equal(main.key, 'au:a-kesha:u-unera');
  assert.equal(store.memoryOf('au:a-kesha:u-unera').length, 1);

  const forUser = await tool.execute(
    { text: 'без списков', target: 'for-this-user' },
    { agent: agentOf('session-main') }
  );
  assert.equal(forUser.key, 'ua:u-unera:a-kesha');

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

test('mounting tears everything down', () => {
  const { sections, tools, routes, store, dispose } = harness();
  dispose();
  assert.equal(sections[0].disposed, true);
  assert.equal(tools[0].unregistered, true);
  assert.equal(routes[0].unregistered, true);
  assert.equal(store.source !== undefined, true);
});
