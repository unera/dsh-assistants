// Who is speaking, in front of the answer.
//
// The chat is rendered by keyed nodes (`conversation.chat.node`). The official
// "turn-process" node is what draws the line under a turn; we shadow it at a lower
// priority, draw our own header in front and hand the official renderer through
// unchanged. That way markdown, tool cards and streaming stay exactly as the host
// made them, and removing this plugin removes our header with it.

import { createElement as h, useEffect, useState } from 'react';
import { getDiag } from './api.js';
import { nodeKey, personaForKind } from './format.js';

export { nodeKey, personaForKind };

/**
 * @param {object} ctx client root context, used to read the slot ledger
 * @returns {?object} the official turn-process component, or null
 */

export function resolveOfficialNode(ctx, key, self) {
  try {
    const entries = ctx?.slots?.entries?.('conversation.chat.node');
    if (!Array.isArray(entries)) return null;
    for (const entry of entries) {
      if (entry === null || typeof entry !== 'object') continue;
      if (nodeKey(entry) !== key) continue;
      if (entry.component === self) continue;
      const kind = typeof entry.component;
      if ((kind === 'function' || kind === 'object') && entry.component !== null) return entry.component;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Build the header component. It takes the official renderer as an argument so the
 * shadowed node can be rendered inside, unchanged.
 */
export function createTurnHead({ official = null, kind = 'assistant' } = {}) {
  return function TurnHead(props) {
    const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : '';
    const [who, setWho] = useState(null);

    useEffect(() => {
      if (sessionId === '') return undefined;
      let alive = true;
      getDiag(sessionId)
        .then((answer) => {
          if (!alive) return;
          const session = answer?.session ?? null;
          setWho(
            session === null
              ? null
              : { assistant: session.assistant ?? null, user: session.user ?? null, transport: session.transport }
          );
        })
        .catch(() => {
          if (alive) setWho(null);
        });
      return () => {
        alive = false;
      };
    }, [sessionId]);

    const persona = personaForKind(who, kind);
    // The user's name sits at the right edge of their own message; the assistant's at
    // the left of its answer. Both carry an icon, and nothing is drawn without a persona.
    const header =
      persona === null
        ? null
        : h(
            'div',
            { className: `da-head da-head--${kind}` },
            h('span', { className: 'da-head__icon' }, persona.icon ?? ''),
            h('span', { className: 'da-head__name' }, persona.name ?? persona.id)
          );

    const body =
      official === null
        ? null
        : typeof official === 'function'
          ? h(official, props)
          : h(official, props);

    if (header === null) return body;
    return h('div', { className: 'da-turn' }, header, body);
  };
}
