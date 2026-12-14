// Cloudflare KV over Cloudflare's REST API, for code running outside
// Cloudflare (the GitHub Actions refresh job). Same get/put interface as the
// other stores, plus getText/putText for raw strings.
const API = 'https://api.cloudflare.com/client/v4';

export function cloudflareKvStore({ accountId, namespaceId, token, fetchImpl = fetch }) {
  const base = `${API}/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces/${encodeURIComponent(namespaceId)}/values/`;
  const headers = { Authorization: `Bearer ${token}` };

  async function getText(key) {
    const res = await fetchImpl(base + encodeURIComponent(key), { headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`KV read "${key}" failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.text();
  }

  async function putText(key, text) {
    const form = new FormData();
    form.append('value', text);
    form.append('metadata', '{}');
    const res = await fetchImpl(base + encodeURIComponent(key), { method: 'PUT', headers, body: form });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.success === false) {
      throw new Error(`KV write "${key}" failed: HTTP ${res.status} ${JSON.stringify(body?.errors ?? '').slice(0, 300)}`);
    }
  }

  return {
    getText,
    putText,
    async get(key) {
      const t = await getText(key);
      return t == null ? null : JSON.parse(t);
    },
    async put(key, value) {
      await putText(key, JSON.stringify(value));
    },
  };
}

// The free plan allows 1,000 KV writes a day, so skip writes that wouldn't
// change anything. `data` counts as unchanged if only its timestamp moved
// (the separate `meta` record says when news was last checked).
// Keys are sorted so the same content always compares equal, whatever order
// its fields were added in.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const comparable = (key, value) => canonical(key === 'data' && value ? { ...value, updatedAt: null } : value);

export function writeOnlyChanges(store) {
  const seen = new Map();
  const wrapper = {
    writes: [],
    skipped: [],
    async get(key) {
      const value = await store.get(key);
      seen.set(key, comparable(key, value));
      return value;
    },
    async put(key, value) {
      const next = comparable(key, value);
      if (seen.has(key) && seen.get(key) === next) {
        wrapper.skipped.push(key);
        return;
      }
      await store.put(key, value);
      seen.set(key, next);
      wrapper.writes.push(key);
    },
  };
  if (store.getText) wrapper.getText = (key) => store.getText(key);
  return wrapper;
}
