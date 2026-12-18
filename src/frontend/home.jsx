import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Lozenge, SectionMessage, Select, Stack, Text,
} from '@forge/react';
import { rememberTimeZone } from './timezone';
import { invoke, router } from '@forge/bridge';

const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function left(ms) {
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  const t = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return ms < 0 ? `overdue ${t}` : `${t} left`;
}

const rowId = (i) => `${i.issueId}/${i.obligationId}/${i.stepId}`;

const badge = (ms) => (ms < 0 ? 'removed' : ms <= 86400000 ? 'moved' : 'inprogress');

const Overview = ({ data, nowMs, busy, onFile, onRefresh, confirming, setConfirming }) => {
  if (data === undefined) return <Text>Loading open deadlines…</Text>;
  if (!data) return null;
  const { items, counts } = data;
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Heading size="medium">Open deadlines</Heading>
        <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={onRefresh}>Refresh</Button>
      </Inline>
      {!items.length && <Text>No notification clocks are running.</Text>}
      {items.length > 0 && (
        <SectionMessage appearance={counts.overdue ? 'error' : counts.within24h ? 'warning' : 'information'}
          title={`${counts.overdue} overdue · ${counts.within24h} due within 24 hours · ${counts.total} open across ${counts.incidents} incident${counts.incidents === 1 ? '' : 's'}`}>
          <Text>Most urgent first. Times are in your time zone.</Text>
        </SectionMessage>
      )}
      {items.map((i) => {
        const ms = Date.parse(i.dueAt) - nowMs;
        return (
          <Stack key={`${i.issueId}-${i.obligationId}-${i.stepId}`} space="space.0">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={badge(ms)}>{left(ms)}</Lozenge>
              <Button appearance="link" spacing="compact" onClick={() => router.navigate(`/browse/${i.issueKey}`)}>{i.issueKey}</Button>
              <Text>{`${i.regime}: ${i.label} → ${i.recipient}`}</Text>
            </Inline>
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text size="small">Due {when(i.dueAt)} · Owner: {i.owner} · {i.summary}</Text>
              {confirming !== rowId(i) && (
                <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => setConfirming(rowId(i))}>Mark filed</Button>
              )}
              {confirming === rowId(i) && (
                <Inline space="space.050" alignBlock="center">
                  <Text size="small">Mark as filed?</Text>
                  <Button appearance="primary" spacing="compact" isDisabled={busy} onClick={() => onFile(i)}>Yes, filed</Button>
                  <Button appearance="subtle" spacing="compact" onClick={() => setConfirming(null)}>Cancel</Button>
                </Inline>
              )}
            </Inline>
          </Stack>
        );
      })}
    </Stack>
  );
};

const App = () => {
  useEffect(() => { rememberTimeZone(); }, []);
  const [registry, setRegistry] = useState(undefined);
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [filing, setFiling] = useState(undefined);
  const [ov, setOv] = useState(undefined);
  const [confirming, setConfirming] = useState(null);
  const [lastFiled, setLastFiled] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [space, setSpace] = useState(null);

  const call = useCallback(async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      return await invoke(name, payload);
    } catch (e) {
      setError(String(e?.message ?? e));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const loadOverview = useCallback(async () => {
    const res = await call('overview');
    setOv(res ?? null);
    setNowMs(Date.now());
  }, [call]);

  const fileFromOverview = async (i) => {
    setConfirming(null);
    const res = await call('overviewMarkFiled', { issueId: i.issueId, obligationId: i.obligationId, stepId: i.stepId });
    if (res) { setOv(res); setLastFiled(i); setNotice(null); }
  };

  const undoLast = async () => {
    const i = lastFiled;
    const res = await call('overviewUndoFiled', { issueId: i.issueId, obligationId: i.obligationId, stepId: i.stepId });
    if (res) { setOv(res); setLastFiled(null); setNotice(`Undone: ${i.issueKey} ${i.regime}, ${i.label} is open again.`); }
  };

  useEffect(() => {
    (async () => {
      await loadOverview();
      const s = await call('sampleStatus');
      setRegistry(s?.registry ?? null);
      const p = await call('listProjects');
      const options = (p?.projects ?? []).map((x) => ({
        label: `${x.name} (${x.key})${x.type === 'service_desk' ? ' · service management' : ''}`, value: x.key,
      }));
      setProjects(options);
      setProject(options[0] ?? null);
      const f = await call('filingSettings');
      setFiling(f ?? { spaces: [], current: null });
      const cur = f?.current;
      setSpace(cur ? { label: `${cur.name} (${cur.key})`, value: cur.id } : null);
    })();
  }, [call, loadOverview]);

  const load = async () => {
    const res = await call('loadSample', { projectKey: project?.value });
    if (res) {
      setRegistry(res.registry);
      setNotice(null);
      loadOverview();
    }
  };

  const remove = async () => {
    const res = await call('removeSample');
    if (res) {
      setRegistry(null);
      loadOverview();
      const failed = res.result?.failed ?? [];
      setNotice(failed.length
        ? `Removed ${res.result.removed}. Could not delete: ${failed.map((f) => `${f.key} (${f.error})`).join('; ')}`
        : `Removed ${res.result?.removed ?? 0} sample issues.`);
    }
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Text>
          Every incident starts more clocks than your SLA. Reportable tracks the ones regulators and customers
          hold you to: DORA, Nigeria's NDPA and Cybercrimes Act, GDPR, and contract notice clauses.
        </Text>
      </Stack>

      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage>}

      {lastFiled && (
        <SectionMessage appearance="success" title={`Marked filed: ${lastFiled.issueKey} ${lastFiled.regime}, ${lastFiled.label}`}>
          <Inline space="space.100">
            <Button isDisabled={busy} onClick={undoLast}>Undo</Button>
            <Button appearance="subtle" onClick={() => setLastFiled(null)}>Dismiss</Button>
          </Inline>
        </SectionMessage>
      )}
      <Overview data={ov} nowMs={nowMs} busy={busy} onFile={fileFromOverview} onRefresh={loadOverview}
        confirming={confirming} setConfirming={setConfirming} />

      <Stack space="space.150">
        <Heading size="medium">Sample fintech demo</Heading>
        {registry === undefined && <Text>Checking…</Text>}

        {registry === null && (
          <Stack space="space.150">
            <Text>
              Creates three sample incidents in the space you choose, each with Reportable data already filled in.
              Everything it creates is removed by "Remove sample data".
            </Text>
            <Stack space="space.050">
              <Text>Space for the sample incidents</Text>
              <Select options={projects} value={project} onChange={setProject} isDisabled={busy} />
            </Stack>
            <Inline space="space.100">
              <Button appearance="primary" isDisabled={busy || !project} onClick={load}>
                {busy ? 'Working…' : 'Load sample fintech'}
              </Button>
            </Inline>
          </Stack>
        )}

        {registry && (
          <Stack space="space.150">
            <SectionMessage appearance="success" title={`Sample data loaded in ${registry.projectKey}`}>
              <Text>Open {registry.heroKey} (start here), then in its Reportable panel click Edit and change "Personal data affected" to Yes.</Text>
            </SectionMessage>
            {registry.issues.slice().reverse().map((i) => (
              <Inline key={i.id} space="space.100" alignBlock="center">
                {i.key === registry.heroKey && <Lozenge appearance="new">start here</Lozenge>}
                <Button appearance="link" onClick={() => router.navigate(`/browse/${i.key}`)}>
                  {i.key}
                </Button>
                <Text>{i.summary}</Text>
              </Inline>
            ))}
            <Inline space="space.100">
              <Button isDisabled={busy} onClick={remove}>{busy ? 'Working…' : 'Remove sample data'}</Button>
            </Inline>
          </Stack>
        )}
      </Stack>

      <Stack space="space.150">
        <Heading size="medium">Filing space</Heading>
        <Text>Filing packs are Confluence pages, one per incident. Choose the space they go in.</Text>
        {filing === undefined && <Text>Checking Confluence…</Text>}
        {filing?.error && (
          <SectionMessage appearance="warning"><Text>Could not list Confluence spaces: {filing.error}</Text></SectionMessage>
        )}
        {filing && !filing.error && (
          <Stack space="space.100">
            <Select isDisabled={busy} value={space} onChange={setSpace} placeholder="Choose a Confluence space"
              options={filing.spaces.map((x) => ({ label: `${x.name} (${x.key})`, value: x.id }))} />
            <Inline space="space.100" alignBlock="center">
              <Button appearance="primary" isDisabled={busy || !space || space.value === filing.current?.id}
                onClick={async () => {
                  const chosen = filing.spaces.find((x) => x.id === space.value);
                  const res = await call('setFilingSpace', { space: chosen });
                  if (res) { setFiling({ ...filing, current: res.current }); setNotice(`Filing packs will go in ${chosen.name}.`); }
                }}>
                Save
              </Button>
              {filing.current && <Text size="small">Current: {filing.current.name}</Text>}
            </Inline>
          </Stack>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Try it in 4 steps</Heading>
        <Text>1. Load the sample, then open the "start here" incident.</Text>
        <Text>2. In its Reportable panel, change "Personal data affected" to Yes: two verdicts reopen and new 72-hour clocks start.</Text>
        <Text>3. Click "Mark filed" on DORA's initial notification, confirm, and watch the intermediate report's clock start.</Text>
        <Text>4. Click "Create filing pack": a Confluence page with every verdict, deadline and draft notice, linked to the issue.</Text>
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
