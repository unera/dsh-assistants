// What bots this host actually has configured.
//
// `bot_id` is an internal dsh-im id (`telegram_3037…`), not a token and not a
// platform id, so the interface cannot invent it: the list comes from
// `dshIm.listBots()`, and the channel comes from the same entry.

import { readFileSync } from 'node:fs';

/**
 * @param {object} options
 * @param {Function} options.resolveService `() => dshIm | null`, looked up lazily
 * @param {object} [options.log]
 */
/** dsh-im keeps each channel's bots in `$DSH_HOME/integrations/dsh-<channel>/config.json`;
 * that is the channel's own convention, not a path we invent. */
export function channelConfigPath(home, channel) {
  if (typeof home !== 'string' || home === '' || typeof channel !== 'string' || channel === '') return null;
  return `${home}/integrations/dsh-${channel}/config.json`;
}

/**
 * Find a bot's human name in a channel config.
 *
 * The config stores the bot id truncated (`telegram_3037d8760e6c374`), while
 * `listBots()` returns the full one, so a prefix match is the right comparison.
 *
 * @param {object} config parsed `config.json`
 * @param {string} botId full id from `listBots()`
 * @returns {{name: ?string, username: ?string}}
 */
export function nameFromConfig(config, botId) {
  const bots = Array.isArray(config?.bots) ? config.bots : [];
  const wanted = typeof botId === 'string' ? botId : '';
  const entry = bots.find((bot) => {
    const id = typeof bot?.botId === 'string' ? bot.botId : '';
    if (id === '') return false;
    return wanted === id || wanted.startsWith(id);
  });
  if (entry === undefined) return { name: null, username: null };
  return {
    name: typeof entry.name === 'string' && entry.name.trim() !== '' ? entry.name.trim() : null,
    username: typeof entry.username === 'string' && entry.username !== '' ? entry.username : null
  };
}

export function createBotDirectory({ resolveService = () => null, log = null, home = null } = {}) {
  let warned = false;

  function service() {
    try {
      return typeof resolveService === 'function' ? resolveService() : null;
    } catch {
      return null;
    }
  }

  /**
   * @returns {{available: boolean, bots: Array<{id, channel, name, username, label}>, error?: string}}
   */
  async function list() {
    const im = service();
    if (im === null || im === undefined || typeof im.listBots !== 'function') {
      if (!warned) {
        warned = true;
        log?.warn?.('[dsh-assistants] dshIm is unavailable: the bot list stays empty');
      }
      return { available: false, bots: [], error: 'bots-unavailable' };
    }
    let raw;
    try {
      raw = await im.listBots();
    } catch (error) {
      log?.warn?.(`[dsh-assistants] listBots failed: ${error?.message ?? error}`);
      return { available: false, bots: [], error: 'bots-unavailable' };
    }
    const entries = Array.isArray(raw) ? raw : [];
    const bots = [];
    for (const entry of entries) {
      const id = typeof entry === 'string' ? entry : entry?.botId;
      if (typeof id !== 'string' || id === '') continue;
      const channel = typeof entry?.channel === 'string' ? entry.channel : channelOfId(id);
      let detail = await describe(im, id, channel);
      if (detail.name === null || detail.name === undefined) {
        const fromConfig = namesFromChannelConfig(channel, id);
        detail = { ...detail, ...fromConfig };
      }
      bots.push({
        id,
        channel,
        name: detail.name ?? null,
        username: detail.username ?? null,
        label: labelOf(id, channel, detail)
      });
    }
    return { available: true, bots };
  }

  /** Names from the channel config, read at most once per channel per 10 s. */
  const configCache = new Map();
  function namesFromChannelConfig(channel, botId) {
    const path = channelConfigPath(home, channel);
    if (path === null) return { name: null, username: null };
    const now = Date.now();
    const cached = configCache.get(path);
    if (cached !== undefined && now - cached.at < 10_000) return nameFromConfig(cached.config, botId);
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      configCache.set(path, { at: now, config: parsed });
      return nameFromConfig(parsed, botId);
    } catch {
      // No config for this channel, or unreadable: the id alone will do.
      configCache.set(path, { at: now, config: null });
      return { name: null, username: null };
    }
  }

  async function describe(im, botId, channel) {
    if (typeof im.describeBot !== 'function') return {};
    try {
      const answer = await im.describeBot(botId);
      const account = answer?.account ?? answer ?? {};
      return {
        name: typeof account.name === 'string' ? account.name : typeof account.title === 'string' ? account.title : null,
        username: typeof account.username === 'string' ? account.username : null
      };
    } catch {
      // describeBot is optional per channel; fall through to the channel config.
      return namesFromChannelConfig(channel, botId);
    }
  }

  return { list, stop: () => {} };
}

/** `telegram_3037…` → `telegram`; the id carries its channel. */
export function channelOfId(botId) {
  const value = typeof botId === 'string' ? botId : '';
  const cut = value.indexOf('_');
  if (cut <= 0) return '';
  const channel = value.slice(0, cut);
  return /^[a-z][a-z0-9-]*$/.test(channel) ? channel : '';
}

function labelOf(id, channel, detail) {
  const handle = detail.username !== null && detail.username !== undefined ? `@${detail.username}` : '';
  const name = detail.name ?? '';
  if (name !== '' && handle !== '') return `${name} (${handle}, ${channel})`;
  if (name !== '') return `${name} (${channel})`;
  if (handle !== '') return `${handle} (${channel})`;
  return `${id} (${channel})`;
}
