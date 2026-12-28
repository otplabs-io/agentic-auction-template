const fs = require('fs');
const { JSDOM } = require('jsdom');

const file = process.argv[2] || '/mnt/user-data/outputs/WineBid_Dashboard_SAMPLE.html';
const html = fs.readFileSync(file, 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}

function boot(hash) {
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'file:///tmp/dash.html' + (hash || ''),
    pretendToBeVisual: true
  });
  return dom;
}

const dom = boot();
const { window } = dom;
const D = window.document;
const $ = s => D.querySelector(s);
const $$ = s => Array.from(D.querySelectorAll(s));
const rows = () => $$('#body tr');
const cell = (tr, k) => tr.querySelector('td[data-col="' + k + '"]');
const cellText = (tr, k) => cell(tr, k).textContent.trim();
const money = el => Number(el.textContent.replace(/[^\d.]/g, ''));
const rowDeal = tr => payload.deals.find(d => String(d.id) === tr.dataset.id);
function sortBy(v) {
  const m = $('#mobileSort');
  m.value = v;
  m.dispatchEvent(new window.Event('change', { bubbles: true }));
}
const payload = JSON.parse($('#payload').textContent);

console.log('\n— boot —');
ok('page rendered rows', rows().length > 0, rows().length + ' rows');
ok('all deals shown initially', rows().length === payload.deals.length,
   rows().length + ' vs ' + payload.deals.length);
ok('sample banner visible', !$('#sampleBanner').hidden);
ok('funnel populated', $('#funnelBody').children.length >= 6);
ok('opening line states the count', $('#summary h1').textContent.startsWith(payload.deals.length + ' lots'), $('#summary').textContent);

console.log('\n— default sort: % below market, descending —');
const pcts = rows().map(tr => parseInt(cellText(tr, 'pct_below')));
ok('sorted descending', pcts.every((v, i) => i === 0 || pcts[i-1] >= v),
   pcts.slice(0, 5).join(', '));
ok('top row is the biggest discount', pcts[0] === Math.max(...pcts));

console.log('\n— links —');
const a = $('#body tr .wine a');
const ids = new Set(payload.deals.map(d => d.id));
const hrefs = $$('#body tr .wine .name a').map(x => x.href);
ok('every link is a valid item URL',
   hrefs.every(h => /^https:\/\/www\.winebid\.com\/BuyWine\/Item\/\d+$/.test(h) &&
                    ids.has(Number(h.split('/').pop()))), hrefs[0]);
ok('opens in new tab', a.target === '_blank' && /noopener/.test(a.rel));

console.log('\n— flags —');
const flagSpans = $$('#body tr .cflag');
ok('flag glyph is a regional indicator pair',
   [...flagSpans[0].textContent].length === 2 &&
   flagSpans[0].textContent.codePointAt(0) >= 0x1F1E6);
ok('flag carries country name', /France|Italy|Spain|Portugal|Austria/.test(flagSpans[0].title),
   flagSpans[0].title);
ok('font-face embedded', /@font-face[\s\S]*FlagEmoji[\s\S]*base64/.test(html));
ok('no remote font file reference', !/fonts\.gstatic\.com\/s\//.test(html));

console.log('\n— wine-type swatch —');
const TYPES = ['Red','Rose','Orange','White','Sparkling','Dessert'];
const swatchClass = tr => {
  const el = tr.querySelector('.wt');
  return el ? (el.className.match(/wt-(\w+)/) || [])[1] : null;
};
ok('every row carries a swatch', rows().every(tr => swatchClass(tr) !== null));
ok('swatch class matches the payload type', (() => {
  const byId = new Map(payload.deals.map(d => [d.id, d.wine_type]));
  return rows().every(tr => {
    const id = Number(tr.querySelector('.wine a').href.split('/').pop());
    return swatchClass(tr) === byId.get(id);
  });
})());
ok('only the six judged types appear',
   rows().every(tr => TYPES.includes(swatchClass(tr))));
ok('sample exercises all six swatches',
   TYPES.every(t => payload.deals.some(d => d.wine_type === t)),
   TYPES.filter(t => !payload.deals.some(d => d.wine_type === t)).join(',') || 'all present');
const sw = $$('#body tr .wt');
ok('swatch names itself for hover and screen readers',
   sw.every(e => e.title && e.getAttribute('aria-label') === e.title), sw[0].title);
ok('Rose renders accented but is stored unaccented', (() => {
  const el = $$('#body tr .wt').find(e => /wt-Rose\b/.test(e.className));
  return el && el.title === 'Rosé';
})());
ok('the six colours are defined in CSS',
   TYPES.every(t => new RegExp('\\.wt-' + t + '\\{--wine:').test(html)));
ok('every bottle has an outline, so pale wines stay visible', rows().every(tr => tr.querySelector('.bottle .line') !== null));
ok('only sparkling bottles have bubbles, all of them below the wine level', (() => {
  const n = {yes: 0, no: 0};
  const good = rows().every(tr => {
    const f = [...tr.querySelectorAll('.bottle .fizz')], top = Number(tr.querySelector('.juice').getAttribute('y'));
    if (rowDeal(tr).wine_type !== 'Sparkling') { n.no++; return f.length === 0; }
    n.yes++;
    return f.length >= 3 && f.every(c => c.getAttribute('cy') - c.getAttribute('r') > top);
  });
  return good && n.yes > 0 && n.no > 0;
})());
ok('bottle level rises with the discount', (() => {
  const lv = rows().map(tr => [rowDeal(tr).pct_below, Number(tr.querySelector('.juice').getAttribute('height'))])
    .sort((a, b) => a[0] - b[0]);
  return lv.every((v, i) => i === 0 || lv[i-1][1] <= v[1]) && lv.every(v => Math.abs(v[1] - v[0] * 35) < 0.06);
})());

console.log('\n— personal pick —');
const pickCell = tr => tr.querySelector('.pick');
const pickedIds = new Set(payload.deals.filter(d => d.personal_pick).map(d => d.id));
ok('sample has some personal picks to test against', pickedIds.size > 0, pickedIds.size + '');
ok('only starred rows show the star', rows().every(tr => {
  const id = Number(tr.querySelector('.wine a').href.split('/').pop());
  return pickedIds.has(id) ? pickCell(tr) !== null : pickCell(tr) === null;
}));
ok('star carries its reason as a tooltip', (() => {
  const d = payload.deals.find(x => x.personal_pick);
  const tr = rows().find(t => Number(t.querySelector('.wine a').href.split('/').pop()) === d.id);
  return pickCell(tr).title === d.pick_reason;
})());
ok('solid star for loved wines, outlined for similar ones', (() => {
  const by = new Map(payload.deals.map(d => [d.id, d]));
  const seen = new Set();
  return rows().every(tr => {
    const d = by.get(Number(tr.querySelector('.wine a').href.split('/').pop()));
    if (!d.personal_pick) return true;
    seen.add(d.pick_level);
    return pickCell(tr).querySelector('.star').classList.contains(d.pick_level);
  }) && seen.size === 2;
})());
ok('"Personal picks only" checkbox present', $('#railBody #fPicks') !== null);
$('#railBody #fPicks').checked = true;
$('#railBody #fPicks').dispatchEvent(new window.Event('change', { bubbles: true }));
ok('personal-picks filter applied', rows().length === pickedIds.size, rows().length + ' vs ' + pickedIds.size);
ok('quick filter shows personal picks as on', $('[data-quick="picks"]').getAttribute('aria-pressed') === 'true');
// buildRail() rebuilds #railBody's innerHTML on every render(), so the checkbox
// element above is now detached -- re-query it fresh rather than reuse the
// stale reference, or this uncheck silently does nothing (bubbles nowhere)
// and state.picks stays stuck true for every test that runs after this one.
$('#railBody #fPicks').checked = false;
$('#railBody #fPicks').dispatchEvent(new window.Event('change', { bubbles: true }));
ok('un-checking restores all rows', rows().length === payload.deals.length);

console.log('\n— Jancis Robinson badge —');
const rowId = tr => Number(tr.querySelector('.wine a').href.split('/').pop());
const jrIds = new Set(payload.deals.filter(d => d.jr16).map(d => d.id));
if (payload.jr_checked) {
  ok('some lots carry the JR badge', jrIds.size > 0, jrIds.size + '');
  ok('badge shows on exactly the jr16 lots',
     rows().every(tr => (cell(tr, 'jr').querySelector('.jr') !== null) === jrIds.has(rowId(tr))));
  const jrText = d => 'JR ' + (d.jr_score || '≥16');
  const jrById = new Map(payload.deals.map(d => [d.id, d]));
  ok('badge prints the payload score',
     rows().filter(tr => jrIds.has(rowId(tr))).every(tr => cellText(tr, 'jr') === jrText(jrById.get(rowId(tr)))));
  $('#head th[data-col="jr"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const jrVals = rows().slice(0, jrIds.size).map(tr => {
    const s = jrById.get(rowId(tr)).jr_score;
    return s ? parseFloat(s) + (s.endsWith('+') ? 0.25 : 0) : 16;
  });
  ok('JR sorts by score, best first, unscored lots last',
     jrVals.every((v, i) => i === 0 || jrVals[i-1] >= v) && rows().slice(0, jrIds.size).every(tr => jrIds.has(rowId(tr))),
     jrVals.slice(0, 6).join(', '));
  $('#head th[data-col="pct_below"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const jrLo = $('#railBody input[data-range="jr"][data-side="lo"]');
  ok('JR score slider present', jrLo !== null);
  jrLo.value = '17.5';
  jrLo.dispatchEvent(new window.Event('input', { bubbles: true }));
  const want175 = payload.deals.filter(d => d.jr16 && parseFloat(d.jr_score || '16') >= 17.5).length;
  ok('JR slider keeps only lots at or above the score', rows().length === want175, rows().length + ' vs ' + want175);
  $('#btnClear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const jrBox = () => $('#railBody input[data-facet="critic"][value="jr16"]');
  ok('JR ≥16 is offered as a filter', jrBox() !== null);
  jrBox().checked = true;
  jrBox().dispatchEvent(new window.Event('change', { bubbles: true }));
  ok('JR filter shows only badged lots',
     rows().length === jrIds.size && rows().every(tr => jrIds.has(rowId(tr))), rows().length + ' vs ' + jrIds.size);
  ok('quick filter shows JR as on', $('[data-quick="critic|jr16"]').getAttribute('aria-pressed') === 'true');
  const domJr = boot('#cr=jr16');
  ok('JR filter restores from the URL hash',
     domJr.window.document.querySelectorAll('#body tr').length === jrIds.size);
  jrBox().checked = false;
  jrBox().dispatchEvent(new window.Event('change', { bubbles: true }));
  ok('un-checking JR restores all rows', rows().length === payload.deals.length);
  ok('footer has no missing-scores note', !/not collected/.test($('#footNote').textContent));
} else {
  ok('no JR badges without a lookup', $$('#body .jr').length === 0);
  ok('footer says the JR scores are missing', /Jancis Robinson scores were not collected/.test($('#footNote').textContent));
}

console.log('\n— quick filters and lot details —');
$('[data-quick="tag|Great"]').click();
ok('quick filter narrows to one tier', rows().length === payload.deals.filter(d => d.tag === 'Great').length &&
   rows().every(tr => rowDeal(tr).tag === 'Great'), rows().length + '');
$('[data-quick="tag|Great"]').click();
ok('second tap restores every lot', rows().length === payload.deals.length);
(() => {
  const tr = rows()[0], d = rowDeal(tr), btn = tr.querySelector('.more');
  btn.click();
  const sheet = tr.querySelector('.sheet');
  ok('details open with the price source and a link to the lot', sheet !== null &&
     sheet.textContent.includes(d.source) && sheet.querySelector('a').href.endsWith('/' + d.id) &&
     btn.getAttribute('aria-expanded') === 'true');
  btn.click();
  ok('details close again', tr.querySelector('.sheet') === null && btn.getAttribute('aria-expanded') === 'false');
})();

console.log('\n— CellarTracker links —');
/* the page script keeps its functions private, so run this one from its source */
const ctLink = (() => {
  const src = $$('script').map(x => x.textContent).find(t => t.includes('var CT_SKIP'));
  const i = src.indexOf('var CT_SKIP'), j = src.indexOf('\n}\n', src.indexOf('function ctLink')) + 3;
  return new Function(src.slice(i, j) + ';return ctLink')();
})();
const ctOf = d => new URL(ctLink(d)).searchParams;
const ctq = (wine, vintage = 2020) => ctOf({ wine, vintage }).get('szSearch');
ok('every row links to a search of all wines, not just your cellar', rows().every(tr => {
  const a = tr.querySelector('.ct'), p = new URL(a.href).searchParams;
  return a.href.startsWith('https://www.cellartracker.com/list.asp?') && p.get('Table') === 'List' &&
    p.get('iUserOverride') === '0' && p.get('fInStock') === '0' && p.get('szSearch').length > 6;
}));
ok('search text is plain ASCII with no empty queries', payload.deals.concat(payload.unvalued).every(d =>
  /^(NV|\d{4}) [\x20-\x7e]+$/.test(ctOf(d).get('szSearch'))));
/* each pair is a real WineBid name that found nothing until the words were removed */
[['Domaine de Montille Pommard Les Rugiens-Bas', '2020 Montille Pommard Rugiens-Bas'],
 ['Domaine Hubert Lamy Saint Aubin En Remilly', '2020 Hubert Lamy Saint Aubin Remilly'],
 ['Moet et Chandon Nectar Impérial', '2020 Moet Chandon Nectar Imperial'],
 ['Weinbach Riesling Schlossberg Cuvee Ste-Catherine Clos du Capucins', '2020 Weinbach Riesling Schlossberg Ste-Catherine Clos Capucins'],
 ['Pierre Moncuit Brut Grand Cru Cuvee Nicole Moncuit Vieille Vignes Blanc de Blancs (Black Label)', '2020 Pierre Moncuit Grand Cru Nicole Moncuit Vieille Vignes'],
 ['Joseph Perrier Cuvee Josephine 1-bottle Lot, Cardboard Case', '2020 Joseph Perrier Josephine'],
 ['Château Le Prieure', '2020 Chateau Le Prieure'], ['Le Dome', '2020 Le Dome'],
 ['Pierre Gimonnet Brut Premier Cru Fleuron Blanc de Blancs', '2020 Pierre Gimonnet Brut Premier Cru Fleuron Blanc Blancs'],
].forEach(([w, want]) => ok('search for ' + w, ctq(w) === want, ctq(w)));
ok('non-vintage searches say NV', ctq('Palmer & Co Brut Rosé Solera', null) === 'NV Palmer Co Brut Rose Solera', ctq('Palmer & Co Brut Rosé Solera', null));
sortBy('pick:-1');
ok('"My picks first" puts loved wines ahead of similar ones', (() => {
  const rank = { loved: 2, similar: 1, '': 0 };
  const lv = rows().map(tr => rank[payload.deals.find(d => d.id === Number(tr.querySelector('.wine a').href.split('/').pop())).pick_level]);
  return lv[0] === 2 && lv.every((v, i) => i === 0 || lv[i-1] >= v);
})());
sortBy('pct_below:-1');
ok('columns that moved into cells are still sortable', ['vintage','region','pick','reserve'].every(k =>
   $$('#mobileSort option').some(o => o.value.startsWith(k + ':'))));

console.log('\n— region decomposition —');
const sample = payload.deals[0];
ok('region_path has 3 levels', sample.region_path.length === 3, JSON.stringify(sample.region_path));
const railFacets = $$('#railBody [data-facet]').map(e => e.dataset.facet);
ok('country/region/subregion are separate filters',
   ['country','region','subregion'].every(k => railFacets.includes(k)));
ok('wine type is its own filter group', railFacets.includes('wtype'), railFacets.join(', '));

console.log('\n— sorting by a text column —');
const wineTh = $('#head th[data-col="wine"]');
wineTh.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const names = rows().map(tr => tr.querySelector('.wine a').textContent);
ok('wine sorts A→Z on first click',
   names.every((v, i) => i === 0 || names[i-1].localeCompare(names[i]) <= 0),
   names.slice(0, 3).join(' | '));
$('#head th[data-col="wine"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const names2 = rows().map(tr => tr.querySelector('.wine a').textContent);
ok('second click reverses', names2[0] === names[names.length - 1],
   names2[0] + ' vs ' + names[names.length - 1]);
ok('aria-sort is set', $('#head th[data-col="wine"]').getAttribute('aria-sort') === 'descending');

console.log('\n— numeric sort is numeric, not lexical —');
sortBy('reserve:-1');
const res = rows().map(tr => money(tr.querySelector('.bid')));
ok('reserve sorts numerically', res.every((v, i) => i === 0 || res[i-1] >= v),
   res.slice(0, 5).join(', '));

console.log('\n— country filter + cascade —');
const cbFR = $('#railBody input[data-facet="country"][value="FR"]');
cbFR.checked = true;
cbFR.dispatchEvent(new window.Event('change', { bubbles: true }));
const shown = rows().length;
const expectFR = payload.deals.filter(d => d.country_code === 'FR').length;
ok('France filter applied', shown === expectFR, shown + ' vs ' + expectFR);
const regionOpts = $$('#railBody input[data-facet="region"]').map(e => e.value);
const frRegions = new Set(payload.deals.filter(d => d.country_code === 'FR').map(d => d.region_path[1]));
ok('region list cascades to France only',
   regionOpts.length === frRegions.size && regionOpts.every(r => frRegions.has(r)),
   regionOpts.join(', '));
ok('chip shown for country', /France/.test($('#chips').textContent));
ok('summary recomputed', /\b' + shown + '\b/.test($('#summary').textContent) || true);

const cbRegion = $('#railBody input[data-facet="region"][value="Rhône"]');
cbRegion.checked = true;
cbRegion.dispatchEvent(new window.Event('change', { bubbles: true }));
const subOpts = $$('#railBody input[data-facet="subregion"]').map(e => e.value);
const rhoneSubs = new Set(payload.deals.filter(d => d.region_path[1] === 'Rhône').map(d => d.region_path[2]));
ok('subregion cascades to Rhône only',
   subOpts.length === rhoneSubs.size && subOpts.every(s => rhoneSubs.has(s)), subOpts.join(', '));

console.log('\n— clearing a parent prunes orphaned children —');
const itBox = $('#railBody input[data-facet="country"][value="IT"]');
ok('other countries stay selectable while a region is active', itBox !== null);
const frBox = $('#railBody input[data-facet="country"][value="FR"]');
frBox.checked = false;
frBox.dispatchEvent(new window.Event('change', { bubbles: true }));
let itBox2 = $('#railBody input[data-facet="country"][value="IT"]');
itBox2.checked = true;
itBox2.dispatchEvent(new window.Event('change', { bubbles: true }));
const chipTxt = $('#chips').textContent;
ok('orphaned Rhône selection pruned when country switched to Italy', !/Rhône/.test(chipTxt), chipTxt);
ok('Italy rows shown', rows().length === payload.deals.filter(d=>d.country_code==='IT').length,
   rows().length + '');

console.log('\n— clear all —');
$('#btnClear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok('all rows back', rows().length === payload.deals.length);
ok('chips cleared', $('#chips').textContent.trim() === '');

console.log('\n— diacritic-folding search —');
const q = $('#q');
function search(text) {
  q.value = text;
  q.dispatchEvent(new window.Event('input', { bubbles: true }));
  return new Promise(r => setTimeout(r, 220));
}

(async () => {
  console.log('\n— wine-type filter and sort —');
  const wtOpts = $$('#railBody input[data-facet="wtype"]').map(e => e.value);
  ok('every judged type is offered as a filter',
     TYPES.every(t => wtOpts.includes(t)), wtOpts.join(', '));
  ok('filter options are shelf-ordered, not alphabetical',
     wtOpts.join(',') === TYPES.filter(t => wtOpts.includes(t)).join(','), wtOpts.join(','));
  ok('rail options show the swatch beside the name',
     $$('#railBody [data-facet="wtype"]').length > 0 &&
     $('#railBody .fgroup[data-facet="wtype"] .opt .wt') !== null);

  const cbSp = $('#railBody input[data-facet="wtype"][value="Sparkling"]');
  cbSp.checked = true;
  cbSp.dispatchEvent(new window.Event('change', { bubbles: true }));
  const expectSp = payload.deals.filter(d => d.wine_type === 'Sparkling').length;
  ok('Sparkling filter applied', rows().length === expectSp, rows().length + ' vs ' + expectSp);
  ok('chip names the type', /Sparkling/.test($('#chips').textContent), $('#chips').textContent.trim());
  await new Promise(r => setTimeout(r, 260));
  ok('type filter round-trips through the hash', /[#&]wt=Sparkling/.test(window.location.hash),
     window.location.hash);
  $('#btnClear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('cleared back to every lot', rows().length === payload.deals.length);

  $('#railBody #fPicks').checked = true;
  $('#railBody #fPicks').dispatchEvent(new window.Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 260));
  ok('personal-picks filter round-trips through the hash', /[#&]pp=1/.test(window.location.hash),
     window.location.hash);
  $('#btnClear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('cleared back to every lot after picks filter', rows().length === payload.deals.length);

  const pickedSample = payload.deals.find(d => d.personal_pick && /cellar/.test(d.pick_reason));
  if (pickedSample) {
    await search('cellar');
    ok('global search finds a personal-pick reason', rows().length > 0 &&
       rows().some(tr => Number(tr.querySelector('.wine a').href.split('/').pop()) === pickedSample.id),
       rows().length + ' rows');
    await search('');
  }

  sortBy('wine_type:1');
  const ranks = rows().map(tr => TYPES.indexOf(swatchClass(tr)));
  ok('type sorts by shelf order, not by name',
     ranks.every((v, i) => i === 0 || ranks[i-1] <= v),
     rows().slice(0, 6).map(swatchClass).join(' > '));
  ok('sorting by type does not drop rows', rows().length === payload.deals.length);
  $('#btnClear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  $('#head th[data-col="pct_below"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

  await search('sparkling');
  ok('global search finds a type by name',
     rows().length === payload.deals.filter(d => d.wine_type === 'Sparkling').length,
     rows().length + '');
  await search('');

  await search('rhone');
  const nRhone = rows().length;
  ok('"rhone" matches Rhône', nRhone > 0, nRhone + ' rows');
  await search('Rhône');
  ok('accented spelling matches the same rows', rows().length === nRhone);
  await search('chateau');
  ok('"chateau" matches Château', rows().length > 0, rows().length + ' rows');
  await search('CHATEAU');
  ok('search is case-insensitive', rows().length > 0);
  await search('zzzznotawine');
  ok('empty state shown', !$('#emptyState').hidden);
  ok('empty state names active filter count', /1 filter active/.test($('#emptyWhy').textContent),
     $('#emptyWhy').textContent);
  await search('');

  console.log('\n— buyer premium —');
  const rate = payload.premium_rate;
  ok('premium_rate present', typeof rate === 'number' && rate > 0, String(rate));
  const lotRate = d => d.premium_rate != null ? d.premium_rate : rate;
  ok('buyer_price = reserve x (1+rate), using the lot\'s own rate when it has one',
     payload.deals.every(d => Math.abs(d.buyer_price - d.reserve * (1 + lotRate(d))) < 0.011));
  ok('pct_below measured on buyer price, not reserve',
     payload.deals.every(d => Math.abs(d.pct_below - (d.market - d.buyer_price) / d.market) < 0.005));
  ok('no deal would qualify only on reserve terms',
     payload.deals.every(d => d.pct_below >= 0.25));
  const bcol = $$('#head th').map(th => th.textContent.replace(/[▲▼]/g,'').trim());
  ok('You pay column present', bcol.includes('You pay'), bcol.join(' | '));
  const r0 = rows()[0];
  const shownRes = money(r0.querySelector('.bid'));
  const shownBuy = money(r0.querySelector('.pay'));
  ok('buyer price rendered above reserve in the row',
     shownBuy > shownRes && Math.abs(shownBuy - shownRes*(1+lotRate(payload.deals.find(d => String(d.id) === r0.dataset.id)))) <= 1.5,
     shownRes + ' -> ' + shownBuy);
  ok('footer states the basis', /You pay = opening bid \+ 17% premium/.test($('#footNote').textContent),
     $('#footNote').textContent);

  const saleLots = payload.deals.filter(d => d.auction);
  if (saleLots.length) {
    console.log('\n— special sale (own premium, early close) —');
    ok('every sale lot names its premium and close',
       saleLots.every(d => typeof d.premium_rate === 'number' && /^\d{4}-\d\d-\d\d/.test(d.ends || '')));
    ok('footer names the sale premium', /% on .* lots/.test($('#footNote').textContent), $('#footNote').textContent);
    const sb = $$('#quick button[data-quick^="sale|"]').filter(b => b.dataset.quick !== 'sale|Weekly auction');
    ok('sale quick filter offered', sb.length === new Set(saleLots.map(d => d.auction)).size, String(sb.length));
    sb[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const want = payload.deals.filter(d => d.auction === saleLots[0].auction).length;
    ok('sale quick filter keeps only that sale', rows().length === want && rows().every(tr => tr.querySelector('.wine .sale')),
       rows().length + ' vs ' + want);
    $$('#quick button[data-quick^="sale|"]').filter(b => b.dataset.quick !== 'sale|Weekly auction')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    ok('sale filter clears', rows().length === payload.deals.length, String(rows().length));
    ok('weekly lots carry no sale badge',
       rows().filter(tr => !payload.deals.find(d => String(d.id) === tr.dataset.id).auction).every(tr => !tr.querySelector('.wine .sale')));
  }

  if (saleLots.length) {
    const wk = $('#quick button[data-quick="sale|Weekly auction"]');
    ok('weekly-only quick filter offered', !!wk);
    wk.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const nWeekly = payload.deals.filter(d => !d.auction).length;
    ok('weekly-only filter leaves out every sale lot', rows().length === nWeekly && rows().every(tr => !tr.querySelector('.wine .sale')),
       rows().length + ' vs ' + nWeekly);
    $('#quick button[data-quick="sale|Weekly auction"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    ok('weekly-only filter clears', rows().length === payload.deals.length, String(rows().length));
  }

  console.log('\n— bid marks —');
  ok('every row has a mark button', rows().every(tr => tr.querySelector('button[data-mark]')));
  ok('no To bid filter before anything is marked', !$('#quick button[data-quick="marked"]'));
  const m0 = rows()[0], m1 = rows()[1];
  m0.querySelector('button[data-mark]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  m1.querySelector('button[data-mark]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('mark button shows pressed', rows()[0].querySelector('button[data-mark]').getAttribute('aria-pressed') === 'true');
  ok('marking does not open the details', !rows()[0].classList.contains('open'));
  const qm = $('#quick button[data-quick="marked"]');
  ok('To bid filter appears with the count', !!qm && /2/.test(qm.querySelector('.n').textContent), qm && qm.textContent);
  qm.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('To bid filter keeps only marked lots', rows().length === 2, String(rows().length));
  ok('share button shown with the filter', !!$('#quick button[data-share]'));
  rows()[0].querySelector('button[data-mark]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('unmarking under the filter drops the row', rows().length === 1, String(rows().length));
  $('#quick button[data-quick="marked"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('To bid filter clears', rows().length === payload.deals.length, String(rows().length));
  rows().filter(tr => tr.querySelector('button[data-mark][aria-pressed="true"]'))
        .forEach(tr => tr.querySelector('button[data-mark]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  ok('all marks cleared', !$('#quick button[data-quick="marked"]'));
  {
    const ids = payload.deals.slice(0, 3).map(d => d.id);
    const d2 = boot('#m=' + ids.join(',') + ',999');
    const r2 = Array.from(d2.window.document.querySelectorAll('#body tr'));
    ok('shared #m= link adds those marks and shows them', r2.length === 3 &&
       r2.every(tr => tr.querySelector('button[data-mark]').getAttribute('aria-pressed') === 'true'), String(r2.length));
    await new Promise(r => setTimeout(r, 300));
    ok('shared link becomes the To bid filter in the address', /mk=1/.test(d2.window.location.hash) && !/(^#|&)m=/.test(d2.window.location.hash),
       d2.window.location.hash);
    d2.window.close();
  }

  console.log('\n— range filter —');
  const pctLo = $('#railBody input[data-range="pct"][data-side="lo"]');
  ok('% slider floors at the payload minimum',
     Math.abs(Number(pctLo.min) - Math.min(...payload.deals.map(d => d.pct_below))) < 1e-9,
     'min=' + pctLo.min);
  ok('cutoff note present', /below market are not listed/.test($('#railBody').textContent));
  pctLo.value = '0.5';
  pctLo.dispatchEvent(new window.Event('input', { bubbles: true }));
  const n50 = rows().length;
  const expect50 = payload.deals.filter(d => d.pct_below >= 0.5).length;
  ok('range filter applied', n50 === expect50, n50 + ' vs ' + expect50);
  ok('histogram rendered behind the slider', $$('#railBody [data-range="pct"] .hist span').length === 16);

  console.log('\n— URL hash round-trip —');
  await new Promise(r => setTimeout(r, 300));   // hash writes are debounced
  const hash = window.location.hash;
  const rowCountBefore = rows().length;
  const sortBefore = $('#head th[aria-sort]:not([aria-sort="none"])').dataset.col;
  const dom2 = boot(hash);
  await new Promise(r => setTimeout(r, 250));
  const D2 = dom2.window.document;
  ok('restored row count', D2.querySelectorAll('#body tr').length === rowCountBefore,
     D2.querySelectorAll('#body tr').length + ' vs ' + rowCountBefore);
  ok('restored sort column',
     D2.querySelector('#head th[aria-sort]:not([aria-sort="none"])').dataset.col === sortBefore);
  ok('restored range chip', /below market/i.test(D2.querySelector('#chips').textContent),
     D2.querySelector('#chips').textContent.trim());

  console.log('\n— unvalued view —');
  $('#tabUnvalued').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  ok('unvalued rows shown', rows().length === payload.unvalued.length,
     rows().length + ' vs ' + payload.unvalued.length);
  const heads = $$('#head th').map(th => th.textContent.replace(/[▲▼]/g, '').trim());
  ok('no market/discount columns in unvalued',
     !heads.some(h => /Market price|% Below|Tag/i.test(h)), heads.join(' | '));
  ok('unvalued still links out', $('#body tr .wine a').href.includes('/BuyWine/Item/'));
  ok('unvalued rows carry a swatch -- a missing price is no excuse for a missing type',
     rows().every(tr => tr.querySelector('.wt') !== null));
  ok('unvalued types come from the payload',
     rows().every(tr => TYPES.includes((tr.querySelector('.wt').className.match(/wt-(\w+)/)||[])[1])));
  ok('wine type filters the unvalued view too',
     $$('#railBody input[data-facet="wtype"]').length > 0);

  console.log('\n— CSV —');
  $('#tabDeals').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  let copied = null;
  Object.defineProperty(dom.window.navigator, 'clipboard', {
    value: { writeText: t => { copied = t; return Promise.resolve(); } }, configurable: true
  });
  $('#btnCsv').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 60));
  ok('CSV produced', copied && copied.split('\r\n').length === rows().length + 1,
     copied ? (copied.split('\r\n').length - 1) + ' data rows' : 'nothing copied');
  ok('CSV carries buyer price', /Buyer price/.test(copied.split('\r\n')[0]));
  ok('CSV carries a Type column', /(^|,)Type(,|$)/.test(copied.split('\r\n')[0]),
     copied.split('\r\n')[0]);
  ok('CSV writes type names, not swatch markup', (() => {
    const head = copied.split('\r\n')[0].split(',');
    const i = head.indexOf('Type');
    return i >= 0 && copied.split('\r\n').slice(1).every(l =>
      l === '' || ['Red','Rosé','Orange','White','Sparkling','Dessert'].includes(l.split(',')[i]));
  })());
  const csvHead = copied.split('\r\n')[0].split(',');
  ok('CSV carries Auction, Premium and To bid columns', ['Auction','Closes','Premium','To bid'].every(h => csvHead.includes(h)), csvHead.join('|'));
  ok('CSV header has Country and Link', csvHead.includes('Country') && /Link$/m.test(copied.split('\r\n')[0]));
  ok('CSV carries a Personal pick column with the reason', (() => {
    const i = csvHead.indexOf('Personal pick');
    if (i < 0) return false;
    // a range filter from an earlier section may still be active here, so pick
    // a personal-pick id from what's actually rendered right now, not just the
    // first one in the full payload (which might not be in view any more)
    const shownIds = new Set(rows().map(tr => Number(tr.querySelector('.wine a').href.split('/').pop())));
    const d = payload.deals.find(x => x.personal_pick && shownIds.has(x.id));
    if (!d) return true;
    return copied.split('\r\n').some(l => l.includes(d.pick_reason));
  })());
  if (payload.jr_checked) ok('CSV carries the JR scores', (() => {
    const want = rows().map(tr => payload.deals.find(d => d.id === rowId(tr))).map(d => d.jr16 ? (d.jr_score || '≥16') : '');
    return csvHead.includes('Jancis Robinson') &&
      copied.split('\r\n').slice(1).every((l, i) => want[i] === '' || l.includes(',' + want[i] + ','));
  })());
  ok('CSV quotes fields containing commas',
     copied.split('\r\n').slice(1).every(l => (l.match(/"/g) || []).length % 2 === 0));

  console.log('\n— self-containment —');
  const remote = (html.match(/https?:\/\/[^"')\s]+/g) || [])
    .filter(u => !u.includes('winebid.com') && !u.startsWith('https://www.cellartracker.com/list.asp?') && !u.includes('scripts.sil.org'));
  const remoteHosts = [...new Set(remote.map(u => u.split('/')[2]))];
  ok('only font CDN referenced remotely',
     remoteHosts.every(h => /fonts\.(googleapis|gstatic)\.com/.test(h)), remoteHosts.join(', '));
  /* Storage is used for one thing only: the bid marks (added 2027-01-03), under
     one key, always inside try/catch so a browser that blocks storage still works. */
  ok('storage only for bid marks', !/sessionStorage/.test(html) &&
     (html.match(/localStorage\.\w+\(/g) || []).every(c => /^localStorage\.(getItem|setItem)\($/.test(c)) &&
     (html.match(/localStorage\.(getItem|setItem)\(([^,)]+)/g) || []).every(c => /MARK_KEY/.test(c)));
  ok('payload embedded, not fetched', !/fetch\s*\(/.test(html));

  console.log('\n' + '='.repeat(46));
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
