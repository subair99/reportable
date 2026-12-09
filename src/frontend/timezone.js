import { invoke, view } from '@forge/bridge';

const isUtc = (tz) => !tz || ['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT'].includes(tz);

// Tell the backend which time zone this user sees, so Rovo answers match the screen.
// The browser clock comes first: the profile setting is often left at UTC.
export async function rememberTimeZone() {
  try {
    let tz = null;
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* ignore */ }
    if (isUtc(tz)) {
      try {
        const ctxTz = (await view.getContext())?.timezone;
        if (!isUtc(ctxTz)) tz = ctxTz;
      } catch (e) { /* ignore */ }
    }
    if (tz) await invoke('rememberTimeZone', { timeZone: tz });
  } catch (e) { /* not critical */ }
}
