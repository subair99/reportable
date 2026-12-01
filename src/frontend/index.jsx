import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Lozenge, SectionMessage, Stack, Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { runChecks } from './twgSpike';

const APPEARANCE = { data: 'success', empty: 'moved', error: 'removed' };

const App = () => {
  const [results, setResults] = useState(null);
  const [failure, setFailure] = useState(null);
  const [running, setRunning] = useState(false);

  const run = useCallback(async () => {
    setRunning(true);
    setFailure(null);
    try {
      const context = await view.getContext();
      const ctx = {
        cloudId: context.cloudId,
        accountId: context.accountId,
        issueId: context.extension?.issue?.id,
        issueKey: context.extension?.issue?.key,
        projectId: context.extension?.project?.id,
      };
      const res = await runChecks(ctx);
      setResults(res);
      await invoke('logSpike', { ctx, results: res }); // full detail in `forge logs`
    } catch (e) {
      setFailure(String(e?.message ?? e));
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => { run(); }, [run]);

  const withData = results?.filter((r) => r.status === 'data').length ?? 0;

  return (
    <Stack space="space.200">
      <Heading size="small">Teamwork Graph check</Heading>
      {failure && <SectionMessage appearance="error"><Text>{failure}</Text></SectionMessage>}
      {!results && !failure && <Text>Running checks…</Text>}
      {results && (
        <SectionMessage appearance={withData >= 3 ? 'success' : 'warning'}>
          <Text>
            {withData} of {results.length} queries returned data.{' '}
            {withData >= 3
              ? 'Gate: Teamwork Graph can stay the lead bonus.'
              : 'Gate: consider Rovo Agents as the lead bonus.'}
          </Text>
        </SectionMessage>
      )}
      {results?.map((r) => (
        <Stack key={r.name} space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={APPEARANCE[r.status]}>{r.status}</Lozenge>
            <Text weight="bold">{r.field}</Text>
            <Text>{r.count} items · {r.ms} ms</Text>
          </Inline>
          <Text>{r.purpose}</Text>
          {r.types.length > 0 && <Text>Types: {r.types.join(', ')}</Text>}
          {r.errors[0] && <Text>Error: {r.errors[0]}</Text>}
        </Stack>
      ))}
      <Button onClick={run} isDisabled={running}>{running ? 'Running…' : 'Run again'}</Button>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
