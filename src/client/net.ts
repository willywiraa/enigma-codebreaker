// Calls to the game server (src/server/api.ts). On Reddit it's the Devvit
// server; locally it's `npm run dev:api`, reached through Vite's /api proxy.
import type { ErrorResponse, InitResponse, PostedResponse, ResultResponse, SharePreviewResponse, ShareRequest } from '../shared/api';
import type { DayResult } from '../shared/progress';

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => null)) as (T & { type?: string }) | ErrorResponse | null;
  if (!res.ok || !json || json.type === 'error') throw new Error((json as ErrorResponse | null)?.message ?? `The server said ${res.status}.`);
  return json as T;
}

export const api = {
  init: () => call<InitResponse>('/init'),
  result: (result: DayResult) => call<ResultResponse>('/result', { result }),
  coded: (text: string) => call<PostedResponse>('/coded', { text }),
  /** The result exactly as it would be posted, for the player to confirm. Posts nothing. */
  sharePreview: () => call<SharePreviewResponse>('/share/preview', {}),
  /** Posts the result as the player, once they've confirmed it. */
  share: () => call<PostedResponse>('/share', { confirm: true } satisfies ShareRequest),
};

/** The server's opening data, or null when there's no server (plain local play). */
export async function tryInit(): Promise<InitResponse | null> {
  try {
    const init = await api.init();
    return init.type === 'init' ? init : null;
  } catch {
    return null;
  }
}
