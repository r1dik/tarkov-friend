'use strict';
// The Gunsmith tab in Chrome with tarkov.dev's real guns: the quest drop-down, a passing build for every quest, other parts
// for a slot, the switches, building any gun by hand, and the page at desktop and phone width.
// Usage: node test/browser-gunsmith.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  const shot = async name => { if (process.env.PICKER_SHOTS) { await wait(1200); console.log(`${name}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 72 })); } };
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  const mode = 'pvp-season';
  await post('/api/mode', { mode });
  await post('/api/progress/reset', { confirm: true, mode });
  const { tasks } = await (await fetch(`${base}/api/tasks?mode=${mode}`)).json();
  const quest = n => tasks.find(t => t.name === n);
  await post('/api/progress', { mode, taskId: quest('Gunsmith - AKS-74U').id, status: 'active' });
  const { traders } = await (await fetch(`${base}/api/trades?mode=${mode}`)).json();
  await post('/api/trades/traders', { mode, levels: Object.fromEntries(traders.map(t => [t.id, Math.min(3, t.max)])) });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length && app.maps.length, { timeout: 90000 });
  await page.click('.tabs button[data-tab="gunsmith"]');
  const settled = () => page.waitForFunction(() => gsUi.db && !gsUi.busy && (gsUi.build || document.querySelector('.gs-verdict')), { timeout: 60000 });
  await settled();
  const look = () => page.evaluate(() => ({ quest: $('#gs-quest').selectedOptions[0].textContent, verdict: $('.gs-verdict')?.innerText || '', total: $('.gs-total')?.innerText || '', answerFirst: $('#gs-answer').getBoundingClientRect().bottom <= $('.gs').getBoundingClientRect().top + 1,
    cost: gsUi.build && (() => { const b = Gunsmith.bill(gsUi.build, gsPricedKit(), gsPrice); return [...b.buy.map(gsPrice), gsPricedKit()?.cost ?? 0].filter(v => v < GunPrices.MISSING).reduce((x, y) => x + y, 0); })(), side: $('#gs-side').innerText, rows: document.querySelectorAll('.gs-part').length, build: $('#gs-build').innerText,
    ok: gsUi.build && Gunsmith.check(gsUi.db, gsUi.build, gsReq()).ok }));
  const raw = s => /undefined|NaN|\[object|Infinity|[0-9a-f]{24}|null/.exec(s)?.[0];
  let s = await look();
  check(/AKS-74U/.test(s.quest) && /active/.test(s.quest), `opens on the quest that's active: ${s.quest}`);
  check(s.ok && s.rows > 4, `a build that passes, ${s.rows} parts`);
  console.log('SIDE', JSON.stringify(s.side.slice(0, 900)));
  await shot('GS_QUEST');
  // Every quest there is.
  const ids = await page.$$eval('#gs-quest option', o => o.map(x => x.value).filter(Boolean));
  let pass = 0, now = 0; const text = [], money = v => `₽${Math.round(v).toLocaleString('en-US')}`;
  for (const id of ids) {
    await page.select('#gs-quest', id); await settled();
    const x = await look();
    if (x.ok) pass++; else text.push(`${x.quest}: ${x.verdict}`);
    if (/You can build this now/.test(x.verdict)) now++; else if (!/can't (build this|get every part of this build) yet/.test(x.verdict)) text.push(`${x.quest} says ${x.verdict}`);
    if (!x.total.startsWith(`${money(x.cost)} `)) text.push(`${x.quest} adds up to ${money(x.cost)}, not ${x.total}`);
    if (!x.answerFirst) text.push(`${x.quest}: the answer isn't on top`);
    const r = raw(x.side + x.build + x.quest + x.verdict); if (r) text.push(`${x.quest} shows ${r}`);
  }
  check(pass === ids.length && !text.length, `${pass} of ${ids.length} quests show a passing build, ${now} from what level 3 traders sell${text.length ? `: ${text.slice(0, 5).join('; ')}` : ''}`);
  // Other parts for a slot.
  const pick = async name => { await page.click('#gs-kind-quest'); const id = await page.evaluate(n => gsUi.data.steps.find(s => s.name === n).id, name); await page.select('#gs-quest', id); await settled(); };
  await pick('Gunsmith - MP-133');
  const others = async sel => { await page.click(sel); await page.waitForFunction(() => gsUi.othersDone, { timeout: 60000 }); await wait(200);
    return page.evaluate(() => ({ swap: [...gsUi.others].filter(([, r]) => r.how === 'swap').length, rebuild: [...gsUi.others].filter(([, r]) => r.how === 'rebuild').length, no: [...gsUi.others].filter(([, r]) => r.how === 'no').length,
      wrong: [...gsUi.others].filter(([, r]) => r.build && !Gunsmith.check(gsUi.db, r.build, gsReq()).ok).length, text: $('#gs-picker').innerText })); };
  for (const [n, paths] of [['Gunsmith - MP-133', null], ['Gunsmith - M4A1', null]]) {
    await pick(n);
    for (const p of paths || (await page.$$eval('.gs-part', b => b.map(x => x.dataset.path))).slice(0, 5)) {
      const t = Date.now(), o = await others(`.gs-part[data-path="${p}"]`);
      check(!o.wrong && !raw(o.text), `${n} slot ${p}: ${o.swap} swap in, ${o.rebuild} with other changes, ${o.no} can't, ${Date.now() - t} ms`);
      await page.click('#gs-close');
    }
  }
  await pick('Gunsmith - M4A1');
  // Take one that needs other parts to change, and check it stays when prices are looked up again.
  let took = null;
  for (const p of await page.$$eval('.gs-part', b => b.map(x => x.dataset.path))) {
    const o = await others(`.gs-part[data-path="${p}"]`);
    if (o.rebuild) { await shot('GS_PICK'); took = await page.evaluate(() => { const n = [...gsUi.others].find(([, r]) => r.how === 'rebuild')[0]; document.querySelector(`.gs-opt[data-n="${n}"]`).click(); return n; }); break; }
    await page.click('#gs-close');
  }
  s = await look();
  check(took !== null && s.ok && await page.evaluate(n => Gunsmith.walk(gsUi.build).some(p => p.n === n), took), 'a part that needs others to change goes on with them, and the gun still passes');
  await page.evaluate(() => loadGunsmith()); await wait(1500); await settled();
  check(await page.evaluate(n => Gunsmith.walk(gsUi.build).some(p => p.n === n), took), 'his pick is still on after the prices are looked up again');
  await page.click('#gs-reset'); await settled();
  check(!(await page.$('.gs-unpin')), 'and goes with "Undo my swaps"');
  // The switches.
  const total = () => page.evaluate(() => Gunsmith.bill(gsUi.build, gsPricedKit(), gsPrice));
  await pick('Gunsmith Master - Part 1');
  const only = await total(); await page.click('#gs-now'); await settled(); await wait(300);
  const any = await total();
  check(only.missing > 0 && any.missing === 0, `with level 3 traders ${only.missing} things are out of reach, and unticking it counts everyone's prices`);
  await shot('GS_ALL');
  await page.click('#gs-now'); await settled();
  // The user's report of Dec 30 2026: at his levels the AKS-74U keeps its stock, folded, and a grip he can buy goes straight on.
  const levels = l => post('/api/trades/traders', { mode, levels: Object.fromEntries(traders.map(t => [t.id, l[t.name] || (l.rest ?? 1)])) });
  await levels({ Peacekeeper: 2, Jaeger: 2 }); await wait(1500); await pick('Gunsmith - AKS-74U'); await wait(500);
  s = await look();
  const his = await page.evaluate(() => ({ names: Gunsmith.walk(gsUi.build).map(p => gsItem(p.n).name), missing: Gunsmith.bill(gsUi.build, gsPricedKit(), gsPrice).missing }));
  check(s.ok && his.missing <= 1 && his.names.some(n => /stock/i.test(n)) && !his.names.some(n => /foregrip/i.test(n)), `AKS-74U at low trader levels: ${his.missing} out of reach; ${his.names.slice(1).join(', ')}`);
  check(/3 cells folded/.test(s.side) && /Fold the stock/.test(s.side), 'and it says to fold the stock');
  await page.evaluate(() => { const d = $('.gs-close'); if (d) d.open = true; });
  console.log('HIS', JSON.stringify(s.side.slice(0, 1400)), '| CLOSE', JSON.stringify(await page.evaluate(() => $('.gs-close')?.innerText)));
  const slotPath = re => page.evaluate(src => [...document.querySelectorAll('.gs-part, .gs-empty')].find(b => new RegExp(src, 'i').test(b.innerText.split('\n')[0]))?.dataset.path, re);
  let o = await others(`[data-path="${await slotPath('foregrip')}"]`);
  const kac = await page.evaluate(() => { const b = [...document.querySelectorAll('.gs-opt')].find(x => /KAC vertical/.test(x.innerText)); return b && { on: !b.disabled, text: b.innerText }; });
  check(kac?.on, `the KAC grip can go on: ${kac?.text.replace(/\n/g, ' ')}`);
  await shot('GS_HIS');
  await page.click('#gs-close');
  o = await others(`[data-path="${await slotPath('magazine')}"]`);
  const no = await page.evaluate(() => { const d = $('.gs-no'); if (d) d.open = true; return [...document.querySelectorAll('.gs-no .gs-opt')].map(x => ({ off: x.disabled, why: x.querySelector('.gs-why')?.innerText || '' })); });
  check(no.length && no.every(x => x.off && /the quest needs 60 rounds or more|The quest needs|Doesn't fit|couldn't find|no magazine|would need/.test(x.why)) && !raw(no.map(x => x.why).join()), `${no.length} magazines he can buy say why they fail: ${no[0]?.why}`);
  await shot('GS_HIS_MAG');
  await page.click('#gs-close');
  await levels({ rest: 3 }); await wait(1500); await settled();
  // Any gun by hand.
  await page.click('#gs-kind-gun'); await settled();
  check(await page.evaluate(() => $('#gs-quest-row').hidden && !$('#gs-gun-row').hidden && $('#gs-kind-gun').classList.contains('on') && !!gsUi.choice.gun), 'Build any gun shows the guns in place of the quests');
  await page.click('#gs-kind-quest'); await settled();
  check(await page.evaluate(() => !$('#gs-quest-row').hidden && $('#gs-gun-row').hidden && gsStep()?.name === 'Gunsmith - AKS-74U'), 'and back to the quest he had open');
  await page.click('#gs-kind-gun'); await settled();
  await page.evaluate(() => { gsUi.saved.view = 'list'; gsSave(); gsRender(); }); // as a list here; the picture has a check of its own (browser-gunview.js)
  await page.evaluate(() => { const i = gsUi.db.items.find(x => x.gun && x.short === 'M4A1'); $('#gs-gun').value = i.id; $('#gs-gun').dispatchEvent(new Event('change')); });
  await settled();
  const before = await page.evaluate(() => Gunsmith.stats(gsUi.db, gsUi.build));
  const seen = await page.evaluate(() => { const b = [...document.querySelectorAll('.gs-part')].find(x => /stock/i.test(x.querySelector('small').textContent)); b.click(); return { opts: document.querySelectorAll('.gs-opt').length, text: $('#gs-picker').innerText.slice(0, 500) }; });
  check(seen.opts > 1 && !raw(seen.text), `an M4A1 by hand: ${seen.opts} other stocks from his traders`);
  await shot('GS_FREE');
  await page.evaluate(() => [...document.querySelectorAll('.gs-opt')].find(o => /Recoil/.test(o.innerText) && !o.disabled).click());
  const after = await page.evaluate(() => Gunsmith.stats(gsUi.db, gsUi.build));
  check(after.recoil !== before.recoil, `a new stock changes the numbers: recoil ${before.recoil} to ${after.recoil}`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof gsUi !== 'undefined' && gsUi.db, { timeout: 60000 });
  await page.evaluate(() => { $('#gs-kind-gun').click(); const i = gsUi.db.items.find(x => x.gun && x.short === 'M4A1'); $('#gs-gun').value = i.id; $('#gs-gun').dispatchEvent(new Event('change')); });
  check(await page.evaluate(() => Gunsmith.stats(gsUi.db, gsUi.build).recoil) === after.recoil, 'the gun is as he left it after the page is loaded again');
  // Every gun starts as something whole.
  const guns = await page.evaluate(() => gsUi.db.items.filter(i => i.gun).map(i => { const n = gsUi.db.items.indexOf(i), k = GunPrices.kits(gsUi.db, gsUi.data.offers, gsSwitches(), n)[0]; const f = Gunsmith.fromParts(gsUi.db, n, k?.parts || []); return { n: i.short, gaps: Gunsmith.gaps(gsUi.db, f.build).length, left: f.left.length, clash: Gunsmith.clashes(gsUi.db, f.build).length }; }));
  console.log(`GUNS ${guns.length}, whole as they come ${guns.filter(g => !g.gaps && !g.left && !g.clash).length}: ${guns.filter(g => g.gaps || g.left || g.clash).slice(0, 12).map(g => `${g.n} gaps ${g.gaps} left ${g.left} clash ${g.clash}`).join('; ')}`);
  // Narrow windows.
  await pick('Gunsmith - AKS-74U');
  for (const w of [900, 390]) {
    await page.setViewport({ width: w, height: 900 });
    await page.evaluate(() => document.querySelector('.gs-part').click()); await page.waitForFunction(() => gsUi.othersDone); await wait(400);
    const wide = await page.evaluate(() => [...document.querySelectorAll('#tab-gunsmith *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1; }).slice(0, 4).map(e => `${e.className || e.tagName}`));
    check(!wide.length, `fits ${w} wide ${wide.join(', ')}`);
    if (w === 390) await shot('GS_PHONE');
    await page.evaluate(() => $('#gs-close').click());
  }
  check(!bad.some(b => b.startsWith('page error')), `no page errors ${bad.filter(b => b.startsWith('page error')).join(' | ')}`);
  await browser.close();
  if (bad.length) { console.log(`FAILED ${bad.length}: ${bad.join(' | ')}`); process.exit(1); }
  console.log('GUNSMITH OK');
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
