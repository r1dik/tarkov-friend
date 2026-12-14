'use strict';
// Diagnostic: tries a few request shapes against tarkov.dev's GraphQL API and prints what comes back.
const URL_ = 'https://api.tarkov.dev/graphql';
const tries = [
  ['typename POST', { method: 'POST', body: { query: '{ __typename }' } }],
  ['maps literal', { method: 'POST', body: { query: '{ maps(lang: en, gameMode: regular) { id name } }' } }],
  ['maps variable', { method: 'POST', body: { query: 'query M($mode: GameMode) { maps(gameMode: $mode, lang: en) { id name } }', variables: { mode: 'regular' } } }],
  ['maps no vars', { method: 'POST', body: { query: '{ maps { id name } }' } }],
  ['maps with UA', { method: 'POST', ua: 'tarkov-friend/0.1', body: { query: '{ maps { id name } }' } }],
  ['maps GET', { method: 'GET', query: '{ maps { id name } }' }],
];
(async () => {
  for (const [name, t] of tries) {
    const headers = { Accept: 'application/json' };
    if (t.ua) headers['User-Agent'] = t.ua;
    let url = URL_, init = { method: t.method, headers };
    if (t.method === 'POST') { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(t.body); }
    else url += `?query=${encodeURIComponent(t.query)}`;
    try {
      const res = await fetch(url, init);
      const text = await res.text();
      console.log(`${name}: ${res.status} ${[...res.headers].filter(([k]) => /server|cf-|content-type/.test(k)).map(h => h.join('=')).join(' ')} :: ${text.replace(/\s+/g, ' ').slice(0, 300)}`);
    } catch (e) { console.log(`${name}: error ${e.message}`); }
  }
})();
