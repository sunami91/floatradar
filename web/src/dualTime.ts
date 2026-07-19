/** "14:02 ET / 19:02 UK" — both zones the CLAUDE.md spec calls for. */
export function formatDualTime(iso: string): string {
  const d = new Date(iso);
  const et = d.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
  const uk = d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
  return `${et} ET / ${uk} UK`;
}

export function formatShortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
}
