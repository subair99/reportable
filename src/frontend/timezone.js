import { invoke, view } from '@forge/bridge';

// Tell the backend which time zone this user sees, so Rovo answers match the screen.
export async function rememberTimeZone() {
  try {
    let tz = null;
    try { tz = (await view.getContext())?.timezone ?? null; } catch (e) { /* ignore */ }
    if (!tz) tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) await invoke('rememberTimeZone', { timeZone: tz });
  } catch (e) { /* not critical */ }
}
