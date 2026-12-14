const FEEDS = {
  codex: {
    url: "https://status.openai.com/feed.rss",
    statusPage: "https://status.openai.com/",
    service: "Codex CLI",
  },
  cursor: {
    url: "https://status.x.ai/feed.xml",
    statusPage: "https://status.x.ai/",
    service: "Grok Build and Cursor CLI",
  },
};
export const STATUS_PROVIDERS = Object.keys(FEEDS);

export function providerStatusPage(provider) {
  return FEEDS[provider]?.statusPage ?? null;
}

const POLL_INTERVAL_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15 * 1000;
const feedCache = new Map();

const ENTITIES = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };

function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== "#") return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : entity;
    const code = name[1].toLowerCase() === "x"
      ? Number.parseInt(name.slice(2), 16)
      : Number(name.slice(1));
    return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : entity;
  });
}

function plainText(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function readItems(xml) {
  // Protect CDATA while locating RSS tags. Both feeds embed HTML in descriptions.
  const cdata = [];
  const markup = xml.trim()
    .replace(/^<\?xml\b[^>]*\?>\s*/, "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, value) => `\u0000${cdata.push(value) - 1}\u0000`);
  const channel = markup.match(/^<rss\b[^>]*>\s*<channel\b[^>]*>([\s\S]*?)<\/channel>\s*<\/rss>$/)?.[1];
  const invalidFeed = new Error("Invalid RSS response.");
  if (!channel?.match(/<title>[^<]+<\/title>/)) throw invalidFeed;
  const items = [...channel.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)];
  if (items.length !== (channel.match(/<\/?item\b[^>]*>/g)?.length ?? 0) / 2) throw invalidFeed;

  function readText(value = "") {
    return decodeEntities(value).replace(/\u0000(\d+)\u0000/g, (_, index) => cdata[index]);
  }

  return items.map(([, item]) => {
    const title = readText(item.match(/<title>([\s\S]*?)<\/title>/)?.[1]).trim();
    const description = readText(item.match(/<description>([\s\S]*?)<\/description>/)?.[1]);
    const publishedAt = Date.parse(item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1] ?? "");
    const categories = [...item.matchAll(/<category>([^<]+)<\/category>/g)]
      .map(([, value]) => value.trim().toLowerCase());
    if (!title || !description || !Number.isFinite(publishedAt)) throw invalidFeed;
    return { title, description, publishedAt, categories };
  });
}

function codexIncident(item) {
  const status = item.description.match(/<b>\s*Status:\s*([^<]+)<\/b>/i);
  if (!status) throw new Error("OpenAI RSS item is missing its incident status.");
  const phase = status[1].trim();
  if (/^(Resolved|Completed|Cancelled|Canceled|Postmortem|Scheduled)$/i.test(phase)) return null;
  if (!/^(Investigating|Identified|Monitoring|In progress|Ongoing|Verifying)$/i.test(phase)) {
    throw new Error(`Unrecognized OpenAI incident status: ${phase}`);
  }

  const [update, components] = item.description.slice(status.index + status[0].length)
    .split(/<b>\s*Affected components\s*<\/b>/i);
  const detail = plainText(update);
  const cliListed = [...(components ?? "").matchAll(/<li>\s*([^<]+)<\/li>/gi)]
    .some(([, component]) => /^CLI(?:\s*\([^)]*\))?$/i.test(plainText(component)));
  const cliInTitle = /^(?:Elevated errors|Errors|Issues|Outage|Degraded performance) (?:in|with|for|on) (?:the )?Codex CLI\b/i;
  const cliInUpdate = /\b(?:Codex CLI (?:is affected|(?:is|users are) experiencing (?:elevated errors|errors|degraded performance|an outage))|we (?:are investigating|have identified) (?:an issue|(?:elevated )?errors) affecting (?:the )?Codex CLI)\b/i;
  if (!cliListed && !cliInTitle.test(item.title) && !cliInUpdate.test(detail)) return null;
  return { phase, detail };
}

function grokIncident(item) {
  if (!item.categories.some((category) => category === "active" || category === "resolved")) {
    throw new Error("xAI RSS item is missing its incident status.");
  }
  if (!item.categories.includes("active") || !/^\[Grok Build and Cursor: CLI\]/i.test(item.title)) return null;

  const updates = item.description.split(/<h4>\s*Updates:\s*<\/h4>/i)[1] ?? "";
  const latest = updates.match(/<h3>([^<]+)<\/h3>\s*<p>([\s\S]*?)<\/p>/i);
  return { phase: latest ? plainText(latest[1]) : "Active", detail: latest ? plainText(latest[2]) : "" };
}

export function activeIncident(provider, xml) {
  const classify = provider === "codex" ? codexIncident : grokIncident;
  let incident = null;
  for (const item of readItems(xml)) {
    const result = classify(item);
    if (result && (!incident || item.publishedAt > incident.publishedAt)) {
      incident = {
        kind: "incident",
        service: FEEDS[provider].service,
        title: item.title,
        publishedAt: item.publishedAt,
        ...result,
      };
    }
  }
  return incident;
}

async function readStatus(provider, cx) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = cx.timer.after(REQUEST_TIMEOUT_MS, () => reject(new Error("Request timed out.")));
  });
  try {
    const request = (async () => {
      const response = await fetch(FEEDS[provider].url);
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return activeIncident(provider, await response.text());
    })();
    return await Promise.race([request, timeout]);
  } finally {
    timer.cancel();
  }
}

export function pollProviderStatus(provider, cx) {
  const state = feedCache.get(provider) ?? { value: null, nextCheck: 0, failures: 0, pending: null };
  feedCache.set(provider, state);
  if (state.pending) return state.pending;
  const startedAt = Date.now();
  if (startedAt < state.nextCheck) return state.value;

  state.pending = readStatus(provider, cx).then(
    (incident) => {
      state.failures = 0;
      state.nextCheck = startedAt + POLL_INTERVAL_MS;
      state.value = incident;
      return state.value;
    },
    (error) => {
      state.failures += 1;
      const checkedAt = Date.now();
      const steps = Math.min(4, state.failures - (error?.status === 429 ? 0 : 1));
      state.nextCheck = checkedAt + Math.min(MAX_RETRY_MS, POLL_INTERVAL_MS * 2 ** steps);
      state.value = {
        kind: "unavailable",
        service: FEEDS[provider].service,
        checkedAt,
        error: String(error?.message ?? error),
      };
      return state.value;
    },
  ).finally(() => { state.pending = null; });
  return state.pending;
}
