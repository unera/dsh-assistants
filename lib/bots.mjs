// What bots this host actually has configured.
//
// `bot_id` is an internal dsh-im id (`telegram_3037…`), not a token and not a
// platform id, so the interface cannot invent it: the list comes from
// `dshIm.listBots()`, and the channel comes from the same entry. A readable name and
// username come from `dshIm.describeBot()`; there is deliberately no fallback into
// the channel's own files — this plugin does not read another plugin's storage.

/**
 * @param {object} options
 * @param {Function} options.resolveService `() => dshIm | null`, looked up lazily
 * @param {object} [options.log]
 */
export function createBotDirectory({ resolveService = () => null, log = null } = {}) {
  let warned = false;

  function service() {
    try {
      return typeof resolveService === 'function' ? resolveService() : null;
    } catch {
      return null;
    }
  }

  async function describe(im, botId) {
    if (typeof im.describeBot !== 'function') return { name: null, username: null };
    try {
      const answer = await im.describeBot(botId);
      const account = answer?.account ?? answer ?? {};
      return {
        name: typeof account.name === 'string' ? account.name : typeof account.title === 'string' ? account.title : null,
        username: typeof account.username === 'string' ? account.username : null
      };
    } catch {
      // describeBot is optional per channel; the id alone is still a valid row.
      return { name: null, username: null };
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
      const detail = await describe(im, id);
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
