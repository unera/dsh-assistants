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
export function createBotDirectory({ resolveService = () => null, resolveNodes = () => null, log = null } = {}) {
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
   * Devices are not chatbots: a phone that speaks is a transport of its own, and
   * a rule that names one phone must be pickable in the interface. So the node
   * roster joins the bot list under `nodes_<id>`, the same id a voice session
   * announces as its `botId`.
   *
   * @returns {Array<{id: string, channel: string, name: string|null, username: null, label: string}>}
   */
  function devices() {
    let nodes = null
    try {
      nodes = typeof resolveNodes === 'function' ? resolveNodes() : null
    } catch {
      return []
    }
    if (nodes === null || nodes === undefined || typeof nodes.devices !== 'function') return []
    let raw = null
    try {
      raw = nodes.devices()
    } catch (error) {
      log?.warn?.(`[dsh-assistants] devices failed: ${error?.message ?? error}`)
      return []
    }
    const out = []
    for (const entry of Array.isArray(raw) ? raw : []) {
      const id = entry?.id
      if (id === undefined || id === null || id === '') continue
      const name = typeof entry.name === 'string' && entry.name !== '' ? entry.name : null
      out.push({
        id: `nodes_${id}`,
        channel: 'nodes',
        name,
        username: null,
        label: `${name ?? `#${id}`} (nodes)`,
      })
    }
    return out
  }

  /**
   * @returns {{available: boolean, bots: Array<{id, channel, name, username, label}>, error?: string}}
   */
  async function list() {
    const im = service();
    const nodeBots = devices();
    if (im === null || im === undefined || typeof im.listBots !== 'function') {
      if (!warned) {
        warned = true;
        log?.warn?.('[dsh-assistants] dshIm is unavailable: the bot list stays empty');
      }
      // Devices still give the interface something to pick, so a host without IM
      // can rule on its phones.
      return nodeBots.length > 0
        ? { available: true, bots: nodeBots, error: 'bots-unavailable' }
        : { available: false, bots: [], error: 'bots-unavailable' };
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
    // Devices go last: an IM bot of the same name stays the first thing seen.
    return { available: true, bots: [...bots, ...nodeBots] };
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
