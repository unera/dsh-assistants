# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Which versions actually reached npm: 0.9.12 and earlier were published. **0.9.14 exists only as a
tarball** — it was built and installed on 13.11.2026 without a commit of its own, and its content
is the same as 0.9.15 apart from the version string.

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

