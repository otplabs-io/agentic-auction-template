# Known Limits

Operational constraints discovered while running the weekly WineBid workflow. Read before an Execute run to set expectations on coverage.

## WebSearch session cap

The session's WebSearch tool has a hard cap of **200 calls** (`CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION`). The cap is per-session and **shared with any subagents spawned inside it** — a subagent hits the same "200 of 200" exhaustion immediately, so spawning `wine-valuer` does not buy extra budget.

There is no in-session workaround. Alternate search engines (Bing, DuckDuckGo HTML) are blocked by their own robots.txt via WebFetch, and Wine-Searcher returns 403 to WebFetch. WebFetch itself does **not** share the cap and keeps working once a URL is known.

**Practical effect:** roughly one WebSearch call per uncached unique wine. Observed weeks: 119 unique wines (2026-08-09, finished in one session), 469 (2026-08-24), 502 (2026-08-17, needed chaining). With the cache enabled, only the *delta* costs searches, so this cap should stop binding after the first few weeks.

You can raise the cap for a session by setting the env var before launching.

### Procedure when the cap is hit mid-run

1. Persist everything gathered so far to `valuations.csv` **and** `price_cache.csv` immediately — don't wait for the batch to end.
2. Save checkpoints: `checkpoint-<auction_date>-survivors.csv` (must include `wine_type`), `-valuations.csv` (keyed by `make_key`), `-remaining.json` (still-unpriced entries from the fetch plan).
3. Route never-attempted wines to Unvalued with a note distinguishing **"no reliable price found"** (searched, source insufficient) from **"not yet attempted — search budget exhausted"** (never searched).
4. Build and deliver the dashboard with partial coverage rather than blocking. State exact coverage (X of Y unique wines attempted) and keep the three numbers distinct.
5. Continue automatically in a fresh session via `create_trigger`/`fire_trigger` rather than waiting for the user to ask. The new session gets its own 200-call budget. Its prompt must be fully self-contained and must tell it to read the checkpoints instead of re-screening, resume from `remaining.json` only, never re-search a wine already in `valuations.csv`, repeat this handoff if it hits the cap again, and rebuild + re-deliver the completed dashboard in place of the partial one.

## Checkpoint reuse works even across a full re-screen

On the 2026-08-23 run, Step 1 was redone from scratch rather than trusting the prior checkpoint's survivor list. Re-screening produced 544 survivors / 491 unique keys, and **491/491 matched** the checkpoint's `valuations.csv` by `make_key` — zero new searches needed.

This works because valuations are keyed on **wine identity** (wine/vintage/format), not lot id. Always key that way. The 9 checkpoint rows that matched nothing were exactly the fortified/dessert lots the fixed screen now correctly drops — a useful cross-check that the re-screen and the valuation-era screen agree.

## Dessert/fortified screen misses producer-identified fortified wines

Keyword matching catches wines that name their style ("Taylor-Fladgate LBV", "Ruby Port"). It does **not** catch Vintage/Colheita/single-quinta Port sold under just the shipper's name and a vintage year — "Cockburn 1967", "Warre's 1963", "Quinta do Noval 1970", "Ferreira 1975", "Taylor-Fladgate 2016" — where no style word appears anywhere in the row.

Word-boundary matching on "port" prevents the *false positive* (matching "Portugal") but does nothing for these *true negatives*.

**Useful signal:** for Portugal lots, WineBid's `Region` reads bare `"Portugal"` (no subregion) for fortified Port, versus `"Portugal, Douro"` / `"Portugal, Alentejo"` for dry DOC table wines. Sandeman's dry Quinta do Seixo Douro red correctly showed `Portugal, Douro` at ~$80 retail.

This is a heuristic, not a substitute for recognizing shipper names outright. Full list in CLAUDE.md Step 1. **Real Vinicola** was added 2026-08-18 after "Real Vinicola Quinta do Sibio" 1960/1963 bare-Portugal lots appeared — same pattern, new name, so expect the list to keep growing.

On 2026-08-23 this caught 11 lots that had survived to the deals list; three (Smith Woodhouse, Warre's, Quinta do Noval) had been valued and tagged **Steal** before the miss was caught by user review post-delivery.

**Process fix:** after the keyword pass, print all surviving Portugal lots (and Spain for Sherry/PX, Italy for Marsala/Vin Santo/Recioto) for a producer-identity check before finalizing the funnel.

## test.js failures that are data-shape, not defects

`test.js` is calibrated to `sample_payload.json`'s synthetic values. Four assertions legitimately fail on real data:

1. **Sample banner visible** — real runs have `sample` absent/false, so no banner.
2. **Bare region "Rhône"** — real French regions read "Rhône Valley". This one *crashes* the suite partway through, leaving everything after it unverified.
3. **"Sample exercises all six swatches"** — fails whenever a week has no lots of some type.
4. **"Every judged type is offered as a filter"** — the filter rail is data-driven and correctly omits zero-count types.

Confirmed sound by rebuilding `sample_payload.json` and rerunning: 63/63 pass. On the 2026-08-23 real build, patching a throwaway copy (`s/Rhône/Rhône Valley/g`, never committed) to get past the crash gave **84/88 passing**, with only these four failing.

**Recommended:** when `test.js` crashes on the region-cascade test against real data, patch a throwaway copy and rerun the full suite rather than stopping at the crash — otherwise buyer-premium math, range filters, watchlist, URL hash round-trip, CSV export and self-containment all go unverified.

## price_cache.py didn't recognize the "ltr" format suffix

`norm_format` matched `ml|cl|l|liter|litre` but WineBid's export spells magnums and
imperials as `"1.5ltr"` / `"6.0ltr"`. That suffix hit the digit-only fallback,
silently returning `2` and `6` (round of the bare "1.5"/"6.0") instead of `1500`
and `6000` — corrupting the cache key and the magnum/imperial scaling logic for
every non-standard-size lot. Fixed 2026-08-24 by adding `ltr` to the unit
alternation; the existing 48-test suite in `test_price_cache.py` still passes
(it never exercised this spelling). Re-check this if WineBid ever changes its
format-string convention again.

## Vouvray/Loire "Moelleux" is a dessert style the keyword screen misses

The dessert/fortified keyword list (Sauternes, Barsac, SGN, late-harvest, Vin
Santo, etc.) has no French-Loire-specific sweet-style terms. Domaine Huet's
Vouvray **Moelleux** bottlings — especially "Première Trie" (first selective
botrytis-pass harvest) — are sweet, late-harvest-style dessert wines that read
as ordinary white Vouvray to the Step 1 keyword pass. Caught on 2026-08-24 (5
lots, all Domaine Huet) only via manual review during classification; correctly
re-tagged `Dessert` per Step 2 Rule 5 rather than dropped retroactively.

**Process fix:** add `moelleux`, `liquoreux`, and `(premiere|première) trie` to
the Step 1 dessert keyword list so these get caught at the screen stage instead
of surviving to classification. Coteaux du Layon, Quarts de Chaume, and
Bonnezeaux are already appellation-level dessert AOCs worth adding too, though
none appeared in the 2026-08-24 data.

## Classifier bugs already found and fixed

Documented in CLAUDE.md Step 2. Summary of the takeaway: **proprietor and cru names routinely embed colour-word-looking substrings** (Montrose, Arrosée, "delle Rose"). Always word-bound colour regexes, and re-check red-vs-rose precedence when both fire on one name.

New 2026-08-24: **Bodegas Pinea "Korde"** bottles Blanco, Rosado and Tinto under one cuvée name with no colour word in the export row — genuinely unresolvable from the name. Hedge explicitly rather than defaulting silently.

## Terminology pitfall when reporting progress

"Valued" (got a real market price from any source tier) and "deals" (valued AND ≥25% below market) are different numbers. A valued-but-not-a-deal lot appears in **neither** the `deals` nor `unvalued` arrays — correctly priced but simply not shown in the dashboard UI.

Reporting only deals and unvalued invites reading `deals / (deals + unvalued)` as the coverage rate, which understates valuation coverage and overstates how many wines were never searched. Always state all three: screened survivors → attempted/valued → deals.

## prep_valuation.py's cache-hit path never writes to valuations.csv

`prep_valuation.py` calls `pc.plan()` and writes `fetch_plan.json` from `plan['fetch']` only — the wines that *need* a search. Wines `pc.plan()` resolves as cache hits (already priced from a prior week, still within TTL) are correctly excluded from the fetch plan, but nothing ever writes their cached price into `valuations.csv`. `apply_batch.py` only ever processes wines that appear in a batch results file, so a pure cache hit — one that never gets searched this week because it doesn't need to be — silently never gets a `valuations.csv` row either.

Caught 2026-09-20: 7 unique wines (9 lots, exactly matching the run's reported "7 cache hits") were missing from `valuations.csv` even after `fetch_plan.json` reached 0. `build_payload.py` would have miscounted them as "not yet attempted" despite having a perfectly good cached price sitting in `price_cache.csv`.

**Fix applied this week (should be folded into `prep_valuation.py` itself, not repeated by hand):** for every key in `plan['groups']` that is *not* in `plan['fetch']` (i.e. every cache hit), look up its price/source/source_type in the loaded cache and append a `valuations.csv` row for every lot in that group — same shape `apply_batch.py` writes — right there in `prep_valuation.py`, before `fetch_plan.json` is even written. Until that change lands, re-run the backfill check manually after `fetch_plan.json` hits 0: `set(survivors.id) - set(valuations.id)` should be empty; any leftover ids are cache hits that need this same manual backfill from `price_cache.csv`.

## WebSearch's synthesized answer is non-deterministic -- re-reading it changes the outcome

Caught 2026-09-20 via user report: **Altesino Brunello di Montalcino Montosoli 1997** was marked `insufficient` during the normal valuation pass. The user searched Wine-Searcher directly and got a clean $190 average price on the first try. Re-running the *identical* `site:wine-searcher.com` query in-session reproduced the miss initially, then on a subsequent call returned "average price (ex-tax) of €136" in the synthesized answer text -- the price was there, just not in every call's summary.

WebSearch returns a links list plus an LLM-synthesized prose summary of a subset of results. That summary is not a stable function of the query: identical queries across calls can yield a richer or thinner paragraph, and a price genuinely present in the underlying page can be missing, present, or phrased differently call to call. A valuation pass that reads the summary once and moves on when no price appears will systematically under-report.

**Scale of the problem, measured 2026-09-20:** a random sample of 15 wines already marked `insufficient` was re-searched with the identical query; 2 (13%) came back with a clean, usable price on retry, plus 2 more borderline all-vintage cases. Extrapolated across a full re-check of ~145 wines, 35 (24%) were recovered with a real sourced price. This is not a rounding error -- it moved a week's `deals` count from 95 to 112.

**Process fix -- apply this discipline during Step 3, not just when a user flags a miss:**

1. **Read the full narrative answer, not just the links list.** A price is often stated in prose ("average price of $X", "priced at $X", "listed at $X") even when no individual link's title shows it.
2. **Before marking `insufficient`, ask whether the price you found is actually for the row you're valuing** -- the two most common false matches:
   - A different **tier/cuvée** of the same producer (Riserva vs. base bottling, single-vineyard vs. generic, a named special cuvée vs. the plain wine). Fenocchio's Villero and Riserva-labeled Brunellos are frequent examples this week.
   - A price with no vintage tie ("current listings", "recent vintages", "average across vintages") applied to an old back vintage. Acceptable only for genuinely stable, low-variance basic bottlings (see the `ws_allvintage` convention already in use) -- never for anything Bordeaux-classified-growth-tier or older than ~10 years, where vintage materially moves price.
   - **The auction's own WineBid listing cited back as "the market price."** If a search result's number is exactly `reserve × 1.17` (this auction's own buyer-price formula) or is sourced to winebid.com, it is not independent market data -- discard it. Caught twice this week (E. Guigal Hermitage 2001, Giovanna Ciacci Brunello 2001).
3. **If the first call's summary shows nothing, it is legitimate to re-run the identical query once** before concluding `insufficient` -- this is not wasted budget chasing a coin flip; the underlying page didn't change, but the synthesis sampling did, and this session's data shows a meaningful fraction resolve on retry.
4. Genuinely insufficient stays insufficient. Most `insufficient` calls hold up under this discipline (in the 2026-09-20 sample, ~75-85% did) -- the fix is catching the minority that don't, not second-guessing every call.

This is not yet enforced by any script -- it is judgment applied during the valuation loop, easy to skip under batch-processing pressure. Re-read this section at the start of Step 3 each week rather than assuming last week's diligence carries over.

## Wine-Searcher direct access is CAPTCHA-gated, not just 403 -- and a location-shaped token changes what WebSearch surfaces

Re-confirmed 2026-09-21 while investigating the insufficient-marking problem above. Two things were tested. Note up front: `WebSearch`'s schema is just `query`, `allowed_domains`, `blocked_domains` -- there is no location/region parameter, and the tool's own description states web search "is only available in the US" as a fixed, non-configurable fact. Nothing below runs a search *from* California; it's query-text pattern matching against Wine-Searcher's own URL vocabulary, confirmed by checking the actual tool schema on 2026-09-21 rather than assumed.

1. **Direct access is a real bot-detection challenge, not a soft block.** Navigating to a `wine-searcher.com/find/...` URL in the browser tool returns a Cloudflare "Press & Hold to confirm you are a human" page, not a static 403. `WebFetch` on the same URL returns a hard HTTP 403. Both are explicit bot detection and are not to be worked around (no proxies, no simulating the press-and-hold, no alternate user agents) -- this is a hard boundary, not an engineering puzzle. Practical consequence: Wine-Searcher's *own* live DOM (the per-vintage price table, "Featured offer" merchant card, critic-score badge visible in a real browser) is permanently unreachable by this workflow. That specific gap is what the stage-2 fetch below works around -- not by defeating the block, but by reading the underlying retailer data through a different, unblocked door.

2. **Appending the literal token `usa-ca-y` to the query measurably changes results, not just re-running the query.** Controlled test, same day, same wine (Château Bourgneuf-Vayron 1998, already marked `insufficient` from an earlier pass): `site:wine-searcher.com Chateau Bourgneuf-Vayron 1998` returned nothing but tasting-note sites, no price. `site:wine-searcher.com Chateau Bourgneuf-Vayron 1998 usa-ca-y` returned "The 1998 Château Bourgneuf received a score of 89/100 with an average price of $90" plus a results link showing an actual `.../usa-ca` Wine-Searcher URL in the list -- confirming the token maps to something real and indexed on the site, not a no-op. This is one paired test, not a large-sample study; treat the practice as "worth doing, cheap, empirically justified" rather than "guaranteed to help every time."
   - **Use the raw token `usa-ca-y`, never the spelled-out word "California."** A query with the word "California" in it gets misread by the search synthesis as a question about the wine's origin ("this wine is from Tuscany, not California") and the answer goes sideways -- tested and confirmed unhelpful the same day.
   - This does not mean the returned number is verified to be California-specific pricing -- `WebSearch` is not literally navigating to the localized page, it's a text search that happens to retrieve better results when this token is present. Cite it the same way as any other `ws_vintage`/`ws_allvintage` pull; don't invent a new source_type for it.

## Stage-2 direct retailer fetch: WebFetch works fine on retailers even though Wine-Searcher itself blocks it

The insight that closes most of the remaining gap from the two findings above: the CAPTCHA/403 block is specific to `wine-searcher.com`, not to the web in general, and Wine-Searcher itself is just an aggregator of the same retailers (wine.com, K&L, J.J. Buckley, Saratoga Wine, Total Wine, CellarTracker, etc.) that already turn up constantly in `WebSearch` results. Those retailer sites are not behind any bot wall `WebFetch` has hit. So when stage-1 `WebSearch` synthesis doesn't yield a confident price, the fix isn't to keep re-querying the same black box -- it's to find a specific retailer product page for the exact wine/vintage in the results and `WebFetch` it directly for a hard, deterministic number instead of a probabilistic summary.

Full procedure is in `CLAUDE.md`'s "Establishing a price" section (stage 2). Validated 2026-09-21 on three real cases from that week's still-unvalued list, chosen to cover the success, the graceful near-miss, and the graceful failure:

- **Success:** Domaine Charles Audoin Marsannay Clos de Jeu 2019. Stage 1 only produced a vague "$76 average" with no vintage tie. An unrestricted second search ("Domaine Charles Audoin" Marsannay "Le Clos de Jeu" 2019 price 750ml) surfaced `jjbuckley.com/wine/2019-domaine-charles-audoin-marsannay-clos-de-jeu/...`, an exact vintage/wine/size match. `WebFetch` on that URL returned a clean **$59.94**, vintage and bottle size confirmed on the page itself (the listing was out of stock, which doesn't matter -- the price was still shown).
- **Correctly rejected, not force-fit:** Beni di Batasiolo Barolo 2001. The best retailer candidate found (Saratoga Wine) was for the same producer's *NV* bottling, out of stock, with no price displayed at all. Rejected rather than substituted -- an out-of-stock listing with a real price on it is usable (see above); one with no price field is not, regardless of how close the match otherwise looks.
- **Correctly failed clean:** Alois Kracher Grande Cuvée Trockenbeerenauslese #12 1995. No retailer candidate for this exact bottling number existed at all -- the closest hits were different Kracher bottling numbers (#9, #14) and one foreign-currency auction-house estimate for a mismatched wine. No fetch was attempted; this stays `insufficient` (or falls to Step 4's all-vintage rule if applicable) rather than being propped up with an unrelated number.

Rules for this stage:
- Never target `wine-searcher.com` itself in the fetch (guaranteed 403) or `winebid.com` (this auction's own platform -- citing our own listing back as "market" is circular, same failure mode as the WineBid-citation trap documented above).
- A candidate's *title* must show the exact target vintage before it's worth fetching -- don't fetch a generic NV or "current vintage" product page hoping it happens to match.
- "Out of stock" is fine if a price is still shown; "no price field at all" is not a wine to substitute with a nearby one.
- Record the result as `ws_single_retailer`, name the retailer, and note it was fetched directly -- this is higher-confidence data than a `WebSearch` synthesis, not lower, and the source note should say so.
- Cost: at most one extra `WebSearch` call (the unrestricted retailer-oriented query) plus one or two `WebFetch` calls, only for wines stage 1 misses. `WebFetch` does not count against the 200-call `WebSearch` session cap, so this is close to free reliability.

## Producer-name collisions: a WebSearch synthesis will confidently price the wrong producer

Distinct from the cuvée/tier mismatch trap (same producer, wrong bottling) documented above — this is *different, unrelated producers with confusingly similar names*, common enough in Piedmont that it's worth naming explicitly. Caught across the 2026-09-20 stage-2 pass:

- **"Vietto Barolo Ravera"** (a small, independent producer) → search returned **Vietti**'s (a much larger, more famous, completely unrelated producer) price for their own Ravera cru bottling. One letter apart in the name, same cru name coincidentally, wrong wine entirely.
- **"Ronchi di Giancarlo Rocca Barbaresco Ronchi"** → first search returned **Bruno Rocca**'s unrelated Rabajà bottling (matched on the shared surname "Rocca"); a corrected retry returned **Albino Rocca**'s similarly-named "Ronchi" cru bottling instead (matched on the shared cru name "Ronchi"). Three distinct Rocca-adjacent producers, three different wines, none the target.

Both were caught only because the producer name was re-checked against the search result's actual producer before accepting the price — the wine name / cru name alone was not enough to catch it, since those matched exactly. **Rule:** when a producer name is a common surname, a partial match, or differs by even one letter/word from what the search result actually names, treat it as a miss and re-search with the full producer name in quotes rather than accepting the substitution. This is now folded into `CLAUDE.md`'s extraction-discipline section.

## `build_dashboard.py`'s default output path assumes a different (cloud) environment

Running `python3 build_dashboard.py ../payload.json` with no `-o` flag crashes with `FileNotFoundError: [Errno 2] No such file or directory: '/mnt/user-data/outputs/WineBid_Deals_<date>.html'` on a local checkout — the script's hardcoded default (`toolkit/build_dashboard.py` line ~147) assumes a `/mnt/user-data/outputs/` path that only exists in some cloud sandbox environments. Not fixed at the script level (a local default could just as easily break a cloud session that *does* have that path) — instead, `CLAUDE.md` Step 6 now always passes `-o ../output/WineBid_Deals_<auction_date>.html` explicitly. Caught 2026-09-20 rebuilding the dashboard after the stage-2 valuation pass.

## Personal-pick region matching: a bare region is not a personalization signal for this user

`personal_pick.py`'s first cut matched taste-history region at (country, region) grain -- e.g. "France > Burgundy". Against this user's actual tasting notes, that starred **222 of 327 lots** in the first real run: this user's ratings already skew almost entirely toward the same countries/regions this auction's Step 1 screens to (France/Italy/Spain/Portugal/Austria, heavy Burgundy/Bordeaux/Tuscany/Piedmont), so "you've rated Burgundy highly" is true of nearly everything and personalizes nothing. Fixed by requiring the full (country, region, subregion/appellation) triple to match -- e.g. "France > Burgundy > Meursault", not just "France > Burgundy" -- which dropped the real run to 18 of 327 starred. If this ever needs loosening again, loosen the rating/count thresholds first, not the match grain -- the grain is what was actually broken.

## Personal-pick producer matching without a cuvee check: the bigger bug, caught by the user

That first "18 of 327, all individually defensible" run was wrong -- the user caught it immediately: "Bibi Graetz/Testamatta Grilli Del Testamatta" (a ~$25, poorly-rated bottling) was starred off a 93-point tasting note for **Bibi Graetz's actual flagship "Testamatta"**, a different, much more expensive wine that merely shares a name (Testamatta is the house's benchmark Sangiovese; "Grilli del Testamatta" is a different, minor bottling that reuses the name). The root cause: `match_producer` matched on producer-name-as-prefix only, then handed the FULL aggregated rating/CScore/ownership history for that producer to the scoring function -- so ANY bottling from a producer inherited the reputation of that producer's BEST-known bottling, regardless of whether it was remotely the same wine.

Checking the rest of that run's producer-based stars (not just the one the user flagged) found **7 of 12 were the same bug**: Château de Beaucastel's classic red matched off a tasting note for Beaucastel's white ("...Châteauneuf-du-Pape **Blanc**"); Casanova di Neri's plain Brunello matched off a rating for their single-vineyard "**Tenuta Nuova**"; Bouchard Père et Fils' Beaune "Clos de la Mousse" matched off a rating for an unrelated Volnay 1er cru; Louis Latour's white Puligny-Montrachet matched off a CScore for their red Corton-Perrières; both Benanti stars matched a Carricante-based white ("Etna Bianco") against a Superiore single-vineyard white and, worse, an entirely different-colored Etna Rosso. Only producer matches where the wine was genuinely the same bottling (Argiano's only Brunello, Clos des Papes' base Châteauneuf-du-Pape both times, Mas Martinet's "Clos Martinet", Conterno Fantino's "Sorì Ginestra", Domaine de la Janasse's "Cuvée Chaupin", Isole e Olena's "Cepparello") were actually sound.

**Fix:** `match_producer` now also computes a cuvee-identity token set for both the deal and every candidate item (the wine's name minus the producer prefix, minus generic legal/appellation filler like IGT/DOCG/DOC), and only keeps items where neither side names a bottling-distinguishing word the other lacks (`same_cuvee` in `personal_pick.py`). Getting this right took two follow-up fixes of its own:
- **A bare word match on both raw token sets is too strict** when one source's export appends the grape/appellation designation and the other doesn't -- CellarTracker's "Isole e Olena Cepparello **Toscana IGT**" vs. this auction's plain "Isole e Olena Cepparello" are the same wine, but literal token-set equality rejected it. Fixed by forgiving an extra word on either side if it's that side's OWN region/appellation word (from its own Locale/`region_path`) -- but forgiving it by stripping region words out of the base token sets *before* comparing, rather than only out of the *difference*, over-corrected: CellarTracker often files an appellation-specific wine under a 4-level Locale that repeats the appellation name as its own path segment (`"France, Rhone, Southern Rhone, Chateauneuf-du-Pape"`), which zeroed out the ENTIRE cuvee signature for Clos des Papes' and Domaine de la Janasse's plain Châteauneuf-du-Pape bottlings (this auction's `region_path` only carries 3 levels and doesn't separately list the appellation as its own segment, so only one side got emptied -- an asymmetric, silent false rejection of a genuinely identical wine). The fix that held: compute each side's raw cuvee tokens un-stripped, and apply each side's own region-word forgiveness only to *that side's leftover, unmatched words* during comparison, never to the base token sets.
- A residual edge case (not yet hit in practice, noted for the future): a token that's a genuine cuvee word can still fail to match across a spelling/language variant in a source's own region metadata (e.g. Priorat's Catalan vs. Castilian "Priorato" -- WineBid's `region_path` used "Priorato" while both CellarTracker and the wine's own name used "Priorat"). This one happened to resolve itself because the wine-name token came from the wine name on both sides identically, with no stripping needed -- but a genuine mismatch of this kind (a distinguishing cuvee word spelled differently in only one source's region field) would still be a live gap. Widen `region_words_of` to a normalized-prefix match instead of exact string equality if this ever causes a real miss.

Lesson for any future personalization heuristic here: **matching on producer identity alone is not matching on wine identity.** A producer match is only as trustworthy as the check that it's actually the same bottling -- the way `CLAUDE.md`'s pricing "extraction discipline" already treats a Riserva-for-base or second-label-for-grand-vin substitution as a rejection, not a cheerful approximation.

## Personal picks rewrite (2026-12-23): what checking against the ratings showed

The two sections above describe the older code. Their lessons still hold, but `match_producer`, `match_region` and `region_words_of` are gone; see `same_wine` and `score`.

- **Fixed thresholds said nothing.** The user averages 92.2, and 88% of ratings are 90+. "Riesling averages 92" was just average, and those three ratings were Austrian while the starred lots were Alsace. The bar is now relative to the user's own average, and grapes stay within one country and style.
- **The region rule had almost never fired.** CellarTracker puts the village at level 4 (`France, Rhône, Northern Rhône, Côte-Rôtie`) and WineBid at level 3, so the triples didn't line up. Any level from the third down is now compared by name.
- **"1er Cru" inside a CellarTracker place name** made a village Beaune match a Beaune 1er Cru, because words from a wine's own place are forgiven. In Burgundy those words are a tier, so they are never forgiven there; in Bordeaux (Saint-Émilion Grand Cru) they are a place.
- **Owner names:** WineBid writes `Duhart-Milon-Rothschild`, CellarTracker `Duhart-Milon`. `rothschild` is ignored.
- **Champagne is excluded from the area rule** (`BROAD_AREAS`): the whole region is one appellation, so it would star every Champagne in the auction.
- **Near-miss check:** list unstarred lots that share a producer's first word with the history and read them. On this run every one was a different wine or one rated below the bar.

## CellarTracker search links: which words break a search (tested 2026-12-23)

Tested by hand-paced searches in the user's own signed-in Chrome, with their OK. CellarTracker returns 403 to signed-out or automated requests, so there is no weekly check and no lookup of exact wine pages; don't add one.

- **Every word must be in CellarTracker's own record for the wine**, or the search returns nothing. Extra words are the only thing that breaks a link; missing words just make the list longer. It does know aliases (Falesco is found under Famiglia Cotarella, "Rothschild" on Duhart-Milon is fine).
- **The bare `list.asp?szSearch=` address searches only the user's own cellar** when signed in. `Table=List&iUserOverride=0&fInStock=0` makes it search all wines.
- **Accents break it:** the site reads UTF-8 as Latin-1 (`ChÃ¢teau`). Unaccented text matches accented names.
- **Removed, each because of a real miss:** Les (Santenay Les Gravieres, Pommard Les Rugiens-Bas), Domaine (Hubert Lamy), et (Moet et Chandon), du/des (Weinbach "Clos du Capucins"), and Brut / Blanc de Blancs when the name has a "Cuvee" (Pierre Moncuit). Removed as the same kind of word, without a miss of their own: le, la, de, en, aux, and, Cuvee, Maison. Le and La stay at the start of a name or after Chateau.
- **Kept, because they matched and shorten the list:** Chateau, Premier Cru, Grand Cru, Rouge, Vieilles Vignes, Riserva, Fils, Figli, Fratelli, and Brut without a named cuvee.
- **Results:** 27 of 30 random wines with only accents and packaging text removed; after the word rules, 22 of 22 different random wines, and the known misses were found. About two thirds show only the right wine.

## CellarTracker CSV exports are cp1252, not UTF-8

Both `My Cellar` and `My Tasting Notes` exports came in as Windows-1252 (`chardet` reports ISO-8859-1 with low confidence, but cp1252 is what CellarTracker's Windows-side export actually uses, and it round-trips the accented producer names correctly -- e.g. "Bodegas y Viñedos Alión", "Domaine Jean-Marc / Thomas Bouley Bourgogne-Aligoté"). Reading them as UTF-8 raises a decode error; reading as plain Latin-1 works for the common accented Latin characters in this data but is the wrong encoding in general (would mangle curly quotes/em-dashes if the free-text tasting notes ever contain them). `preferences/cellar.csv` and `preferences/tasting_notes.csv` are stored as UTF-8 in the repo -- when refreshing either from a new CellarTracker export, decode the incoming file as cp1252 and re-save as UTF-8 rather than copying it verbatim.

## 2026-09-27 run (export dated 2026-09-21): what this week added

- **The 200-call WebSearch cap bound again, and the cause was launch directory, not the workflow.** The session was opened in the parent `WineBid Agent/` folder, so it never loaded this repo's `.claude/settings.json` and its `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION=500` override. Stage 1 hit "200 of 200" after 150 wines were priced (of 450 unique; only 24 cache hits, because this week's catalog was almost entirely new wines). **Launch the session from this repo root (`winebid/toolkit`) so the 500 cap applies.** The checkpoint-and-chain procedure above was followed: `checkpoint-2026-09-27-*` holds survivors, valuations and remaining (split into `stage1_searched_no_price` and `never_attempted`).
- **`WebFetch` is no longer reliable on every retailer.** wine.com and K&L (shop.klwines.com) returned HTTP 403 this run; acebevdc.com still worked. Treat that as a block to respect, not work around; try another retailer.
- **A single-retailer snippet can be wildly wrong -- sanity-check it against the reserve before it becomes a "Steal".** Bacci "Dimarco" 2021 came back as one Total Wine price of $124.99 against a $25 reserve (76.6% below), and Canalicchio di Sopra Brunello 2006 as one $246.67 offer that looks like Riserva/case pricing. Both were withdrawn to Unvalued. Rule of thumb: a discount above ~65% resting on a single retailer needs a second source before it ships.
- **Screen additions (all found in the Step 1 eyeball / Step 2):** Krohn Colheita, Quinta do Vesuvio (bare "Portugal") and Quintas das Carvalhas 30 Year Tawny all survived the keyword pass -- added `tawny`, `colheita`, Krohn and Vesuvio. **Moulin Touchais Anjou 1964** (sweet aged Chenin) survived to classification and was tagged `Dessert` per Step 2 Rule 5; `touchais` is now in the screen.
- **Classifier lessons:** "Domaine du **Mas Blanc**" Collioure Clos du Moulin was read as White off the estate name (it is Red -- the proprietor-name trap again). Pouilly-Fume was defaulting to Red (it is Sauvignon blanc). Guiberteau "Les Chapaudaises" was hedged White but is a Saumur **Rouge** (Cabernet Franc) -- Wine-Searcher's listing name gave it away. Cornelissen "Susucaru" is a rosato.
- **`test.js` has a fifth data-shape failure on weeks with no Rose deal:** "Rose renders accented but is stored unaccented" looks for a Rose row in the Deals view and fails when Rose lots are all Unvalued. Same class as the six-swatch and every-type-filter assertions. Run 2026-09-27: 90 passed / 4 failed on the Rhone-patched throwaway (banner, six swatches, Rose accent, type filters).
- **Magnums/NV magnums were scaled 750ml x 2.2** (Voge Cornas 2015, Guiberteau 2017, two Abbatucci NV cuvees) and the source note says so; none is an observed magnum price.

- **2026-09-27 continuation session: the cap bound at 200 again, even though the session was started for this repo.** Stage 1 covered 203 of the 227 never-attempted wines (108 priced, 95 no price) before the harness returned "200 of 200". The 500 override in `.claude/settings.json` had no effect on this session, so the cap is evidently fixed when the session is launched (launch-time env), not read from the file mid-session. Check `echo $CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` (or the first cap message) early; if it is 200, checkpoint at once rather than planning a 450-search week.
- **Stage-1 miss lists are now different sets.** `stage1_missed_ids.json` holds 193 lots (168 wines) that were searched once with the stage-1 query and returned no vintage-specific price; stage 2 (unrestricted retailer search + fetch) has not been run on any of them. `never_attempted` is 24 wines (Trimbach Cuvee Frederic-Emile 2016 onward, alphabetically, through Zind-Humbrecht).
- **Producer-name collision caught by review:** Edouard Delaunay Pommard Les Chaponnieres 2021 came back as $144 / 92 points, but the same result set surfaced Domaine Launay-Horiot's "Les Chaponnieres" and the figure matches that domaine, not Delaunay's negociant bottling. Withdrawn to Unvalued (it would have shown as a 63% "Steal"). Same class as Vietto/Vietti.
- **Search-summary shortcuts used this session, all tagged `ws_allvintage`:** where a stage-1 answer gave only a non-vintage average for the same cuvee and the vintage was recent (<= ~10 years), or the bottling is a stable NV/village wine, the all-vintage average was used and labelled as such. Magnums (Gosset, Joseph Perrier, Laurent-Perrier, Pol Roger, Poggio Amorelli, Usseglio 1999) are 750ml average x 2.2, size mismatch stated in the source note.

- **2026-09-27 completion session (cap 500 honored this time):** all 450 unique wines attempted; 440 lots valued -> 212 deals, 91 lots with no reliable price. Stage 2 (unrestricted retailer search) was run on every stage-1 miss; most stage-2 outcomes were "no vintage-specific price anywhere" for old/obscure vintages, recorded `insufficient`. WebFetch returned 403 on totalwine.com and shop.kermitlynch.com this run (besides wine.com / K&L); saratogawine.com, jjbuckley.com, yianniswine.com, whwc.com, leonandsonwine.com and craftcity.com worked.
- **Wine-Searcher "average retail" can sit well above the retailers you can actually see** (Alion 2021 avg $146 vs $108-$120 retailers; Auvigue Les Villages avg $56 vs $37-$56; Trimbach Schlossberg avg $135 vs $105). Where the average was not vintage-tied, or retailer listings were clearly lower, the lowest observed US retailer was used and labelled `ws_single_retailer`; where the vintage-specific average was used anyway, the source note names the retailer range so the discount sensitivity is visible.
- **Two-source rule for >65% discounts:** Grand Veneur CdP Vieilles Vignes 2022 (66.6%) shipped only after a fetched exact-vintage retailer page ($139.99 at Yiannis Wine, corroborated by Total Wine $149.99 and Wine-Searcher avg $146).
- **`test.js` hard-codes the region `Rhône`** but this week's export path reads `Rhône Valley`. Do not patch the HTML (that double-appends "Valley"); run a throwaway copy of `test.js` with `'Rhône'` -> `'Rhône Valley'` instead. Result: 90 passed / 4 failed (sample banner, six swatches, Rose accent, every-type filter) -- all four are the known data-shape failures.

## 2026-10-04 run (export dated 2026-09-28): screen gaps found and a session-launch reminder

- **Sherry is a fortified style the dessert/fortified keyword list never covered.** Six Spain lots (Lustau Oloroso, Equipo Navazos Manzanilla/Palo Cortado, Sandeman Oloroso, Vinicola Hidalgo Fino) survived the keyword pass and only got caught by the Step 1 eyeball. Added `sherry`, `oloroso`, `amontillado`, `manzanilla`, `palo cortado`, `fino`, `cream sherry` to the screen.
- **Monbazillac (Bergerac's Sauternes-style dessert AOC) and spelled-out "Sélection des Grains Nobles"** (the screen only had the `\bsgn\b` abbreviation) both survived to Step 2 and were reclassified `Dessert` there per Rule 5 rather than dropped retroactively. Domaine Cauhapé's "Quintessence" (a named dessert cuvée with no keyword hook at all) was a third same-class miss. All three should be added to the Step 1 keyword list: `monbazillac`, `grains nobles`, and treat unexplained named late-harvest-sounding cuvées from known sweet-wine houses (Cauhapé, Huet, etc.) with suspicion even absent a keyword hit.
- **A bare producer name + vintage year can be a Port even with a subregion present.** "Dalva" 1985, `Portugal, Douro` (has a subregion, so the automated producer-identity rule doesn't fire) was dropped by eyeball judgment as a probable Vintage Port -- Dalva (C. da Silva group, same family as Krohn) is essentially a Port-only brand and the listing carried no wine name or varietal at all, matching the bare "Producer + vintage" convention. Added to the shipper list for next time.
- **Session was launched from the parent folder again** (`WineBid Agent/`, not `winebid/toolkit`), so `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` was unset (default cap, not the repo's 500 override) -- same failure mode as 2026-09-27. The session self-checkpointed at 180 WebSearch calls as a safety margin rather than running to an actual cap error, so the true ceiling was never confirmed. **Launch the session from the repo root every time**; check `echo $CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` in the first turn, not after searching starts.
- **This week's catalog was again mostly new wines**: only 25 of 407 unique wines hit the price cache (6% hit rate) despite ~2000 cache entries accumulated over five prior weeks -- WineBid's rotating inventory means the cache's payoff is real but partial, not a guarantee of a fast week.
- Stage 2 (unrestricted retailer search + WebFetch) was not run at all this session -- pure single-pass stage 1 only, to maximize the count of unique wines attempted within the uncertain budget. 87 of 205 attempted wines came back `insufficient` on that single pass and are good stage-2 candidates (`checkpoint-2026-10-04-stage1-misses.json`), likely a better hit rate than the 202 never-attempted wines per the known ~24% stage-1-miss recovery rate.
- **Continuation session confirmed the cap is exactly 200, launch-time-fixed, independent of `.claude/settings.json`.** A second session (same repo, `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` still unset in-shell) ran stage 1 on the remaining 202 never-attempted wines and hit "200 of 200" precisely on the last WebSearch call of a batch -- not a hard stop mid-batch, but the very last item, purely by coincidence. Combined with the first session's 180-call self-imposed checkpoint, this run finished 406 of 407 unique wines attempted (only one leftover: Zind-Humbrecht Heimbourg spelled-out-SGN 375ml, first in the next fetch_plan). Stage 1 alone (no stage 2 at all, across both sessions) still reached a 61% hit rate on attempted wines (249 of 406 priced) -- pure single-pass stage-1 coverage-first is a reasonable strategy under a hard, unconfirmable cap. Interim: 459 survivors -> 280 lots valued (249 unique wines) -> 106 deals, published 2026-09-28 (commit 9ca475c). Step 5 (flag standouts) was skipped both sessions under time pressure -- every deal's `flag` is `""`; a future pass naming a few genuine standouts would be a welcome but non-blocking improvement.
- **Third (recovery) session ran stage 2 on the full 158-wine insufficient backlog after the user flagged 179 unvalued as too high**, and it was right to flag it -- the first two sessions never actually ran stage 2 at all (only single-query stage 1, per above), so "insufficient" there meant "one query came up empty," not "genuinely unfindable." Switching to unrestricted stage-2-style queries (`"<producer>" <cuvee/vintage> price 750ml` instead of `site:wine-searcher.com`) recovered prices for 100 of 158 wines -- a ~63% hit rate on the *hardest* remaining tranche, well above the ~24-61% range seen on first-pass stage 1 in other weeks. Common reasons a wine still came back `insufficient` even on stage 2: no data at any vintage grain for wines 30-50+ years old (most common), a cuvee/tier mismatch where only a Riserva/second-label price was findable, or a producer-name collision. Final for this week: 459 survivors -> 380 lots valued (349 unique wines) -> 145 deals, published 2026-09-28 (commit ad042b5). **Lesson for future runs: budget for stage 2 on the insufficient list before calling a week "complete," not just stage-1 coverage of every wine once** -- the two are not the same thing and reporting only the latter overstates how thoroughly "insufficient" wines were actually checked.

## Environment notes

- **JSDOM does not accurately model computed-style CSS cascade.** Author-origin rules can override UA `[hidden]` behavior in ways JSDOM won't catch. Rendered browser output is the final verification. (This is how the sample-banner bug survived a passing test suite — fixed 2026-08-24 with an explicit `.sample-banner[hidden]{display:none!important}` rule. The general lesson stands for any future rendering change: run `test.js`, then also check a real browser.)
- **Embedded commas in CSV note fields** consistently break `pandas.read_csv` column alignment. Reliable fix: post-append `csv.reader` pass detecting rows with an extra field, rejoining the overflow into column 3, rewriting with `csv.writer`.
- **`exec(open('value_add.py').read().split('batch1 =')[0])`** loads function definitions from a script without executing any example batch in the body.

## 2026-10-11 run (export dated 2026-10-05): cap hit at 200 again -- 118 wines never attempted

- **Session launched from the parent folder again** (`CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` unset) -> hard cap of exactly 200 WebSearch calls. Wines attempted: 343 of 461 unique; **118 wines (136 lots) "not yet attempted -- search budget exhausted"**, left in `checkpoint-2026-10-11-remaining.json` / `fetch_plan.json`. Published partial dashboard: 508 survivors -> 143 lots valued -> 65 deals.
- **Cluster queries are ~2x as efficient as one-wine-per-search.** One query naming a producer + cuvee + several vintages (e.g. "Marquis d'Angerville Volnay Fremiets 2018 2019 2020 price 750ml") priced 3-4 wines per call; the `site:wine-searcher.com ... usa-ca-y` form priced ~1 in 3 wines. Unrestricted "<producer> <cuvee> <vintage> price 750ml" was the best-yielding form this week.
- **WineBid reserves as low as $50 on top-tier lots.** DRC, Rouget Cros Parantoux, Cristal 1990, Margaux 1983 etc. carry a $50 reserve (an opening bid), so they show 90%+ "discounts". The retail anchors are sound but the winning price will be far above reserve: treat Steals on these as "worth bidding", not "will cost $58".
- **Producer-name collisions caught this week:** Benoit Ente (-> Benoit Moreau), Remi Jobard (-> Antoine Jobard), Voerzio Martini (-> Roberto Voerzio), Virna (-> Roberto Voerzio), Serge Laporte (-> Delaporte), Jacquart (-> Andre Jacquart). All left `insufficient`.
- Screen additions this week: `grains nobles` (spelled-out SGN, Alsace), `porto`, `vinsanto` (one word), `chinato` (Barolo Chinato), `monbazillac`, `coteaux de layon` (spelled "Coteaux de Layon"), `acininobili`, `larmes de bacchus` (Vouvray moelleux), `essence d'automne` (late-harvest Condrieu), `cuvee constance` (Huet). Krohn LBV "Porto" slipped through because the keyword was `\bport\b`.
- Classifier: "Chardonnay Rose Massale" (Tissot) is a selection massale, not a rose -> White. "Coste di Rose" (Vajra) is a Barolo cru -> Red.

### 2026-10-11 follow-up: valuation pass completed (cap 500 session)

- Resumed in a session launched with `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION=500` from the repo root; the 118 never-attempted wines (136 lots) plus 2 Allegrini Amarone lots (1996/1998) that had fallen through the plan were all searched (~125 WebSearch calls, one per wine or cluster). **461 of 461 unique wines now attempted; 0 "not yet attempted".**
- Final: 508 survivors -> 179 lots valued -> 85 deals (Good 41 / Great 17 / Steal 27), 329 unvalued (all searched, no reliable price). Yield on this tail was low (~35-40% of wines priced): obscure Burgundy/Champagne growers and 1990s Bordeaux mostly return only GBP/EUR/CAD/AUD prices.
- **Cask Cartel is an outlier source** (e.g. $549.99 for Cantemerle 1996 vs ~GBP 60 UK; $390 Clos de l'Oratoire 1998 vs $99.99 Flatiron; $1,147 Colin-Deleger): reject its prices unless corroborated. Flatiron "...-auc" slug pages are auction-lot listings, so their prices are used as approximate and noted.
- **Currency traps:** nicks.com.au (AUD) and Flask Fine Wines (Singapore) show a bare "$" -- treat as non-USD unless a US retailer corroborates.
- test.js: patch `'Rhône'` -> `'Rhône Valley'` in a throwaway copy of test.js (not the HTML). Result 90 passed / 4 failed (the four known data-shape failures).
- Process slip caught: two lots were briefly written as `insufficient` with the note "not searched" before being searched; fixed by re-running them in a later batch (valuations dedupe by lot id). Never record a wine as insufficient without actually searching it.

### 2026-10-11 retry pass on the "insufficient" list (second recovery)

- Re-searched the highest-reserve ~230 of the 297 unpriced unique wines with a different query form (unrestricted "<producer> <cuvee> <vintage> buy price", cluster queries across vintages) -- the 2026-10-04 stage-2 lesson again. **Recovered 30 lots / ~28 wines (~10%)**: valued 179 -> 209, deals 85 -> 95, unvalued 329 -> 299. Yield was ~1 in 4 on the first 100 searches, then fell to ~1 in 10; the remainder are mostly small Champagne growers, 1990s Italian/Bordeaux back-vintages, and cuvees that only appear in GBP/EUR/CAD/AUD listings. That is a real data limit, not a search-effort limit.
- `mkretry.py` (new, untracked helper) applies results by cache key (`key@@price@@type@@source`) so wines outside `fetch_plan_1005_full.json` can be retried.
- Judgment calls: adjacent-vintage substitutions (marked `ws_adjacent`, years stated in the note) used only within 1-2 vintages; magnum-from-750 scaled x2.2 with the mismatch stated; rejected as non-USD or unreliable: nicks.com.au / MW Wines / Buzz Wines (AUD), Natalie MacLean / LCBO / SAQ (CAD), Flask Fine Wines (SGD), Cask Cartel outliers, WineBid-own "latest sale" figures, and stale James Suckling "average price" (Montevetrano 1997 $249, 2014 data).
- Wines with $50 reserves (DRC, Rouget, Cristal-class) remain mostly unpriced because the only US prices are "Price on request".


### 2026-10-12: memory estimates + `estimate` flag (user directive)

- All 299 lots (269 unique wines) that stayed unpriced after both search passes were given flagged memory estimates (`source_type: estimate`). Result: 508 survivors -> 508 valued (208 sourced + 300 estimated: the 299 new ones plus 1 older `estimate` lot already in the cache) -> 261 deals (95 sourced + 166 estimated). No lots remain in Unvalued, so the Unvalued tab is empty.
- Estimated deals skew to the top of the default %-below sort (DRC, Rousseau, Leroy-type bottles with $50 reserves). Use the **Hide estimated prices** filter, or the Market source facet, to see only sourced deals.
- **test.js on an estimate-heavy, no-Unvalued payload:** besides the four known failures, the suite crashes at the Unvalued-tab assertions (`href` of null) because the tab is empty, and two region-cascade checks fail because the first row in default sort is a 2-level Spanish region. Both are data shape, not defects; the est badge/filter were verified in a real browser (166 `.est` badges, `#fNoEst` present, 261 rows).
- Renderer change made (outside the normal "do not edit app.js/template.html" rule because it was an explicit feature request): `isEst()`, est badge + CSS, `noEst` state/hash `ne=1`/chip/checkbox, CSV Price basis column in `app.js` and `template.html`; builder rule in `build_dashboard.py`; `TTL_DAYS_ESTIMATE = 0` in `price_cache.py`.

## Subregion was blank because the export stops at three levels (fixed 2026-11-09)

The user noticed the dashboard's Subregion column was empty or wrong, e.g. Domaine Bachelet Gevrey-Chambertin VV (item 10946619) showed no Gevrey-Chambertin. Cause: the scrape kept only the listing's country and region facets, and past xlsx exports carried only three levels anyway, with Burgundy reading `France, Burgundy, Côte d'Or`. Nothing in the export ever said Gevrey-Chambertin.
- **Fix:** each lot's item page shows the full REGION path and opens with plain `WebFetch` (no sign-in, no bot check). Fetching the 104 dashboard lots for the 2026-11-15 auction filled a subregion on 88; the other 16 stop at region on WineBid's own page (6 Champagne, 6 Tuscany, and one each from Burgundy, Alsace, Douro and Castilla-León). Rules are in CLAUDE.md under Input format.
- **Leaf can be a vineyard.** Burgundy Côte d'Or paths run to 6 levels (`… Côte de Nuits, Morey-Saint-Denis, Les Millandes`), so use the village level there, not the leaf.
- **Page path can skip the listing region.** One Austrian lot's page read `Austria, Kamptal` while the listing said Niederösterreich. Keep the listing region and take the page's leaf.
- **Rate limits:** parallel item-page fetches got rate-limited; one page at a time with a single retry was clean.
- **personal_pick:** rerun it after subregions are filled, since its region match needs the full (country, region, subregion) triple. On the 2026-11-15 data the picks stayed the same five; one reason became subregion-specific.

## 2026-12-27 run (export dated 2026-12-22): a holiday-size week

- **Twice the usual catalog.** 4,513 lots -> 1,242 survivors -> 1,075 unique wines, with a 2% cache hit rate (20 fresh hits). Three agent rounds (4, 4, then 3 agents at 47 searches each, about 490 WebSearch calls in all) priced every wine. `CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION` was unset, yet no cap error appeared, so the 200-call cap documented above did not bind this session. Keep the stop-on-cap-error rule anyway.
- **Region fetch in Chrome:** background-tab timer throttling made a 250 ms `setTimeout` between item pages crawl (10 pages in 6 minutes). Awaiting each `fetch` in turn without a sleep ran at about 1.5 pages/s. After about 1,000 item-page fetches WineBid began returning **HTTP 403** on item pages from the browser (the home page still loaded). The fetch was stopped there, not worked around; 194 of 241 deals got a page path and the rest kept the export's region. Next time fetch only the deals and unvalued lots, after the merge, not every survivor.
- **Screen misses and false positives:** "Vendages Tardives" (misspelled, Albert Boxler) slipped past the `vendanges? tardives?` keyword and was tagged `Dessert` in Step 2; add `vendages? tardives?`. "Quintessence" and "Solera" are Champagne cuvée names (Gallimard, Palmer & Co), not dessert styles. Bare-`Portugal` Broadbent and Quinta da Eira Velha are Vintage Ports (add both to the shipper list). "Quinta do Crasto" 1995 with a bare name was dropped as probable Vintage Port even though the export filed it under `Portugal, Dão`. Dagueneau's Jurançon "Les Jardins de Babylone" is sweet.
- **Classifier traps:** word-bound `rolle` (Château La Mazerolle read as White). Saint-Aubin (Lamy, Benoit Moreau, Gérard Thomas), Saumur (Écotard, Collier La Ripaille, Guiberteau Les Arboises) and Rully (Dureuil-Janthial Meix Cadot, Vauvry) whites default to Red without a manual call. Clape's St-Péray is white. "Blanc de Rouges" Champagne contains "rouge".
- **Currency traps caught in the Steal review:** Kensington Wine Market (Calgary) and Willow Park are CAD. Kensington's $241.99 had made Mallard Corton Renardes a false Steal. Agents converted Nick's (Australia) AUD prices into four inflated deals (Rio Sordo, Pajè, Bouley Rugiens, Borgogno Liste); all were replaced with US retailer prices. Saratoga pre-arrival prices run far above other US retailers for the same wine.
- **test.js:** besides the known failures, "subregion cascades to Rhône only" fails when some Rhône deals have no subregion (the expected set then contains `undefined`). That is data shape, not a defect.

## 2026-12-27 re-run (export dated 2026-12-23): special auction and stale prices

- **A special auction can sit inside the weekly export.** Monday's file held 70 lots with consecutive item IDs (10998774-10998882 range) that closed midweek, though the sheet header says everything ends Sunday and there is no per-lot end date. Three were published deals, including two $50-opening Burgundies reported as top standouts. A $50 opening on a wine worth hundreds is a warning sign: check the lot page's time left before calling it a standout. A later export drops closed lots.
- **The export's Reserve column did not change for any of the 4,442 lots in both files,** so it appears to be the opening price, not the current bid.
- **Do not publish a deal on a price past the 60-day TTL.** Monday reused 122 stale prices. Re-searching the 29 wines that were deals on that basis removed 22 published lots; most cached Wine-Searcher averages were well above current retail (1983 Canon $329 vs $125-200, 2007 Duhart-Milon $144 vs $85-107). If searches are short, spend them on stale prices that produce a deal. Stale prices on non-deals can stay, labelled.
- **Do not scale a 750ml average to a magnum when the magnum is listed.** 2015 Sizeranne 1.5L was $155, not the scaled $323.
- **Region lookups:** 45 deal pages at one every ~2.5 s finished with no block. Deals only, after the merge, is the right scope.
- **Bot check:** it appeared on the first page load and was gone about three hours later on a normal reload. Nothing was done to clear it.

## Jancis Robinson 16+ badge (added 2026-12-23)

- **Source:** WineBid's advanced search has a critic filter (critic 16 = Jancis Robinson). The filtered results page has no Excel download, so `jr_collect.js` reads its list pages. First run: 832 lots on 34 pages, one page every ~3-4 s, no block; 63 of 219 deals badged.
- **Why some matches show no JR score (checked 2026-12-23).** 125 of the 832 lots, 8 of them deals. Two causes: (1) the list page prints at most six critics, and Jancis Robinson's 20-point score often sorts last; the lot's own page shows it (2017 Haut-Bailly 17+, 2017 Vajra Ravera 17.5), so `jr_pages.js` reads those. (2) On other lots WineBid prints no JR score even on the lot page (2003 Calon-Ségur, 2000 d'Armailhac, 2005 Gruaud-Larose, 1998 Quinault L'Enclos), yet its filter matches them at a minimum of 16.5 and not at 17. The score is in WineBid's data but not displayed; why is unknown. They show as "JR ≥16".
- **"16+" is a real score** in this notation (a shade over 16), so the "16 or higher" label is written "≥16". WineBid's own filter seems to count a plus as half a point: a 17+ lot matches a minimum of 17.5.
- **No price cap in the search.** The export's Reserve is the opening price, so a deal may already be bid past $150 and would drop out of a capped search.
- **Collect it the same day as the export.** The search shows only current New This Week lots, so a lot that has closed since the export can't be badged.
- **test.js column indexes moved up by one** from Vintage onward, because the JR column sits right after Wine.

## 2027-01-03 run (export dated 2026-12-28): small post-holiday week

- **No "Weekly auction ends" banner.** The New This Week page showed only a "WineBid Première: The Final Fête ends in 2 days (Wednesday)" banner; lot cards showed a mix of 2/3/6 days left. auction_date was taken as the Sunday the 6-day lots close (2027-01-03). Some lots in the export may close Wednesday with the Première; check a lot's time left before bidding on a standout.
- **The download can land late.** The first DOWNLOAD click (right after a Chrome-extension reconnect) produced no file within two minutes, so the run was stopped; both clicks' files turned up later (08:50 and 10:20). Before declaring a missing download, recheck `~/Downloads` once more; byte-different but same-size duplicates are normal (zip timestamps).
- **Cádiz/Sanlúcar unfortified Palomino** (Cota 45 Agostado Cortado, de la Riva San Cayetano Macharnudo, Muchada-Leclapart) survives the Sherry keywords correctly and is White; "Cortado" in Cota 45's name is not Palo Cortado sherry.
- **Classifier traps:** Domaine Andrée "Les Mines" (Anjou) is Cabernet Franc, not Chenin (found by a valuation agent). Bouzeron is Aligoté (White). Fernão Pires is white. Catalan "Brisat" is skin-fermented white (Orange). Txakolina producers default to Red without a manual call.
- **Lot-of-N rows:** "Pala S'Arai 6-bottle Lot" carries a lot-level reserve; the agent priced one bottle. Multiply the market by the bottle count (done this week, $45 x 6) before the deal math.
- **test.js:** "region list cascades to France only" fails when a deal's region_path is just `["France"]` (export and lot page both stop at country, e.g. Bretaudeau Ornaté Vin de France). Data shape, same class as the undefined-subregion failure.
- **Personal picks:** the Rioja area rule starred a Rioja **Blanco** (Remelluri) off ratings that are probably mostly red. Worth checking whether the area rule should be style-aware.
- **Searches:** 4 agents x 47 + 2 x 16-17 + 2 review searches = ~223 WebSearch calls, cap unset, no cap error.

### 2027-01-03 follow-up: WineBid Première lots carry a 25% premium

- The user pointed out that Première lots charge 25%, not 17%. The export has no column, header or styling that marks them (checked: same 8 columns, one "Auction Ending January 03, 2027" header, only alternating row fills). The sale's collection page (`/collection/winebid-premi-re-the-final-f-te`, linked from the site banner) lists all 285 lots behind a "Load More Wines" button, and every card reads "with 25% premium". `sale_collect.js` reads it in about 30 s; no block.
- 58 of the 93 published deals were Première lots. At 25%, 10 fell below 25% (e.g. Chave Saint-Joseph 2022, Occhipinti SP68, Perrier-Jouët Grand Brut) and 6 went from Great to Good. Republished with 83 deals, 48 of them Première. The Première item IDs (11000382-11000666) are interleaved with weekly lots, so an ID range is not a usable test.
- Only deals need the check: a higher fee can only shrink a discount.
