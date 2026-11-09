// The plugin's single source of truth: personas, matching rules, per-session
// overrides and pair memory.
//
// Why a file of our own rather than the profile patch: a setting edited in the
// card has to apply immediately, and a patch file is read once at boot. The
// package ships `defaults.json`; on the first boot it is copied here, and after
// that the file is the truth — including an empty rule list, which is a
// deliberate "no rules" and not an invitation to seed again.
//
// The file is watched, so a save from the card (or a hand edit) applies without a
// restart. One atomic write per change; the watcher ignores the echo of our own
// writes by comparing the content it last saw.

import fs from 'node:fs';
import path from 'node:path';
import { normalizeState } from './model.mjs';

/** A delegation intent is only good for the start that is happening right now. */
const INTENT_TTL_MS = 2 * 60 * 1000;
/** Hard cap so a stuck queue cannot grow without bound. */
const INTENT_LIMIT = 32;

const DEBOUNCE_MS = 120;

/**
 * @param {object} options
 * @param {string} options.file absolute path of the JSON store
 * @param {string} [options.defaultsFile] absolute path of the shipped defaults
 * @param {object} [options.log] logger with `info`/`warn`/`debug`
 */
export function createStore({ file, defaultsFile = null, log = null } = {}) {
  const target = path.resolve(file);
  let state = emptyState();
  let problems = [];
  let lastText = null;
  let watcher = null;
  let timer = null;
  let listeners = new Set();
  let loaded = false;
  let source = 'none';

  function emptyState() {
    return normalizeState({}).value;
  }

  /** The persona template the UI restores a single entry from. */
  function template() {
    const defaults = readDefaults() ?? {};
    return defaults.template ?? null;
  }

  function readDefaults() {
    if (defaultsFile === null) return null;
    try {
      return JSON.parse(fs.readFileSync(defaultsFile, 'utf8'));
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot read package defaults: ${error.message}`);
      return null;
    }
  }

  /** First boot: the package defaults become the file. */
  function seedIfMissing() {
    if (fs.existsSync(target)) return false;
    const defaults = readDefaults() ?? { version: 1 };
    writeText(JSON.stringify(defaults, null, 2) + '\n');
    source = 'package-defaults';
    return true;
  }

  function writeText(value) {
    const text = value.endsWith('\n') ? value : `${value}\n`;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temp = `${target}.tmp-${process.pid}`;
    fs.writeFileSync(temp, text, { mode: 0o600 });
    fs.renameSync(temp, target);
    lastText = text;
  }

  function hydrate(parsed, why) {
    const { value, problems: found } = normalizeState(parsed);
    state = value;
    problems = found;
    if (found.length > 0) {
      log?.warn?.(`[dsh-assistants] ${why}: ${found.length} problem(s), skipped: ${found.slice(0, 5).join('; ')}`);
    }
    return state;
  }

  function load(why = 'load') {
    if (seedIfMissing()) {
      const text = fs.readFileSync(target, 'utf8');
      lastText = text;
      hydrate(JSON.parse(text), 'package defaults');
      loaded = true;
      log?.info?.('[dsh-assistants] store created from package defaults');
      return state;
    }
    let text;
    try {
      text = fs.readFileSync(target, 'utf8');
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot read store: ${error.message}`);
      loaded = true;
      return state;
    }
    if (text === lastText) {
      loaded = true;
      return state;
    }
    lastText = text;
    try {
      hydrate(JSON.parse(text), why);
      source = 'file';
    } catch (error) {
      log?.warn?.(`[dsh-assistants] store is not valid JSON, keeping the last good state: ${error.message}`);
    }
    loaded = true;
    return state;
  }

  function notify() {
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        log?.warn?.(`[dsh-assistants] listener failed: ${error.message}`);
      }
    }
  }

  /** Persist and broadcast. Every mutation goes through here. */
  function commit(mutator) {
    const next = JSON.parse(JSON.stringify(state));
    const result = mutator(next);
    const { value, problems: found } = normalizeState(next);
    state = value;
    problems = found;
    writeText(JSON.stringify({ ...value, version: value.version }, null, 2) + '\n');
    source = 'memory';
    notify();
    return result ?? state;
  }

  function startWatching() {
    if (watcher !== null) return;
    try {
      watcher = fs.watch(path.dirname(target), (_event, changed) => {
        if (changed !== null && path.basename(target) !== String(changed)) return;
        if (timer !== null) return;
        timer = setTimeout(() => {
          timer = null;
          const before = JSON.stringify(state);
          load('reload');
          if (JSON.stringify(state) !== before) notify();
        }, DEBOUNCE_MS);
        timer.unref?.();
      });
      watcher.unref?.();
    } catch (error) {
      log?.warn?.(`[dsh-assistants] cannot watch the store: ${error.message}`);
    }
  }

  load('first load');
  startWatching();

  return {
    /** Current normalized state. Read-only by convention. */
    get state() {
      return state;
    },
    /** Problems found the last time the state was normalized. */
    get problems() {
      return problems;
    },
    get source() {
      return source;
    },
    get loaded() {
      return loaded;
    },
    file: target,
    reload() {
      return load('manual reload');
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Replace personas/rules/defaults wholesale (the card does this). */
    save(patch) {
      return commit((draft) => {
        if (patch.summaries !== undefined && patch.summaries !== null && typeof patch.summaries === 'object') {
          for (const [key, entry] of Object.entries(patch.summaries)) {
            if (entry === null) {
              delete draft.summaries[key];
              continue;
            }
            if (typeof entry !== 'object') continue;
            draft.summaries[key] = { ...draft.summaries[key], ...entry };
          }
        }
        if (patch.assistants !== undefined) draft.assistants = patch.assistants;
        if (patch.users !== undefined) draft.users = patch.users;
        if (patch.rules !== undefined) draft.rules = patch.rules;
        if (patch.defaults !== undefined) draft.defaults = patch.defaults;
        // Memory rows are replaced wholesale for the pairs the patch mentions: the
        // page edits order and text, so "this is the list now" is the honest shape.
        if (patch.memory !== undefined && patch.memory !== null && typeof patch.memory === 'object') {
          for (const [key, rows] of Object.entries(patch.memory)) {
            if (!Array.isArray(rows)) continue;
            draft.memory[key] = rows.map((row) => ({ ...row }));
            if (draft.memory[key].length === 0) delete draft.memory[key];
          }
        }
        return draft;
      });
    },
    /**
     * Queue one delegation intent: "the NEXT child of this session plays assistant X".
     *
     * The host creates the child's session and only later assembles its prompt, so
     * the assistant is recorded here, keyed by the parent session, and taken by the
     * child's first prompt render. Oldest wins: two parallel delegations start in
     * call order, and so do their prompts.
     *
     * @param {{ parentSession: string, assistant: ?string, user: ?string, createdAt: number }} entry
     * @returns {object} the stored entry
     */
    pushIntent(entry) {
      return commit((draft) => {
        const parentSession = typeof entry?.parentSession === 'string' ? entry.parentSession : '';
        const createdAt = Number.isFinite(entry?.createdAt) ? entry.createdAt : Date.now();
        const stored = {
          id: `${createdAt}-${Math.random().toString(36).slice(2, 8)}`,
          parentSession,
          assistant: typeof entry?.assistant === 'string' ? entry.assistant : null,
          user: typeof entry?.user === 'string' ? entry.user : null,
          // Lineage travels with the intent: the child's binding is written from it.
          // A null root is meaningful: the child inherits nothing and is its own root.
          root: typeof entry?.root === 'string' && entry.root !== '' ? entry.root : null,
          needContext: entry?.needContext === true,
          kind: entry?.kind === 'spawn' ? 'spawn' : 'fork',
          createdAt
        };
        const list = Array.isArray(draft.intents) ? draft.intents : [];
        // Keep the queue short: an intent is only meaningful for the delegation that
        // is starting right now; a stale one would leak a persona to a later child.
        const now = Date.now();
        const pruned = list.filter((item) => now - (Number(item?.createdAt) || 0) < INTENT_TTL_MS);
        pruned.push(stored);
        // Never cut the HEAD: the oldest intents belong to the children that start first.
        // Overflow is a bug in the caller, so it is refused instead of silently eating them.
        if (pruned.length > INTENT_LIMIT) {
          log?.warn?.(`[dsh-assistants] delegation intent queue is full (${INTENT_LIMIT}); refusing to queue another one`);
          draft.intents = pruned.slice(0, INTENT_LIMIT);
        } else {
          draft.intents = pruned;
        }
        return stored;
      });
    },
    /**
     * Remove and return the OLDEST intent of one parent session.
     *
     * A child with no intent gets no persona — falling back to the newest intent, or
     * to the parent's own persona, would silently mislabel work.
     *
     * @param {string} parentSession
     * @returns {?object} the taken entry
     */
    takeIntent(parentSession) {
      const key = typeof parentSession === 'string' ? parentSession : '';
      // Peek first: this runs on EVERY prompt render of a child, and committing on a miss
      // rewrote the whole store file for nothing — a child that inherits instead of having
      // an intent paid a disk write per request.
      const current = Array.isArray(state.intents) ? state.intents : [];
      const now = Date.now();
      const oldest = current
        // TTL is enforced on the way OUT too: an intent written before a restart must not
        // be handed to a child that starts minutes later.
        .filter((item) => item?.parentSession === key && now - (Number(item?.createdAt) || 0) < INTENT_TTL_MS)
        .sort((a, b) => (Number(a?.createdAt) || 0) - (Number(b?.createdAt) || 0))[0];
      if (oldest === undefined) return null;
      let taken = null;
      commit((draft) => {
        const list = Array.isArray(draft.intents) ? draft.intents : [];
        const found = list.find((item) => item?.id === oldest.id);
        if (found === undefined) {
          draft.intents = list;
          return draft.intents;
        }
        taken = found;
        draft.intents = list.filter((item) => item !== found);
        return draft.intents;
      });
      return taken;
    },
    /** Drop one intent by id (rollback when the delegated start failed). */
    dropIntent(id) {
      commit((draft) => {
        const list = Array.isArray(draft.intents) ? draft.intents : [];
        draft.intents = list.filter((item) => item?.id !== id);
        return draft.intents;
      });
    },

    /** Manual per-session override: `{assistant, user}`; null clears a field. */
    setSession(sessionId, override) {
      return commit((draft) => {
        if (override === null) {
          delete draft.sessions[sessionId];
          return draft.sessions;
        }
        const current = draft.sessions[sessionId] ?? {};
        const next = { ...current };
        if (override.assistant === null) delete next.assistant;
        else if (override.assistant !== undefined) {
          next.assistant = override.assistant;
          delete next.noneAssistant;
        }
        if (override.user === null) delete next.user;
        else if (override.user !== undefined) {
          next.user = override.user;
          delete next.noneUser;
        }
        if (typeof override.source === 'string' && override.source !== '') next.source = override.source;
        // Delegation lineage travels with the binding: `root` is what a child's system
        // prompt is rendered from, and keeping it here avoids walking the parent chain.
        for (const field of ['parent', 'root']) {
          const value = override[field];
          if (value === null) delete next[field];
          else if (typeof value === 'string' && value !== '') next[field] = value;
        }
        if (override.kind === null) delete next.kind;
        else if (override.kind === 'fork' || override.kind === 'spawn') next.kind = override.kind;
        if (override.needContext === null) delete next.needContext;
        else if (override.needContext === true) next.needContext = true;
        if (override.none === true) next.none = true;
        else if (override.none === false) delete next.none;
        for (const key of ['noneAssistant', 'noneUser']) {
          if (override[key] === true) next[key] = true;
          else if (override[key] === false) delete next[key];
        }
        // A binding is a persona pair; the source alone is not one.
        const hasPair = next.assistant !== undefined || next.user !== undefined || next.none === true || next.noneAssistant === true || next.noneUser === true;
        if (!hasPair) delete draft.sessions[sessionId];
        else draft.sessions[sessionId] = next;
        return draft.sessions;
      });
    },
    /** Append one memory row under a pair key. */
    addMemory(key, text, { limit = 200 } = {}) {
      const body = typeof text === 'string' ? text.trim() : '';
      if (body === '') return { ok: false, error: 'text is empty' };
      const id = `m-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`;
      commit((draft) => {
        const rows = Array.isArray(draft.memory[key]) ? draft.memory[key] : [];
        rows.push({ id, text: body, at: Date.now() });
        draft.memory[key] = rows.slice(-limit);
        return rows;
      });
      return { ok: true, id };
    },
    /** Remove one row by id; returns whether it existed. */
    removeMemory(key, id) {
      let removed = false;
      commit((draft) => {
        const rows = Array.isArray(draft.memory[key]) ? draft.memory[key] : [];
        const next = rows.filter((row) => row.id !== id);
        removed = next.length !== rows.length;
        if (next.length === 0) delete draft.memory[key];
        else draft.memory[key] = next;
      });
      return removed;
    },
    /** The summary of one bucket, or null. */
    summaryOf(key) {
      return state.summaries?.[key] ?? null;
    },
    /** Mark a summary as stale: the bucket changed after it was written. */
    markSummaryStale(key) {
      return commit((draft) => {
        const entry = draft.summaries[key];
        if (entry === undefined) return draft;
        draft.summaries[key] = { ...entry, stale: true };
        return draft;
      });
    },
    /** Write a summary for one bucket; `count` is how many rows it was built from. */
    setSummary(key, text, count) {
      return commit((draft) => {
        const body = typeof text === 'string' ? text.trim() : '';
        if (body === '') delete draft.summaries[key];
        else draft.summaries[key] = { text: body, at: Date.now(), count, stale: false };
        return draft;
      });
    },
    memoryOf(key) {
      return Array.isArray(state.memory[key]) ? state.memory[key] : [];
    },
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      try {
        watcher?.close();
      } catch {
        // already closed
      }
      watcher = null;
      listeners = new Set();
    }
  };
}
