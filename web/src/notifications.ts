export type Tag = "BLAZING" | "HOT" | "WATCHING";

const TAG_RANK: Record<Tag, number> = { WATCHING: 0, HOT: 1, BLAZING: 2 };

/**
 * Decides whether a browser notification should fire for `sym` moving from
 * `prevTag` to `nextTag`. Fires only on an upgrade (never a downgrade or a
 * same-tag repeat), and at most once per alertCooldownMin per (sym, tag)
 * pair — tracked in the caller-owned `lastFiredAt` map so this stays a pure,
 * easily unit-testable decision with no hidden module-level state.
 */
export function shouldFireAlert(
  sym: string,
  prevTag: Tag | undefined,
  nextTag: Tag,
  alertCooldownMin: number,
  lastFiredAt: Map<string, number>,
  now: number = Date.now()
): boolean {
  if (nextTag === "WATCHING") return false;
  if (prevTag !== undefined && TAG_RANK[nextTag] <= TAG_RANK[prevTag]) return false;

  const key = `${sym}:${nextTag}`;
  const last = lastFiredAt.get(key);
  if (last != null && now - last < alertCooldownMin * 60_000) return false;

  lastFiredAt.set(key, now);
  return true;
}

export function notify(sym: string, tag: Tag, detail: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  new Notification(`${sym} is ${tag.toLowerCase()}`, { body: detail, tag: `${sym}-${tag}` });
}

export async function requestNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "default") {
    return Notification.requestPermission();
  }
  return Notification.permission;
}
