// Observation URLs may be reused. Bind any short-lived response to its scan,
// keep it out of the model archive and always validate it in the normal reader.
const recent = new Map<string, { until: number; response: Response }>();

export async function primeObservation(
  url: string,
  stamp: string,
  signal: AbortSignal,
) {
  const root = new URL('weather/', document.baseURI);
  if (
    root.origin !== location.origin ||
    !url.startsWith(root.href) ||
    !/^(?:observations|radar|lightning)\/[\w-]+\.json$|^ndbc\.txt$/.test(
      url.slice(root.href.length),
    )
  )
    return;
  const key = url + '#' + stamp;
  if ((recent.get(key)?.until ?? 0) > Date.now()) return;
  const response = await fetch(url, {
    signal,
    mode: 'same-origin',
    redirect: 'error',
    priority: 'low',
    cache: 'no-store',
  });
  if (
    !response.ok ||
    /no-store|no-cache/i.test(response.headers.get('Cache-Control') ?? '')
  )
    return;
  const body = await response.blob();
  if (body.size > 2_000_000 || signal.aborted) return;
  const control = response.headers.get('Cache-Control') ?? '';
  const seconds = /max-age\s*=\s*"?(\d+)/i.exec(control)?.[1];
  if (!seconds && /max-age/i.test(control)) return;
  const date = Date.parse(response.headers.get('Date') ?? '') || Date.now();
  const expires = response.headers.get('Expires');
  const limit = expires ? (Date.parse(expires) - date) / 1000 : 60;
  const age = Math.max(
    Number(response.headers.get('Age') ?? 0),
    (Date.now() - date) / 1000,
  );
  const life = Math.min(60, Number(seconds ?? limit)) - age;
  if (!(life > 0)) return;
  if (recent.size >= 8) recent.delete(recent.keys().next().value!);
  recent.set(key, {
    until: Date.now() + life * 1000,
    response: new Response(body, { headers: response.headers }),
  });
}

export function observation(url: string, stamp: string) {
  const hit = recent.get(url + '#' + stamp);
  return hit && Date.now() < hit.until ? hit.response.clone() : undefined;
}
