# Cron persona-routing blocker

The plugin currently has no host-facing cron registration or delivery extension point.

What exists:

- `lib/identity.mjs` reads `storages/schedule.json` to resolve an existing task to a `cron` session.
- `index.mjs` registers the system-prompt section, model-facing tools, and HTTP routes.
- No `schedule.create`, scheduler callback, session runner, or chat-delivery service is exposed through the plugin mount context.
- The installed schedule package exposes client UI types for the model-facing `schedule_create` tool, not a plugin registration API.

Therefore a four-task cron test cannot honestly be implemented in this plugin without inventing an API. The required minimal host contract is:

```js
ctx.get('schedule').register({
  id,
  title,
  frequency,
  sessionId,
  run: async ({ sessionId, task }) => {
    // invoke the persona-aware subagent with the selected assistant id
    // and deliver the result through the current session/chat
  }
});
```

The contract must also define task removal, callback lifetime, the selected assistant/user ids, and a delivery method (for example `ctx.get('sessions').send(sessionId, text)`). Once that host contract exists, add four registration/invocation/delivery tests for assistant+user, assistant-only, user-only, and neither. The current plugin only supports resolving those combinations for an already-created session; it cannot create or execute scheduled tasks.
