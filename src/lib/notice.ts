// Admin forms post natively and redirect back; the outcome travels as ?notice= or ?error=.

function withParams(path: string, params: Record<string, string>) {
  const [pathname, query = ""] = path.split("?");
  const search = new URLSearchParams(query);
  for (const [key, value] of Object.entries(params)) search.set(key, value);
  return `${pathname}?${search.toString()}`;
}

export function withNotice(path: string, message: string, params: Record<string, string> = {}) {
  return withParams(path, { notice: message, ...params });
}

export function withError(path: string, message: string, params: Record<string, string> = {}) {
  return withParams(path, { error: message, ...params });
}
