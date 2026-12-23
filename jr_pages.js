/* Fill in Jancis Robinson scores the list page left out (see CLAUDE.md, Step 6b).

   WineBid's list page prints at most six critics per lot, so a heavily reviewed
   wine can match the JR filter with no JR score showing. The lot's own page
   prints them all. Get the IDs from `python3 jr_badge.py payload.json jr16.json
   --need-pages`, put them in window.jrNeed, then run this in the signed-in
   WineBid tab. Poll `[Object.keys(jrp.ids).length, jrp.done, jrp.stop]`; it
   downloads jr_pages.json when done. If jrp.stop is set, leave it: those lots
   simply show "JR ≥16". */
window.jrp = { ids: {}, done: false, stop: null };
(async () => {
  for (const id of window.jrNeed) {
    let r, h;
    try { r = await fetch('/BuyWine/Item/' + id, { credentials: 'same-origin' }); h = await r.text(); }
    catch (e) { jrp.stop = 'network error on ' + id; return; }
    const d = new DOMParser().parseFromString(h, 'text/html');
    if (r.status !== 200 || !h.includes(String(id))) { jrp.stop = id + ' status ' + r.status; return; }
    const c = [...d.querySelectorAll('span.critic')].find(x => x.textContent.trim() === 'JR');
    const m = c && c.parentElement.textContent.match(/JR\s*(\d\d(?:\.\d)?(?:-\d\d(?:\.\d)?)?\+?)/);
    jrp.ids[id] = m ? m[1] : '';
    await new Promise(s => setTimeout(s, 1500));
  }
  jrp.done = true;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(jrp.ids)], { type: 'application/json' }));
  a.download = 'jr_pages.json';
  document.body.appendChild(a); a.click(); a.remove();
})();
'started';
