import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Lozenge, SectionMessage, Select, Stack, Text,
} from '@forge/react';
import { rememberTimeZone } from './timezone';
import { invoke, router } from '@forge/bridge';

const App = () => {
  useEffect(() => { rememberTimeZone(); }, []);
  const [registry, setRegistry] = useState(undefined);
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [filing, setFiling] = useState(undefined);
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
    (async () => {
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
  }, [call]);

  const load = async () => {
    const res = await call('loadSample', { projectKey: project?.value });
    if (res) {
      setRegistry(res.registry);
      setNotice(null);
    }
  };

  const remove = async () => {
    const res = await call('removeSample');
    if (res) {
      setRegistry(null);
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
        <Text>3. Click "Mark filed" on DORA's initial notification and watch the intermediate report's clock start.</Text>
        <Text>4. Click "Create filing pack": a Confluence page with every verdict, deadline and draft notice, linked to the issue.</Text>
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
