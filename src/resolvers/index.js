import Resolver from '@forge/resolver';

const resolver = new Resolver();

resolver.define('logSpike', ({ payload }) => {
  console.log('[reportable] TWG spike results:\n' + JSON.stringify(payload, null, 2));
  return { logged: true };
});

export const handler = resolver.getDefinitions();
