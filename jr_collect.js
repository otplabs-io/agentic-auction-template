/* Collect every New This Week lot Jancis Robinson scored 16+ (see CLAUDE.md, Step 6b).

   Run in the signed-in WineBid tab with Claude in Chrome's javascript_tool, on
   any www.winebid.com page. Read-only: it loads the filtered search's list
   pages one at a time (about 34 pages, ~2-4 minutes) and keeps going after the call
   returns. Poll it with:

     [jr.page, jr.total, Object.keys(jr.ids).length, jr.done, jr.stop]

   Finished when jr.done is true and the ID count equals jr.total; then run
   jrSave() to download jr16.json. If jr.stop is set (a refusal, a bot check, a
   changed page), stop there: don't retry around it. Publish with
   `jr_badge.py payload.json --missing` instead.

   No price cap in the search on purpose: the export's Reserve is the opening
   price, so a lot in the deals may already be bid past $150. */
window.jrParse = function (doc) {
  const out = {};
  const idOf = a => ((a.getAttribute('href') || '').match(/\/BuyWine\/Item\/(\d+)/) || [])[1];
  const SEL = 'a[href*="/BuyWine/Item/"]';
  for (const a of doc.querySelectorAll(SEL)) {
    const id = idOf(a);
    if (!id) continue;
    let e = a;   // climb to the largest element that is still about this one lot
    while (e.parentElement &&
           new Set([...e.parentElement.querySelectorAll(SEL)].map(idOf)).size === 1) e = e.parentElement;
    const m = e.textContent.match(/JR\s*(\d\d(?:\.\d)?(?:-\d\d(?:\.\d)?)?\+?)/);
    out[id] = m ? m[1] : (out[id] || '');
  }
  return out;
};
window.jr = { ids: {}, page: 0, total: null, done: false, stop: null };
(async () => {
  for (let p = 1; p <= 80; p++) {
    const u = new URL('/search', location.origin);
    u.searchParams.set('status', 'new');
    u.searchParams.set('ratingCritic', '16_16to');   // critic 16 = Jancis Robinson, min score 16
    u.searchParams.set('adv', '1');
    if (p > 1) u.searchParams.set('page', String(p));
    let r, h;
    try { r = await fetch(u, { credentials: 'same-origin' }); h = await r.text(); }
    catch (e) { jr.stop = 'network error on page ' + p; return; }
    const d = new DOMParser().parseFromString(h, 'text/html');
    const m = d.body.textContent.match(/Jancis Robinson 16\+[^\d]*?New This Week\s*-\s*([\d,]+) wines/);
    if (r.status !== 200 || !m) {
      jr.stop = 'page ' + p + ' status ' + r.status + (m ? '' : ' without the expected header');
      return;
    }
    jr.total = Number(m[1].replace(/,/g, ''));
    Object.assign(jr.ids, jrParse(d));
    jr.page = p;
    if (p >= Math.ceil(jr.total / 25)) { jr.done = true; return; }
    await new Promise(s => setTimeout(s, 2500));
  }
  jr.stop = 'more than 80 pages';
})();
window.jrSave = function () {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ total: jr.total, ids: jr.ids })],
                                        { type: 'application/json' }));
  a.download = 'jr16.json';
  document.body.appendChild(a); a.click(); a.remove();
  return 'saved ' + Object.keys(jr.ids).length;
};
'started';
