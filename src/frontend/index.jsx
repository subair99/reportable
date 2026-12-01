import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Lozenge, SectionMessage, Stack, Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { describeSchema, runChecks } from './twgSpike';

const APPEARANCE = { data: 'success', hidden: 'inprogress', empty: 'moved', error: 'removed' };

const App = () => {
  const [results, setResults] = useState(null);
  const [schema, setSchema] = useState(null);
  const [failure, setFailure] = useState(null);
  const [running, setRunning] = useState(false);

  const run = useCallback(async () => {
    setRunning(true);
    setFailure(null);
    setSchema(null);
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
      const sch = await describeSchema(res.map((r) => r.field), ['JiraWorkItem']);
      setSchema(sch);
      await invoke('logSpike', { ctx, results: res, schema: sch }); // full detail in `forge logs`
    } catch (e) {
      setFailure(String(e?.message ?? e));
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => { run(); }, [run]);

  const withData = results?.filter((r) => r.status === 'data' || r.status === 'hidden').length ?? 0;

  return (
    <Stack space="space.200">
      <Heading size="small">Teamwork Graph check</Heading>
      {failure && <SectionMessage appearance="error"><Text>{failure}</Text></SectionMessage>}
      {!results && !failure && <Text>Running checks…</Text>}
      {results && (
        <SectionMessage appearance={withData >= 3 ? 'success' : 'information'}>
          <Text>{withData} of {results.length} queries returned results. Empty means the link doesn't exist yet, not that the query failed.</Text>
        </SectionMessage>
      )}
      {results?.map((r) => (
        <Stack key={r.name} space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={APPEARANCE[r.status]}>{r.status}</Lozenge>
            <Text weight="bold">{r.field}</Text>
            <Text>{r.count} items ({r.edges} edges) · {r.ms} ms</Text>
          </Inline>
          <Text>{r.purpose}</Text>
          {r.types.length > 0 && <Text>Types: {r.types.join(', ')}</Text>}
          {r.errors[0] && <Text>Error: {r.errors[0]}</Text>}
        </Stack>
      ))}
      <Heading size="xsmall">Schema</Heading>
      {!schema && results && <Text>Reading schema…</Text>}
      {schema?.map((s) => (
        <Stack key={s.field} space="space.050">
          <Text weight="bold">{s.field}</Text>
          {s.error
            ? <Text>Error: {s.error}</Text>
            : (
              <>
                <Text>Node: {s.nodeType} ({s.nodeKind}){s.args ? ` · args: ${s.args.join(', ')}` : ''}</Text>
                {s.possibleTypes.length > 0 && <Text>Possible types: {s.possibleTypes.join(', ')}</Text>}
                {s.nodeFields.length > 0 && <Text>Fields: {s.nodeFields.slice(0, 15).join(', ')}{s.nodeFields.length > 15 ? ' …' : ''}</Text>}
              </>
            )}
        </Stack>
      ))}
      <Button onClick={run} isDisabled={running}>{running ? 'Running…' : 'Run again'}</Button>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
