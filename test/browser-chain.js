'use strict';
// Runs in CI with real Chrome and real tarkov.dev data: the Quests tab's chain view for Therapist shows
// steps, what each quest needs, its rewards, and links that jump to quests of other traders.
// Usage: node test/browser-chain.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico') && !r.url().includes('assets.tarkov.dev')) errors.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  const withRewards = await page.evaluate(() => app.tasks.filter(t => t.rewards && (t.rewards.items.length || t.rewards.standing.length)).length / app.tasks.length);
  console.log(`Quests with rewards: ${Math.round(withRewards * 100)}%`);
  if (withRewards < 0.8) errors.push('most quests have no rewards');
  await page.evaluate(() => document.querySelector('[data-tab="quests"]').click());
  // Night Factory, Lab (Dark) and Ground Zero's tutorial count as Factory, The Lab and Ground Zero in the quest lists.
  await page.waitForFunction(() => document.querySelectorAll('#quest-list .quest').length > 20, { timeout: 15000 });
  const maps = await page.evaluate(() => ({
    options: [...document.querySelectorAll('#quest-map option')].map(o => o.textContent),
    names: [...new Set([...document.querySelectorAll('#quest-list .quest .meta')].map(e => e.textContent))].join(' | '),
    factoryQuests: (() => { const f = app.maps.find(m => m.normalizedName === 'factory'); return f ? app.tasks.filter(t => questMaps(t).some(m => m.id === f.id)).length : -1; })(),
  }));
  console.log(`Quest map filter: ${maps.options.join(', ')}; Factory quests ${maps.factoryQuests}`);
  if (maps.options.some(o => /night|dark|tutorial/i.test(o))) errors.push('the quest map filter still lists a merged map');
  if (/Night Factory|Lab \(Dark\)|Tutorial/i.test(maps.names)) errors.push('a quest card still names a merged map');
  const th = await page.evaluate(() => [...document.querySelectorAll('#quest-trader option')].find(o => /therapist/i.test(o.textContent))?.value);
  await page.select('#quest-trader', th);
  await page.select('#quest-view', 'chain');
  await page.waitForFunction(() => document.querySelectorAll('#quest-list .chain-card').length > 20, { timeout: 15000 });
  const info = await page.evaluate(() => ({
    steps: document.querySelectorAll('#quest-list .chain-step').length,
    cards: document.querySelectorAll('#quest-list .chain-card').length,
    count: document.querySelector('#quest-count').textContent,
    first: document.querySelector('#quest-list .chain-card').innerText.replace(/\s+/g, ' ').slice(0, 300),
    deep: [...document.querySelectorAll('#quest-list .chain-step')].at(-1)?.innerText.replace(/\s+/g, ' ').slice(0, 300),
    others: [...document.querySelectorAll('#quest-list [data-chain-go]')].filter(a => a.nextElementSibling?.classList.contains('muted')).length,
  }));
  console.log(`Therapist: ${info.count}, ${info.steps} steps, ${info.cards} cards, ${info.others} links to other traders`);
  console.log(`First: ${info.first}`);
  console.log(`Last step: ${info.deep}`);
  if (info.steps < 3) errors.push('too few steps');
  if (!/Rewards/.test(info.first) || !/XP/.test(info.first)) errors.push('first card shows no rewards');
  // Marking a quest done there fills in its card.
  const id = await page.evaluate(() => document.querySelector('#quest-list .chain-card').dataset.id);
  await page.evaluate(i => document.querySelector(`#quest-list .chain-card[data-id="${i}"] [data-set="done"]`).click(), id);
  await page.waitForFunction(i => document.querySelector(`#quest-list .chain-card[data-id="${i}"]`)?.classList.contains('done'), { timeout: 15000 }, id);
  // A link to another trader's quest switches the trader.
  if (info.others) {
    const target = await page.evaluate(() => { const a = [...document.querySelectorAll('#quest-list [data-chain-go]')].find(x => x.nextElementSibling?.classList.contains('muted')); a.click(); return a.dataset.chainGo; });
    await page.waitForFunction(i => !!document.querySelector(`#quest-list .chain-card[data-id="${i}"]`), { timeout: 15000 }, target);
    const now = await page.evaluate(() => document.querySelector('#quest-trader').selectedOptions[0].textContent);
    console.log(`Link went to ${now}`);
    if (/therapist/i.test(now)) errors.push('link to another trader did not switch');
  }
  console.log('CHAIN_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  await browser.close();
  if (errors.length) { console.error('Errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('chain ok');
})().catch(e => { console.error(e); process.exit(1); });
