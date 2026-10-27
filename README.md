# @dr-co/dsh-assistants

Give every session a **who answers** and a **who is asking**, and keep the memory of
that pair. Host part only: one prompt section, one matching engine, one memory tool,
and an HTTP surface a settings card can drive later.

## What it models

Two independent axes:

- **assistant** — a persona with one block of text about itself;
- **virtual user** — a persona with a prompt, facts about the person, and the access
  mode that session runs under.

Both are resolved independently: their own rules, their own default, their own log
line. A rule never assigns both axes.

The prompt the model sees is one section with four parts, each dropped when empty:

```
# кто ты                                  the assistant's own text
# с кем ты общаешься                       user prompt + facts
# о том, с кем ты общаешься…               memory au:<assistant>:<user>
# дополнительные сведения о тебе…          memory ua:<user>:<assistant>
```

Memory is keyed by the **pair**, never by the bot: the bot is transport. There are
two buckets and only two:

| key | meaning | written by |
| --- | --- | --- |
| `au:<assistant>:<user>` | what this assistant knows about this person | the model, via `memory_save` |
| `ua:<user>:<assistant>` | how this person wants this assistant to answer | the model, via `memory_save` |

Each bucket also has a **summary** — `rau:<assistant>:<user>` for `au:`,
`rua:<user>:<assistant>` for `ua:` — and the prompt prints the summary when it
exists, falling back to the raw rows. A summary records the row count it was built
from, so "stale" is a comparison. `POST /__as/summary` recomputes one through the
host's `llm` service; without that service it answers `503 llm-unavailable` and the
summary can be written by hand in the same field.

Everything about the assistant itself or about the person in general is a persona
field — a human edits it, the model does not.

## Matching

Rules are two ordered lists (assistants, users). A rule is a set of conditions plus
`assign`; every condition present must hold, and a condition the session cannot
answer makes the rule miss. First match wins. A rule with no conditions is the axis
default.

```yaml
users:
  - sender_id: "161161619"        # this person, in any chat
    assign: u-unera
  - bot_id: telegram_fc1c…        # everybody else who writes to this bot
    assign: u-marish
  - assign: u-unera               # the axis default
```

Conditions: `transport` (`web`, `im:telegram`, `im:discord`, `cron`), `bot_id`,
`group_id`, `chat_id`, `sender_id`, `regexp` (over the conversation key).

Identity comes from the session's creator:

| transport | where the identity comes from |
| --- | --- |
| im | `dshIm.describeConversation(sessionId)` |
| cron | the task in the schedule store whose `sessionId` matches |
| web | nothing but "web", until the person chooses in the form |

## Access mode

The mode belongs to the **virtual user**, not to the assistant: rights follow the
person who arrived, not the character who answers. One person arrives, one mode
applies, so there is nothing to reconcile.

## Configuration

```yaml
- id: dsh-assistants
  name: '@dr-co/dsh-assistants'
  config:
    promptLimit: 6000
```

`promptLimit` caps the rendered section; over the cap the tail is dropped and the
loss is logged once. State lives in `$DSH_HOME/storages/dsh-assistants.json`, is
written atomically, watched, and applied without a restart. The package ships
`defaults.json`; it seeds that file once, on the first boot.

## HTTP

```
GET  /__as/state                 personas, rules, defaults, overrides, memory
POST /__as/save                  replace personas / rules / defaults
POST /__as/session               manual override for one session
POST /__as/memory                add a row, or delete one by id
GET/POST /__as/persona_prompt    one target persona id; returns its base prompt and pair memory
GET  /__as/diag[?session=…]      what this plugin thinks, and why
```

## Not here yet

The model-facing `persona_prompt` tool accepts one optional `target` persona id. An empty
id uses the current assistant id. Its result is the complete localized base prompt for
that persona, including both `au:` and `ua:` rows for the current user pair; it never
reads mneme. The parent may append the task section and pass one final prompt to the
ordinary `subagent_fork`; preset switching is intentionally unsupported. On hosts exposing
`ctx.provide`, the plugin also registers `subagentPersona.resolve(targetId, { parent, child })`
for the host subagent composition hook. Older hosts have no such hook and retain inherited
assistant behavior.

The client bundle (composer pickers, names and icons on messages, the admin card)
and the migration from `dsh-agent-profiles` are the next iteration.

## Client half

The browser side is a real client plugin (the same shape `@dr-co/dsh-skills` uses),
not a script injected into `index.html`: `package.json` declares `dsh.client`, the
host loads `lib/client.js` and calls `apply(ctx)`, and every contribution goes
through the public slot registry.

| slot | what it draws |
| --- | --- |
| `settings.section` | the admin page: assistants, users, both rule lists, sessions |
| `conversation.input.left` | the two pickers in the composer row, scoped per session |
| `conversation.chat.node` | the assistant's name and icon above a turn (shadows the official `turn-process` node and renders it inside, unchanged) |

Strings live in `src/client/locales.js` (ru / en / zh); a test compares the key sets
so a translation cannot silently miss a key.

### Build

```sh
npm install          # esbuild only
npm run build        # writes lib/client.js
npm test             # unit tests for the pure helpers + dictionary parity
```

The build is a single esbuild pass plus the `window.__ModuleLoader__` wrapper the
shell expects, so `lib/client.js` is reproducible from `src/client/`.

### Client beacon

At the end of `apply` the bundle posts `{ok, mounted, failed}` to
`POST /__as/client-report`; the host logs it as one line:

```
[dsh-assistants] client mounted=settings.section,sidebar.panellist,main failed=conversation.input.dock: not mounted on this host
```

Browser warnings never reach the server log, and "the page is not there" is exactly
the report that needs a line in the journal rather than a DevTools session.
