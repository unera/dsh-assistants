// Shared fixtures for the tests: a temp DSH home, a store on a temp file, and a
// logger that keeps what it was told so assertions can look at the log lines.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../lib/store.mjs';

export function tempHome(prefix = 'dsh-assistants-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(dir, 'storages'), { recursive: true });
  return dir;
}

export function memoryLog() {
  const lines = [];
  const push = (level) => (message) => lines.push({ level, message: String(message) });
  return {
    lines,
    info: push('info'),
    warn: push('warn'),
    debug: push('debug'),
    text() {
      return lines.map((line) => line.message).join('\n');
    },
    reset() {
      lines.length = 0;
    }
  };
}

export function stateWith(overrides = {}) {
  return {
    version: 1,
    assistants: [
      { id: 'a-kesha', name: 'Кеша', icon: '🦜', prompt: 'Ты Кеша.', notes: 'Любишь точность.' },
      { id: 'a-ada', name: 'Ада', icon: '🌿', prompt: 'Ты Ада.', notes: '' }
    ],
    users: [
      { id: 'u-unera', name: 'UNera', prompt: 'Имя: UNera.', facts: 'Программист.', permission: 'danger-full-access' },
      { id: 'u-marish', name: 'Мариш', prompt: 'Имя: Мариш.', facts: 'Не программист.', permission: 'workspace-write' }
    ],
    rules: {
      assistants: [{ assign: 'a-kesha' }],
      users: [
        { bot_id: 'bot-1', sender_id: '777', assign: 'u-marish' },
        { bot_id: 'bot-1', assign: 'u-unera' },
        { assign: 'u-unera' }
      ]
    },
    defaults: { assistant: 'a-kesha', user: 'u-unera' },
    sessions: {},
    memory: {},
    ...overrides
  };
}

export function storeWith(state, { home = tempHome(), log = memoryLog() } = {}) {
  const file = path.join(home, 'storages', 'dsh-assistants.json');
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
  const store = createStore({ file, log });
  return { home, file, store, log };
}

/** A minimal `dshIm` stand-in: `table` maps sessionId → describeConversation result. */
export function fakeIm(table) {
  return {
    describeConversation(sessionId) {
      return table[sessionId] ?? null;
    }
  };
}
