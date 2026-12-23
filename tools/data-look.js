'use strict';
// A look at tarkov.dev's raw files for the questions a check runs into. Run by hand in the trace workflow.
const J = u => fetch(`https://json.tarkov.dev/${u}`).then(r => { if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); }).then(r => r.data ?? r);
const list = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);
const cnt = (a, f) => a.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const log = (...a) => console.log('LOOK', ...a);
(async () => {
  for (const m of ['regular', 'pvp-season', 'pve']) {
    const [raw, en, tr] = await Promise.all([J(`${m}/tasks`), J(`${m}/tasks_en`), J(`${m}/traders`)]);
    const T = list(raw.tasks), name = t => en[t.name] || t.name, trader = id => (tr.traders || tr)[id]?.normalizedName || id;
    log(m, 'top keys', Object.keys(raw).join(','));
    const reqs = T.flatMap(t => (t.otherRequirements || []).map(r => ({ t, r })));
    log(m, 'other requirement types', JSON.stringify(cnt(reqs, x => `${x.r.type} ${x.r.compareMethod} ${x.r.value}`)));
    const bare = T.filter(t => !(t.taskRequirements || []).length);
    log(m, `quests with no earlier quest ${bare.length}; of those with an other requirement ${bare.filter(t => t.otherRequirements?.length).length}; with neither ${bare.filter(t => !t.otherRequirements?.length).map(t => `${name(t)} L${t.minPlayerLevel} ${(t.traderRequirements || []).map(r => `${trader(r.trader)}${r.value}`).join('+')}`).slice(0, 60).join('; ')}`);
    const by = {}; for (const { t, r } of reqs) (by[r.variableId || r.type] ||= []).push(`${name(t)} [${trader(t.trader)}] ${r.compareMethod}${r.value}`);
    log(m, `variables ${Object.keys(by).length}: ${Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, 14).map(([k, v]) => `${k} x${v.length}: ${v.slice(0, 7).join(', ')}`).join(' || ')}`);
    // Does anything in the file set one of these variables?
    const text = JSON.stringify({ ...raw, tasks: T.map(({ otherRequirements, ...t }) => t) });
    log(m, 'variables named anywhere else', Object.keys(by).filter(k => text.includes(k)).length);
    log(m, 'odd', JSON.stringify(reqs.filter(x => x.r.type !== 'globalVariable').slice(0, 4).map(x => [name(x.t), x.r])));
  }
})().catch(e => { console.log('LOOK failed', e.stack); process.exit(1); });
