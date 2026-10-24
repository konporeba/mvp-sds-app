// Admin forms post natively and redirect back; the outcome travels as ?notice= or ?error=.

export function withNotice(path: string, message: string, params: Record<string, string> = {}) {
  return `${path}?${new URLSearchParams({ notice: message, ...params }).toString()}`;
}

export function withError(path: string, message: string, params: Record<string, string> = {}) {
  return `${path}?${new URLSearchParams({ error: message, ...params }).toString()}`;
}
