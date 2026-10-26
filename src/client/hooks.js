// One shared state hook: the whole client talks to `/__as/state` through it, so a
// save in one screen is visible in the others without a second fetch layer.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getState } from './api.js';

/**
 * @param {number} pollMs how often to refresh while the page is open; 0 = never
 * @returns {{state: ?object, error: ?string, loading: boolean, reload: Function}}
 */
export function usePluginState(pollMs = 0) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const next = await getState();
      setState(next);
      setError(null);
    } catch (failure) {
      setError(failure?.message ?? String(failure));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const next = await getState();
        if (!alive) return;
        setState(next);
        setError(null);
      } catch (failure) {
        if (alive) setError(failure?.message ?? String(failure));
      } finally {
        if (alive) setLoading(false);
      }
    };
    tick();
    if (pollMs <= 0) return () => {
      alive = false;
    };
    const timer = setInterval(tick, pollMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [pollMs]);

  return useMemo(() => ({ state, error, loading, reload }), [state, error, loading, reload]);
}

/** Shorthand: the personas and rules of a loaded state, with safe defaults. */
export function pickState(state) {
  const value = state ?? {};
  return {
    assistants: Array.isArray(value.assistants) ? value.assistants : [],
    users: Array.isArray(value.users) ? value.users : [],
    rules: {
      assistants: Array.isArray(value.rules?.assistants) ? value.rules.assistants : [],
      users: Array.isArray(value.rules?.users) ? value.rules.users : []
    },
    defaults: {
      assistant: value.defaults?.assistant ?? null,
      user: value.defaults?.user ?? null
    },
    sessions: value.sessions ?? {},
    memory: value.memory ?? {},
    // Bots and the persona template travel with the state: the rule form needs
    // them before anything can be edited.
    bots: Array.isArray(value.bots?.bots) ? value.bots.bots : [],
    botsAvailable: value.bots?.available === true,
    template: value.template ?? null
  };
}
