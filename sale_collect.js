/* Collect the lots of a special WineBid sale (e.g. "WineBid Première") that runs
   inside the weekly export (see CLAUDE.md, "Special sales"). Added 2027-01-03.

   The Excel export does not mark these lots: same sheet, same "Auction Ending
   <Sunday>" header. But they close earlier and charge a higher buyer's premium
   (Première: 25%, closes Wednesday), so the deal math must use their own rate.

   Run in the signed-in WineBid tab with Claude in Chrome's javascript_tool, ON
   THE SALE'S COLLECTION PAGE: the site-wide banner ("WineBid Première: ... ends
   in N days") links to it, e.g. /collection/winebid-premi-re-the-final-f-te.
   Read-only: it presses the page's own "Load More Wines" button until every lot
   is listed, then downloads sale.json:
     {name, collection, ends_text, ends, premium_rate, total, ids}
   Check the returned summary: ids.length must equal total, and premium_rate
   must not be null. If either fails, or a sign-in page or bot check appears,
   stop and publish without the sale split; say so in the report. */
(async () => {
  const idsNow = () => [...new Set([...document.querySelectorAll('a[href*="/BuyWine/Item/"]')]
    .map(a => (a.getAttribute('href').match(/\/BuyWine\/Item\/(\d+)/) || [])[1]).filter(Boolean))];
  const sleep = ms => new Promise(s => setTimeout(s, ms));
  const totalOf = () => { const m = document.body.innerText.match(/(\d+) of (\d+) lots/); return m ? +m[2] : null; };
  for (let k = 0; k < 40 && idsNow().length < (totalOf() || 0); k++) {
    let b;
    for (let w = 0; w < 20 && !(b = [...document.querySelectorAll('button')].find(x => /Load More/i.test(x.textContent))); w++) await sleep(500);
    if (!b) break;
    const before = idsNow().length;
    b.scrollIntoView(); b.click();
    for (let w = 0; w < 30 && idsNow().length === before; w++) await sleep(500);
    await sleep(1000);
  }
  const t = document.body.innerText;
  const rates = [...new Set((t.match(/with (\d+)% premium/g) || []).map(s => +s.match(/\d+/)[0]))];
  const endM = t.match(/Auction Ends\s+\w+,\s+(\w+)\s+(\d+)\w*\s+at\s+([^\n]+)/i);
  let ends = '';
  if (endM) {
    const mon = ['january','february','march','april','may','june','july','august','september','october','november','december']
      .indexOf(endM[1].toLowerCase()) + 1;
    const now = new Date(); let y = now.getFullYear();
    if (mon && mon < now.getMonth() + 1 - 6) y += 1;          // a January close seen in December
    if (mon) ends = y + '-' + String(mon).padStart(2, '0') + '-' + String(+endM[2]).padStart(2, '0');
  }
  const h = [...document.querySelectorAll('h1,h2')].map(e => e.textContent.trim()).find(s => /WineBid/i.test(s)) || '';
  const name = (h.split(':')[0] || 'Special sale').trim();
  window.sale = { name, collection: location.pathname, ends_text: endM ? endM[0] : '', ends,
                  premium_rate: rates.length === 1 ? rates[0] / 100 : null, total: totalOf(), ids: idsNow() };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(window.sale)], { type: 'application/json' }));
  a.download = 'sale.json';
  document.body.appendChild(a); a.click(); a.remove();
})();
'started: poll [sale && sale.ids.length, sale && sale.total, sale && sale.premium_rate, sale && sale.ends]';
