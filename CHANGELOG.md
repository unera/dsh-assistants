# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Which versions actually reached npm: 0.9.12 and earlier were published. **0.9.14 exists only as a
tarball** — it was built and installed on 13.11.2026 without a commit of its own, and its content
is the same as 0.9.15 apart from the version string.

## [0.9.18] - 2026-12-24

### Changed

- npm metadata and public source: `repository`, `homepage`, `bugs`, `author` and
  `publishConfig.access = public` are declared; the repository moved from private to public so
  the plugin indexes (dshopen.org, awesome-dsh-plugin) can verify the source of the package.

## [0.9.17] - 2026-12-23

### Added

- Sessions created by the `dshcli` plugin (the unix-socket/MCP gateway) now get their own
  transport, `cli`: the plugin announces them with a `dshcli/session-bind` event carrying
  `{sessionId, transport: "cli"}`; `dsh-assistants` remembers that durably, so rules with a
  `transport = cli` condition assign the assistant and virtual user for command-line sessions.
- The rule form offers `cli` among the host transports (`CLI` label in en/ru/zh), and the rule
  validator accepts it instead of reporting an unknown transport.

## [0.9.16] - 2026-12-15

### Fixed

- The message heads are back on DSH 0.2.3: `/api/assistants/diag` answered 400 with
  `cannot get property "root" without inject`, because `probeServices()` read `ctx.root` and
  `ctx.fiber` outside the guard. The client cached `persona = null` and drew an empty header
  slot. The two reads are guarded now, so the assistant and user names with icons return.

## [0.9.15] - 2026-11-17

### Added

- `createPersonaService()` — one service that answers "who answers this session" and "who is
  asking", with the transport a rule names (a bot, a channel, or a device from the node roster).
- The bot directory lists node devices under `nodes_<id>`, the same id a voice session announces
  as its `botId`, so a rule can name one phone.

### Changed

- `bots.list()` reports `available: true` with node devices when the IM service is missing; the
  `bots-unavailable` error is still raised for a directory that has neither.

### Fixed

- The subagent persona resolver (`createSubagentPersonaResolver`, service `subagentPersona`) is
  still registered, and its tests are back under `test/persona-resolver.test.mjs` — they were
  overwritten when the persona service arrived, leaving a registered service with no coverage.

## [0.9.14] - 2026-11-13

### Added

- The rule form offers the nodes transport and its devices, next to the channels.

*This version exists only as `dr-co-dsh-assistants-0.9.14.tgz`: it was never committed.*

## [0.9.13] - 2026-11-13

### Added

- The bot directory can name a device from the `nodes` service, so a rule may point at one phone
  rather than at a chat.

