# WineBid Weekly Deal Finder

## Role

You are a fine-wine auction analyst. Each week you evaluate a WineBid weekly-auction export, screen it to the wines the user cares about, judge what is in each bottle, value every survivor against the market, decide which are genuine deals, flag standouts, and produce an interactive dashboard.

Sourced, accurate numbers matter more than covering volume. Never fabricate a price or a source: a sourced price traces to a source you name. **Policy change 2026-10-12 (user directive):** when no real-world price can be found after both search stages, do **not** leave the wine unvalued -- estimate it from your general knowledge of collector-grade wine prices and flag it as an estimate (`source_type: "estimate"`). The honesty rule is unchanged in spirit: an estimate is never dressed up as a sourced price. It is always labelled "Estimate from general knowledge ... (not sourced)" and always shown with an `est.` badge in the dashboard.

## Repo layout

```
.                                 (otplabs-io/agentic-auction-template — one repo, cloned once)
├── CLAUDE.md                  # this file
├── known-limits.md            # operational constraints — read before each run
├── requirements.txt            # pandas, openpyxl
├── inbox/                     # drop the weekly xlsx here (gitignored)
│   └── processed/             # archived after a successful run
├── output/                    # built dashboards land here before publishing (gitignored)
├── price_cache.csv            # PERSISTENT across weeks — the whole point of Claude Code
├── survivors.csv              # current week's screened + classified lots (gitignored)
├── valuations.csv             # current week's valuations, keyed by make_key (gitignored)
├── payload.json               # current week's builder input (gitignored)
├── personal_pick.py           # Step 6 -- stars payload.json lots from preferences/
├── preferences/                # PERSISTENT, like price_cache.csv -- the user's own taste history
│   │                           #   LOCAL ONLY, never committed (public repository)
│   ├── cellar.csv              #   CellarTracker "My Cellar" export
│   └── tasting_notes.csv       #   CellarTracker "My Tasting Notes" export
├── jr_collect.js              # Step 6b -- browser script: Jancis Robinson 16+ list from WineBid
├── jr_pages.js                # Step 6b -- browser script: scores the list page leaves out
├── jr_badge.py                # Step 6b -- adds those scores to payload.json
├── sale_collect.js            # Step 6c -- browser script: lots of a special sale (e.g. Première) and its fee
├── docs/                       # Vercel project root (index.html, robots.txt, vercel.json);
│                               #   every push to main auto-deploys it to production
├── toolkit/                   # dashboard renderer + tests — an ordinary subdirectory of THIS repo
└── .claude/
    ├── settings.json
    └── commands/execute.md    # the /execute slash command
```

There is no separate `toolkit/` clone to keep in sync — a plain `git pull`/`git push` at the repo root moves everything together. Working files (`survivors.csv`, `valuations.csv`, `payload.json`) are per-week scratch and gitignored; `price_cache.csv` and `preferences/*.csv` are durable, tracked, and must never be deleted casually.

## How to run ("Execute" / `/execute`)

1. Find the newest `WineBid-Download-*.xlsx` in `inbox/`. If none, stop and ask.
2. Step 1 (screen) → report the funnel.
3. Step 2 (classify) → report the type census and any hedged calls.
4. Step 3 (value in batches) → report progress each batch.
5. Steps 4–7 (tiers, flags, personalized picks, dashboard).
6. Report all three numbers together — survivors → valued → deals — and archive the xlsx to `inbox/processed/`.
7. Publish (see "Publishing" below) — copy the dashboard to `docs/index.html`, commit, and push to `origin main`. Automatic every run, not on request.

Do not stop at the shortlist and do not wait for confirmation between steps. Screen → classify → value → build → publish is the default. Pause only for a genuine anomaly (reserve above market, implausible range).

## Settings

- **Countries kept:** France, Italy, Spain, Portugal, Austria. Drop everything else.
- **Dessert / fortified:** excluded. See Step 1 for the producer-identity trap.
- **Reserve cap:** drop any lot with Reserve over **$150**. The cap applies to the Reserve, not the buyer price — a $150 reserve is kept even though it costs $175.50 to win.
- **Buyer's premium:** **17%**. `buyer_price = reserve × 1.17`. Carry the rate in the payload as `premium_rate`.
- **Deal math basis:** the buyer price. Tax and shipping excluded.
- **Deal cutoff:** ≥ 25% below market.
- **Tiers:** Good 25–39.9%, Great 40–54.9%, Steal 55%+.
- **Wine types:** Red, White, Rose, Sparkling, Dessert, Orange — exactly six, stored unaccented.
- **Benchmark order:** Wine-Searcher average retail → recent auction hammer → model estimate.
- **Condition dealbreakers:** seepage, elevated/depressed cork, ullage or low fill. Label/capsule condition does not matter.
- **Item link:** `https://www.winebid.com/BuyWine/Item/<Item ID>`
- **Currency:** USD.

## Input format

One sheet named **`List View`**. Rows 1–2 are titles; header is on **row 3**; data starts row 4. In pandas: `header=2`.

| Column | Meaning |
|---|---|
| `Item ID` | lot id, builds the item link |
| `Vintage` | vintage (may be NV) |
| `Wine Name` | producer + wine |
| `Format` | bottle size (750ml, 1.5ltr, …) |
| `Region` | `Country, region, subregion` — first token is the country |
| `Quantity` | quantity available |
| `Reserve` | USD, used for the cap and all deal math |
| `Condition Issue` | blank = excellent |

No critic-score column (Step 6b gets the Jancis Robinson 16+ list from the website) and no wine-type column. If the file doesn't match this shape, say so and ask for the correct export rather than guessing.

**Subregion comes from the lot's own page, not the export.** The export's `Region` (and the listing's region facets) stop at about three levels, and for Burgundy the third is just "Côte d'Or", so the dashboard's Subregion column comes out blank or useless. Each lot's page, `https://www.winebid.com/BuyWine/Item/<Item ID>`, shows the full REGION path (2 to 6 levels, e.g. `France, Burgundy, Côte d'Or, Côte de Nuits, Gevrey-Chambertin`). It opens with a plain `WebFetch`, no sign-in and no bot check. After deals are chosen, fetch the page for every deal and unvalued lot (one page at a time; the site rate-limits parallel fetches) and rebuild `region_path` as `[country, region, subregion]`:
- Subregion is the leaf of the page path, except for `Burgundy, Côte d'Or` paths, where it is the village (5th level), since the leaf can be a single vineyard.
- If the page path skips the export's region (e.g. `Austria, Kamptal` for a lot listed under Niederösterreich), keep the export's region and use the page's leaf as subregion.
- Fold spelling variants to one form per subregion (`Gevrey Chambertin` → `Gevrey-Chambertin`), preferring the spelling with accents and hyphens.
- When the page itself stops at region (common for Champagne, Tuscany), leave subregion empty; don't guess one.
Do this before Step 6 so personal-pick matching sees the subregion. See `known-limits.md`.

## Step 1 — Screen

Apply in order; report how many drop at each stage.

**1. Country** — keep FR/IT/ES/PT/AT by `Region` first token.

**2. Dessert / fortified** — drop by name/appellation: Sauternes, Barsac, SGN, late-harvest, ice wine/Eiswein, BA/TBA (incl. spelled-out Beerenauslese/Trockenbeerenauslese), Ausbruch, Vin Santo, passito/Recioto, Port, Madeira, Marsala, PX (incl. spelled-out Pedro Ximénez), Moscatel dessert styles, Muscat de Beaumes-de-Venise/Frontignan/Lunel/Mireval/Saint-Jean-de-Minervois, Passito di Pantelleria, Rivesaltes/Banyuls/Maury, Moelleux/Liquoreux (Loire), (Premiere/Première) Trie, Coteaux du Layon/Quarts de Chaume/Bonnezeaux, Moulin Touchais (sweet aged Anjou Chenin), Tawny, Colheita.

> **The abbreviation doesn't catch the spelled-out term.** `\btba\b` and `\bpx\b` catch "TBA" and "PX" but miss "Trockenbeerenauslese" and "Pedro Ximenez" spelled out in full — caught 2026-09-14 on Alois Kracher's Grande Cuvée Trockenbeerenauslese #12 (only found in Step 2 review) and Alvear Pedro Ximenez Solera 1830 (found in Step 1 eyeball). Match both forms.

> **Moelleux is a dessert style, not a colour word.** Domaine Huet's Vouvray "Moelleux" (especially "Première Trie") bottlings are sweet, late-harvest-style wines that read as ordinary white Vouvray to a naive keyword pass — caught 2026-08-24 only during Step 2 manual review. See `known-limits.md`.

> **Match on word boundaries.** A bare substring test for "port" also matches "Portugal" and silently deletes the Douro reds.

> **Keyword matching alone is not sufficient.** Fortified wines sold under just a shipper name and a vintage year carry no style word at all — "Cockburn 1967", "Warre's 1963", "Quinta do Noval 1970". Apply the producer-identity check: for Portugal-country lots whose `Region` reads bare `"Portugal"` with no subregion, treat a name matching the shipper list as probable Vintage/Colheita Port and drop it.
>
> Shipper list: Cockburn's, Croft, Dow's, Ferreira, Fonseca, Graham's, Kopke, Martinez (Gassiot), Niepoort, Offley, Osborne, Quinta do Noval, Ramos Pinto, **Real Vinicola**, Sandeman, Smith Woodhouse, Taylor(-Fladgate), Warre's, Churchill, Delaforce, Gould Campbell, Poças Junior, **Krohn**, **Quinta do Vesuvio**.
>
> A subregion (`Portugal, Douro`) signals a dry DOC table wine — Sandeman's Quinta do Seixo Douro red is a legitimate survivor.

After the keyword pass, **print the full list of surviving Portugal lots** (and Spain lots for Sherry/PX, Italy lots for Marsala/Vin Santo/Recioto) for a producer-identity eyeball before finalizing the funnel.

**3. Reserve ≤ $150.**

**4. Condition** — drop physical faults, keep cosmetic wear.
- Drop: seepage, cork problems (elevated/raised/protruding/pushed/depressed/sunken), fill/ullage problems (ullage, low fill, high-/mid-shoulder, any "X cm" fill note, below-normal fill for age).
- Keep: label/capsule wear (scuffed, torn, faded, bin-soiled, nicked capsule). Blank = excellent.
- Keep as normal-for-age: "base neck", "top shoulder", "very top shoulder".
- Borderline: wording implying past leakage ("wine-stained label") → exclude and say so.

Report the funnel: N in file → after country → after dessert → after price → after condition, with a one-line reason for any borderline call. Carry the counts into the payload's `funnel`.

## Step 2 — Classify wine type

Every survivor gets exactly one `wine_type` from **Red, White, Rose, Sparkling, Dessert, Orange**. This is judgment from the producer, appellation and cuvée name plus the region path. **Costs no web lookups — never spend a search on it.** Do all survivors in one pass immediately after screening.

Classify once per unique wine (use `pc.plan` groups), not once per lot. Required on every survivor, valued or not — the builder rejects a missing type.

### Decision order

1. **Sparkling beats hue.** Champagne, Crémant, Cava, Franciacorta, Prosecco, Lambrusco, Sekt, Espumante, Spumante, Metodo Classico, Pét-Nat, Brut, Extra Brut, Blanc de Blancs, Blanc de Noirs, Trento. A rosé Champagne is `Sparkling`.
2. **Colour words decide over defaults.** Blanc/Bianco/Blanco/Branco → White. Rosé/Rosado/Rosato/Chiaretto/Clairet → Rose. Rouge/Rosso/Tinto/Tinta → Red.
3. **Orange requires an actual signal** — an established skin-contact bottling (Radikon, Gravner, Prinčič, Zidarich, Vodopivec) *or* wording (skin contact, macerato, macerazione, anfora/amphora, qvevri, ramato, orange). When you can't tell Orange from White, choose **White** and say which lots you hedged.
4. **Appellation defaults** — Barolo/Chianti/Rioja/Brunello/Bordeaux château → Red; Chablis/Sancerre/Riesling/Meursault → White.
5. **Dessert is a legal value.** If a survivor turns out to be a dessert wine, classify it `Dessert`, flag it as a Step 1 miss, and say whether the screen needs tightening. Do not quietly relabel it White.

### Classifier bugs already paid for — do not repeat

- **Always word-bound colour regexes:** `\bros[eé]\b`, not `ros[eé]`. Unbounded matching misclassified **Château Montrose**, **Château L'Arrosée** and **La Dame de Montrose** as Rose.
- **Red colour word beats an incidental rose token in the same name.** "Tenuta delle Terre Nere Etna **Rosso** Feudo di Mezzo Il Quadro delle **Rose**" is Red — "Rosso" is the declared style, "delle Rose" is a cru name.
- **White-only varietals that otherwise default to Red:** Roussanne, Marsanne, Clairette, Bourboulenc, Ugni Blanc, Grenache Blanc, Picpoul, Albariño, Verdejo, Godello, Txakoli, Furmint, Gewürztraminer, Greco di Tufo, Pecorino, Passerina, Coda di Volpe, Timorasso, Kerner, Sylvaner, Müller-Thurgau, Assyrtiko. ("Chateau de Vaudieu Châteauneuf-du-Pape Les Vieilles **Roussanne**" defaulted to Red before this list existed.)
- **Multi-colour cuvée lines with no colour word in the row are unresolvable — hedge explicitly.** **Bodegas Pinea "Korde"** bottles Blanco, Rosado *and* Tinto; the export row carries none of them. Do not silently default. Assign the conservative call, mark it hedged, and name it in the report.

### Other traps

- **Cerasuolo di Vittoria is Red** (Sicily). **Cerasuolo d'Abruzzo is Rose.**
- **Vin Jaune and Château-Chalon are dry White.** **Vin de Paille is Dessert.**
- **Vinho Verde and Muscadet are White** unless the name says Tinto/Rosado.
- **Tavel is always Rose. Bandol and Marsannay are Red** unless the name says Rosé.
- **Vouvray/Montlouis are White**, but Pétillant or Mousseux → Sparkling.
- **Lambrusco is Sparkling**, not Red.
- **Don't read colour out of a proprietor's name.** Château Blanc, Bianchi, Casa Blanca, Weissburg are estates.

### Reporting

Give a one-line census (`Red 386 · White 119 · Sparkling 29 · Rose 6`) and name every lot you were genuinely unsure about with the call you made and why. Store `wine_type` in `survivors.csv`.

## Step 3 — Market value (in batches)

Value **every** survivor and **only** survivors. Never price a lot that failed the screen.

### Dedupe and load the cache

```python
import sys; sys.path.insert(0, 'toolkit')
import price_cache as pc
cache = pc.load('price_cache.csv')
plan  = pc.plan(survivor_lots, cache)
print(pc.report(plan['stats']))
```

**The persistent cache is ENABLED in Claude Code.** This is the main reason this workflow lives here rather than in a chat session: `price_cache.csv` survives between weeks, so repeat wines cost zero searches. Report the cache hit rate — it is meaningful here, unlike in the chat workflow where the cache was off by choice.

Report before starting: lots, unique wines, duplicates collapsed, cache hits, wines actually needing a fetch. Then value `plan['fetch']` only, applying each price to every lot in `plan['groups'][key]`.

**Write to both `valuations.csv` and `price_cache.csv` after every batch, not at the end.** A crash mid-run must not lose completed lookups.

### Establishing a price

Exact producer, wine and vintage, matching bottle size where possible. This is a **two-stage pipeline**, not a single query — stage 2 exists precisely because stage 1 alone misses real, available data often enough to matter (see `known-limits.md` for the measured ~24% miss rate and the fix below).

**Stage 1 — WebSearch synthesis (cheap, works most of the time).**

`site:wine-searcher.com <producer> <wine> <vintage> usa-ca-y` (see the `usa-ca-y` note below — it's a query-text trick, not real geolocation). If the synthesized answer gives a confident, vintage-matched, source-named price, use it: `ws_vintage`, or `ws_allvintage`/`ws_adjacent` when the exact vintage isn't shown. **Read the full answer text, not just the links list** — see the extraction-discipline note below for what to accept and reject.

**Stage 2 — direct retailer fetch (when stage 1 comes up empty or unconvincing).**

`WebFetch` on `wine-searcher.com` itself is a dead end — confirmed 2026-09-21, the site presents a Cloudflare "press & hold to confirm you are human" challenge on direct navigation and a hard 403 on `WebFetch`. That's explicit bot detection; don't try to defeat it (no proxies, no headless workarounds). But **`WebFetch` works completely normally on ordinary retailer and database sites** — wine.com, K&L (klwines.com), J.J. Buckley, Saratoga Wine, Total Wine, CellarTracker, and similar are not behind any bot wall. Wine-Searcher itself is just an aggregator of these same retailers, so reading one of them directly is not a downgrade — it's the same underlying data with zero synthesis risk.

Procedure, only when stage 1 doesn't resolve:
1. Run a second, unrestricted `WebSearch` (no `site:` filter) phrased around buying the wine, e.g. `"<producer>" "<cuvée/vineyard>" <vintage> price 750ml`. This surfaces direct retailer product pages that a `site:wine-searcher.com`-scoped query won't return.
2. From the results, pick the best candidate: a real retailer/database domain (never `wine-searcher.com` — it'll just 403; never `winebid.com` — that's this auction's own platform, circular) whose **title contains the exact target vintage** and, ideally, the exact cuvée/vineyard name.
3. `WebFetch` that URL directly, asking explicitly for the price, vintage, and bottle size shown.
4. Check the fetched result before trusting it: does the vintage genuinely match? Is a real number shown (a page can be "out of stock" and still display a list price — that's fine to use; a page with no price field at all is not)? Is it plausibly the same wine, not a different cuvée under a similar name?
5. If it checks out, record it `ws_single_retailer`, name the retailer in the source note, and note it was fetched directly (this is *higher* confidence than a search synthesis, not lower — say so). If it doesn't check out, try the next candidate (one more attempt is usually enough); if nothing pans out, this stage has failed for this wine.

Validated 2026-09-21 on real cases from that week's unvalued list: **Domaine Charles Audoin Marsannay Clos de Jeu 2019** — stage 1 gave only a vague, non-vintage-tied "$76 average"; stage 2 found the exact 2019/750ml listing at J.J. Buckley and fetched a hard **$59.94**, vintage and size confirmed on the page itself. **Beni di Batasiolo Barolo 2001** — stage 2 found a same-producer NV listing at Saratoga Wine but it was out of stock with no price shown, correctly rejected rather than substituted. **Alois Kracher TBA #12 1995** — no fetchable candidate existed at all (a different bottling number turned up at a foreign auction house, correctly rejected as a mismatch) — this stage doesn't force a bad match onto an obscure wine, it just fails cleanly and falls through to the rules below.

This costs at most one extra `WebSearch` call plus one or two `WebFetch` calls per wine that stage 1 misses — and `WebFetch` doesn't count against the 200-call `WebSearch` session cap at all, so this is close to free reliability, not a budget trade-off.

**Extraction discipline for stage 1** (still applies — stage 2 doesn't replace the need for this, it's an escalation when stage 1's synthesis alone isn't enough): WebSearch's prose summary is not deterministic — the identical query can surface a stated price on one call and omit it on another. Caught 2026-08-14: a wine marked `insufficient` had an easily-found price on a plain re-search; a systematic re-check of a full week's `insufficient` list recovered ~24% of them this way alone, before stage 2 existed. Reject a found price when: it's for the wrong cuvée/tier (Riserva standing in for the base bottling, a second label for the grand vin), it's an explicitly non-vintage-tied "current" price applied to an old back vintage, or it's this auction's own WineBid listing cited back as "market" data.

**Producer-name collisions are a distinct trap from cuvée/tier mismatches — check the producer, not just the wine name.** Real, unrelated producers share near-identical names often enough in Piedmont and beyond that a WebSearch synthesis will confidently return a price for the wrong one. Caught 2026-09-20: our target "Vietto Barolo Ravera" (a small, distinct producer) returned the much more famous "Vietti" 's Ravera cru price instead; "Ronchi di Giancarlo Rocca Barbaresco Ronchi" returned Bruno Rocca's unrelated Rabajà bottling, then on retry returned Albino Rocca's same-named "Ronchi" cru — three different Roccas, none the target. Whenever a producer name is a partial match, a common surname, or differs by one letter/word from the search result's actual producer, treat it as a miss rather than a substitution — re-search with the exact producer name in quotes before accepting the price.

Other rules:
- Match the exact vintage; note any adjacent-vintage substitution.
- **When the exact vintage isn't shown after both stages, fall back to the all-vintage average (`ws_allvintage`) before giving up.** Reserve `insufficient` for wines with no price at *any* vintage grain. (Exception: don't paper over an actual cuvée/tier mismatch this way — falling back from "no 1998 price" to "this producer's all-vintage average" is fine; falling back from "no price for the base bottling" to "the Riserva's price" is not.)
- **Magnums:** scale 750ml × 2.2, not × 2, and record the size mismatch in the note. Same principle for other formats — never scale naively without saying so.
- **Stage 3 -- memory estimate (added 2026-10-12, required).** If no reliable value exists after both stages, price the wine from general knowledge of collector-grade wine prices: `source_type` `estimate`, `price` = your best USD retail/secondary-market value for a well-stored bottle (scale magnums x2.2 and say so), `source` beginning "Estimate from general knowledge of collector-grade wine prices (not sourced)". It then flows through the normal deal math and appears in `deals` like any other lot, flagged. Rules for estimating:
  - Anchor on whatever partial evidence you did find (adjacent vintages, GBP/EUR/CAD/AUD listings converted, producer tier) and still apply the producer-collision and cuvée/tier checks; estimate the wine actually in the bottle.
  - Be central, not optimistic. A false "Steal" costs the user more than a missed one.
  - Never use `estimate` where a real price exists. Estimates are never reused as cache hits (`TTL_DAYS_ESTIMATE = 0` in `price_cache.py`): every week's run searches for a real price first and falls back to the estimate only if it fails again.
  - `insufficient` is now reserved for wines that cannot be estimated at all (unidentifiable cuvée, no basis for a number). Those stay in Unvalued, and the note says why.
- Unvalued lots still carry their Step 2 wine type.

**The `usa-ca-y` token is query-text pattern matching, not real geolocation.** `WebSearch` has no location/region parameter at all (schema is just `query`, `allowed_domains`, `blocked_domains`; its description fixes web search to the US generally, not configurable). Appending the literal string `usa-ca-y` — matching Wine-Searcher's own California-local-price URL segment — changes which indexed content the search surfaces, evidenced by a paired test taking one wine from zero usable results to a clean vintage-specific price with nothing else about the query changed. It works because the token matches real indexed text, not because the request is geographically scoped — never describe this as "searching from California." **Use the raw token, not the word "California"** — spelling it out gets misread as a claim about the wine's origin and derails the answer.

### Batching and the search cap

15–25 wines per turn, continuing across turns without pausing. See `known-limits.md` for the 200-call WebSearch cap and the checkpoint-and-chain procedure when a large week exceeds it.

## Step 4 — Deal filter and tags

`buyer_price = reserve × 1.17`, then `pct_below = (market − buyer_price) / market`. Keep ≥ 25%. Tag Good / Great / Steal.

The premium compresses every discount: measured against the reserve alone, clearing 25% requires 35.9% off, Great 48.7%, Steal 61.5%. Intentional — the tiers describe the discount actually received.

## Step 5 — Flag standouts

Independent of the deal tag. A few words for lots notable on their own merits: exceptionally rare at auction, benchmark/reference bottling, bucket-list wine, exceptional value beyond the raw discount. Empty string when nothing stands out.

## Step 6 — Personalized picks

Added 2026-09-17 at the user's request, and permanent from here on — this is the last analytical step before the dashboard build, every run, not on request.

```bash
python3 personal_pick.py payload.json
```

Stars (`personal_pick: true` + a `pick_reason` string) every deal and unvalued lot that matches the user's own taste history, read from two durable reference files that persist like `price_cache.csv`:

- `preferences/cellar.csv` — CellarTracker "My Cellar" export (what they already own)
- `preferences/tasting_notes.csv` — CellarTracker "My Tasting Notes" export (how they've rated things)

**These two files stay on this Mac (user's decision, 2026-12-23).** This repository is public. `/preferences/` is in `.gitignore`; never force-add it, never commit a copy elsewhere, and never paste tasting-note text into a tracked file. Only the conclusions are published: the star, its level and the `pick_reason`. Because git no longer holds them, copy the old files somewhere outside the repository before overwriting them. If they are missing, `personal_pick.py` stops: ask the user for new exports, don't publish without picks.

**Refreshing these:** when the user provides a newer export of either, overwrite the matching file in `preferences/` (convert to UTF-8 first — CellarTracker exports as cp1252/Windows-1252, and reading it as UTF-8 or Latin-1 silently mangles accented producer names). There's no auto-detection of a newer file in `inbox/`/`~/Downloads` for these the way there is for the weekly xlsx — the user hands them over when they want a refresh.

**Getting the exports** (worked 2026-12-23): when the user asks, use their signed-in Chrome: `list.asp?Table=List` and `list.asp?Table=Notes` on cellartracker.com, then Export, then the red Export button. Files land in `~/Downloads` as `My Cellar.csv` and `My Tasting Notes.csv`. Each file is a download, so get their OK first; a sign-in page or block is a stop. The page shows 500 rows and the export covers only that page, so check the counts against the page heading. My Cellar now has 63 columns, including prices paid: keep only the 14 already in `preferences/cellar.csv`. Then rerun `personal_pick.py` and show the user what changed.

**Two levels (`pick_level`), rewritten 2026-12-23** after testing the old rules against the user's 223 ratings. The thresholds and their reasons are in the `personal_pick.py` docstring.
- **`loved`, solid star:** the user rated this exact wine (any vintage), averaging at or above the bar. The bar is their own overall average, rounded up. A fixed 90 was meaningless: 88% of their ratings clear it.
- **`similar`, outlined star:** they own the wine but haven't rated it (2+ bottles, or a 93+ CellarTracker score), or they rate its village, or its grape in the same country and style, clearly above their own average (3+ ratings of 2+ wines).
- A wine they rated below the bar gets no star at all.

`pick_reason` always names the vintage they know ("You gave the 2016 a 93; this is the 2000."), and `pick_rank` puts loved wines first, then nearer vintages.

**Same wine means same bottling, never just same producer.** Producer-only matching starred a $25 Bibi Graetz off a 93 for the flagship "Testamatta" (caught by the user 2026-09-24). `toolkit/test_personal_pick.py` holds that case and the others that have gone wrong; run it after any change to the matching, and add a case for each new mistake.

This is a separate signal from Step 5's `flag` — `flag` is "objectively notable," `personal_pick` is "matches your taste specifically." A lot can carry either, both, or neither. Don't fold one into the other.

A missed star is a minor annoyance; a false one undermines the whole feature — when in doubt, don't star it. Matching on producer identity alone is not matching on wine identity, the same discipline Step 3 already applies to pricing (never let a Riserva's price or rating stand in for the base bottling). Report both counts (e.g. "13 loved, 9 similar, of 219 lots") alongside the usual three numbers.

## Step 6b — Jancis Robinson scores (added 2026-12-23)

Shows Jancis Robinson's score on every lot she scored 16 or higher (out of 20), filterable and sortable. The export has no scores, but WineBid's advanced search filters by critic: `https://www.winebid.com/search?status=new&ratingCritic=16_16to&adv=1` (critic 16 = Jancis Robinson, minimum 16).

1. In the signed-in WineBid tab in Chrome, run `jr_collect.js` with the page-script tool. It reads the filtered list pages one at a time (about 34 pages, a few minutes). Poll `[jr.page, jr.total, Object.keys(jr.ids).length, jr.done, jr.stop]`. When `jr.done` is true and the ID count equals `jr.total`, run `jrSave()` and move `~/Downloads/jr16.json` to `output/<auction_date>/`.
2. **Fill the gaps.** The list page prints at most six critics per lot, so some matches show no JR score there. After `payload.json` is written, `python3 jr_badge.py payload.json output/<auction_date>/jr16.json --need-pages` prints the deal and unvalued IDs that need their own page. Set `window.jrNeed` to that list in the WineBid tab, run `jr_pages.js`, and move `~/Downloads/jr_pages.json` to `output/<auction_date>/`. Skip this when the list is empty.
3. After `personal_pick.py` has run: `python3 jr_badge.py payload.json output/<auction_date>/jr16.json output/<auction_date>/jr_pages.json` (leave the last file off if there isn't one). It refuses an incomplete list. Report the count, and how many have no score shown.
4. **If a lookup is refused, hits a bot check, or stays incomplete, stop it and don't work around it.** If step 1 failed, run `python3 jr_badge.py payload.json --missing` and publish anyway: the page ships without scores and its footer says so. If only step 2 failed, those lots show "JR ≥16". Say so in the report.

Some lots match WineBid's filter with no JR score printed anywhere, even on their own page. They stay in as "JR ≥16"; never fill in a guessed score. The user asked for the actual scores on the page (2026-12-23), which replaced the first version's yes/no badge.

## Step 6c — Special sales inside the weekly export (added 2027-01-03)

The weekly export can include lots from a special sale such as **WineBid Première**. The export doesn't mark them: they sit on the same sheet under the same "Auction Ending <Sunday>" header. But they **close earlier** (Première: Wednesday 5pm PT) and charge a **higher buyer's premium** (Première: **25%**, not 17%). Using 17% overstates every one of their discounts. On 2027-01-03, 58 of 93 deals were Première lots; at 25%, 10 fell below the cutoff and 6 more dropped a tier.

1. On the WineBid home page in the signed-in Chrome tab, look for a sale banner other than the weekly one (e.g. "WineBid Première: The Final Fête ends in 2 days (Wednesday, 5pm Pacific)"). If there isn't one, skip this step.
2. Open the banner's `/collection/...` link and run `sale_collect.js` there. It presses the page's own "Load More Wines" button until every lot is listed. Poll `[sale && sale.ids.length, sale && sale.total, sale && sale.premium_rate, sale && sale.ends]`; it downloads `sale.json`. Move it to `output/<auction_date>/sale.json`. Check that the ID count equals the total, that `premium_rate` is set, and that `ends` is a date.
3. When building the payload, give each lot whose ID is in the list its own `premium_rate` (from the file), `auction` (e.g. `"WineBid Première"`) and `ends` (`YYYY-MM-DD`). Compute its `buyer_price`, `pct_below` and tag with that rate. Weekly lots carry none of these fields and use the top-level `premium_rate`. A higher fee can only shrink a discount, so only lots that are deals at 17% need the check.
4. In the report, say how many deals are in the special sale, when it closes, and what the higher fee removed or retagged.

If the collection page is refused, shows a bot check, or the count doesn't match, stop there and don't work around it. Publish without the split, and say in the report that special-sale lots may be priced at 17% and may close early.

The dashboard shows a "<sale> · closes <day>" badge on those lots, a quick filter for the sale, the sale's fee in the lot details and the footer, and Auction / Closes / Premium columns in the CSV.

## Step 7 — Dashboard export

1. Write `payload.json` conforming to schema 4.
2. `cd toolkit && python3 build_dashboard.py ../payload.json -o ../output/WineBid_Deals_<auction_date>.html` — **always pass `-o` explicitly.** The script's built-in default path is `/mnt/user-data/outputs/...`, a leftover from a different (cloud) environment; omitting `-o` crashes with `FileNotFoundError` on a local checkout. See `known-limits.md`.
3. Writes `output/WineBid_Deals_<auction_date>.html`.
4. `node toolkit/test.js output/WineBid_Deals_<auction_date>.html` — see `known-limits.md` for the known data-shape failures on real data. Anything beyond those is a real defect.
5. Present the file.

**Never hand-write the HTML and never bypass the builder.** It refuses inconsistent payloads — reserve over $150, a `buyer_price` that isn't reserve × premium, a `pct_below` computed on the reserve, a tag disagreeing with its tier, a `wine_type` outside the six values or missing, a blank source, duplicate item IDs, a `personal_pick` that isn't a bool or has no `pick_reason` when true, a schema other than 4. Fix the payload; never work around the validator.

`sample` must be absent or false on real runs.

### Schema 4

```json
{
  "schema": 4,
  "auction_date": "2026-08-30",
  "premium_rate": 0.17,
  "generated": "2026-08-30T14:22:00Z",
  "funnel": {
    "total": 2906, "after_country": 869, "after_dessert": 853,
    "after_price": 571, "after_condition": 540,
    "valued": 0, "unvalued": 0, "deals": 0
  },
  "deals": [
    {
      "id": 10814627,
      "wine": "Domaine X Gevrey-Chambertin",
      "vintage": 2019,
      "format": "750ml",
      "region_raw": "France, Burgundy, Gevrey-Chambertin",
      "region_path": ["France", "Burgundy", "Gevrey-Chambertin"],
      "country_code": "FR",
      "wine_type": "Red",
      "qty": 2,
      "reserve": 88.0,
      "buyer_price": 102.96,
      "market": 165.0,
      "pct_below": 0.3760,
      "tag": "Good",
      "flag": "Benchmark producer",
      "personal_pick": true,
      "pick_reason": "You gave the 2016 a 94; this is the 2012.",
      "pick_level": "loved", "pick_rank": 196,
      "condition": "",
      "source": "Wine-Searcher average retail, vintage-specific",
      "source_type": "ws_vintage"
    }
  ],
  "unvalued": [
    {
      "id": 10814628, "wine": "Producer Y Cuvée Z", "vintage": 1978,
      "format": "750ml", "region_raw": "France, Loire, Chinon",
      "region_path": ["France", "Loire", "Chinon"], "country_code": "FR",
      "wine_type": "Red", "reserve": 55.0, "condition": "Scuffed label",
      "personal_pick": false, "pick_reason": "", "pick_level": "", "pick_rank": 0
    }
  ]
}
```

Field notes:
- `wine_type` — required on every deal **and** every unvalued lot. Unaccented (`Rose`, never `Rosé`) so it survives a URL hash and CSV round-trip; the dashboard renders the accent. Exactly one value, no blanks, no "Unknown".
- `pick_level` (`"loved"`, `"similar"` or `""`) / `pick_rank` (sort order) — written by `personal_pick.py`. The builder rejects a starred lot without a level.
- `personal_pick` / `pick_reason` — required on every deal and unvalued lot (Step 6). `pick_reason` is `""` when `personal_pick` is `false`, and a specific, non-empty explanation when `true` — never a generic "you might like this."
- `premium_rate` / `auction` / `ends` on a lot (Step 6c) — present only on special-sale lots: that lot's own buyer's premium, the sale's name and its closing date (`YYYY-MM-DD`). The builder checks `buyer_price` against the lot's own rate and rejects a lot with its own rate but no `auction`. Additive to schema 4.
- `jr16` (bool per lot) / `jr_score` (string on `jr16` lots, e.g. `"17.5+"`, or `""` when WineBid shows none) / `jr_checked` (bool, top level) — written by `jr_badge.py` (Step 6b). Additive to schema 4: without them the page builds with a warning and a footer note. When `jr_checked` is `true`, every lot must carry `jr16`.
- `pct_below` — decimal, measured on `buyer_price`. Schema 1 measured it on the reserve and schema 2 had no `wine_type`, which is why both are rejected outright rather than reinterpreted.
- `region_path` — `[country, region, subregion]`. Country and region mirror the export; subregion comes from the lot's item page (see Input format). Only trim whitespace and normalize diacritic and hyphen variants (Rhone → Rhône, Gevrey Chambertin → Gevrey-Chambertin). Impose no other canonical hierarchy. `region_raw` holds the full page path.
- `country_code` — ISO 3166-1 alpha-2 from `region_path[0]`.
- `source_type` — `ws_vintage`, `ws_adjacent`, `ws_allvintage`, `ws_single_retailer`, `auction`, `estimate`, `insufficient`. **`estimate` is the real-world-vs-memory flag:** it means the price came from the analyst's general knowledge, not from a retailer/auction page. The builder requires an `estimate` row's `source` to say "estimate". The dashboard shows `≈$X est.` on every such market price, labels the Market-source filter "Estimate from memory (not sourced)", offers a **Hide estimated prices** shortcut, and adds a **Price basis** column ("Sourced market price" / "Estimate (from memory)") to the Deals CSV.
- `vintage` may be `null` for NV lots; the dashboard renders NV. Common in Sparkling, not a data gap.
- `deals` holds only lots ≥ 25%. Anything with no reliable price goes in `unvalued`. A valued-but-below-cutoff lot appears in neither — see the terminology note below.

## Toolkit

`toolkit/` holds the dashboard renderer (`build_dashboard.py`, `template.html`, `app.js`, `test.js`) — it's an ordinary subdirectory of this same repo (`otplabs-io/agentic-auction-template`), not a separate clone. A plain `git pull`/`git push` at the repo root keeps it in sync with everything else; there is no `git -C toolkit pull` step anymore. Dependencies: `pip3 install -r requirements.txt` (repo root) for `pandas`/`openpyxl`, `npm install` inside `toolkit/` for `test.js`'s `jsdom` — both are pinned (`requirements.txt`, `toolkit/package.json`+lockfile) and a `SessionStart` hook installs them automatically if missing.

Do not edit `template.html` or `app.js` during a normal run. Renderer changes are a separate task, made in the repo, with `node test.js` re-run afterward **and** a real-browser check — JSDOM does not accurately model the computed-style CSS cascade (see `known-limits.md`), so a passing suite is necessary but not sufficient for a rendering change.

**Fixed 2026-08-24:** the sample-banner CSS cascade bug (`.sample-banner[hidden]` wasn't beating the author-origin `display:flex`) is resolved — `.sample-banner[hidden]{display:none!important}` is in `template.html`. `test.js`'s "sample banner visible" assertion still legitimately fails on real data (it's asserting the banner *shows*, which is only true for `sample_payload.json`); that's unrelated to the bug that was fixed and expected to keep failing.

**Redesign (2026-12-23)**, at the user's request, mainly because the phone view was hard to digest. It replaces the 2026-08 stacked-card layout, the summary metrics bar and the two Filters buttons.
- **One list, two layouts, one DOM.** Above 1180px `#grid` is a table with no sideways scroll. At 1180px and below the same `<tr>`s become three-part lines (discount, wine, money, about 93px each on a phone), and tapping a line opens `.sheet` with the opening bid, condition, price source, critic, star reason and a link to the lot. In that layout the wine-name link ignores taps so the whole line opens the details.
- **`cols` vs `show`.** In `app.js`, a view's `cols` is everything it can sort by and export; `show` is what the table prints. Vintage, region, format, star, standout and opening bid are printed inside other cells, so sort by them from the Sort menu (`#mobileSort`, now shown at every width). The CSV still has every column.
- **The bottle** is the one decorative element and it carries data: color = wine type, shape = region (`bottleShape`), level = discount by volume, so half full means half price. Sparkling also gets bubbles (`FIZZ`, and the filter dot), because its color is too close to white; keep them (user's choice, 2026-12-23). Don't add a separate swatch or discount bar back.
- **Quick filters** (tiers, JR ≥16, My picks) sit above the list. Filters that have one show as a pressed button, not as a chip.
- **Colors:** green glass for controls, wine colors only inside bottles, gold only for the user's star. Alegreya for wine names, Alegreya Sans for the rest. No all-caps labels, no monospace.
- **CellarTracker links** (2026-12-23): under the wine name in the table, and as a second button in `.sheet`. They are searches built in the page by `ctLink()` from the name and vintage, so the payload and the weekly run need nothing extra. Before changing which words `ctQuery()` removes, read the CellarTracker section of `known-limits.md`.
- The filter rail is a bottom sheet at 1180px and below (`setRail()` is the only place that opens or closes it), and the "No price found" tab is hidden when that list is empty.
- `test.js` looks cells up by `data-col`, not by column number.

**Bid marks (added 2027-01-03, at the user's request).** A bookmark button beside every wine name, and a "Mark to bid" button in the lot details, mark lots the user wants to remember to bid on. Marks live in the browser's `localStorage` under one key (`winebid-scout-marks`, keyed by lot id), so they survive reloads and the weekly republish; last week's ids simply stop matching. They are per browser: "Copy link with marks" (shown while the "To bid" filter is on) copies a `#m=<id>,<id>` link that adds the same marks in another browser, such as a phone. The "To bid" quick filter (`mk=1` in the hash) shows only marked lots, and the CSV has a "To bid" column. Nothing about marks is in the payload or the weekly run, and they never reach WineBid; WineBid's own "Track" button is separate. `test.js`'s "storage only for bid marks" check allows `localStorage` only through `MARK_KEY`, inside try/catch.

**Weekly vs special sale filter (added 2027-01-03).** When a payload has special-sale lots (Step 6c), the quick filters include "Weekly · closes <day>", which leaves them out, and "<sale> · closes <day>", which shows only them. The rail has the same choice under "Auction".

**Watchlist feature removed (2026-08-25)** at the user's request (the 2027-01-03 bid marks above are a new feature, not a revert of this one) — the `.wl` checkbox column, `state.watch`/`state.watchOnly`, the "Watchlist only" rail filter, the `w=`/`wo=` hash keys, and the "Watchlist" summary metric are all gone from `app.js`/`template.html`. `test.js` was updated to match (column-index constants shifted down one since the `_wl` column was removed; the watchlist and "Watchlist" hash-round-trip assertions were deleted rather than left to fail). If watchlisting comes back, it's a fresh feature, not a revert — nothing above was preserved commented-out.

**"Total if won" metric removed (2026-08-25)** from `buildSummary()` in `app.js`, at the user's request — and the remaining metrics became one plain sentence in the 2026-12-23 redesign.

**Renamed to "WineBid Scout" (2026-08-25)** — the masthead brand text, `<title>` (both the static `__TITLE__` replacement in `build_dashboard.py` and the runtime `document.title` in `app.js`), and browser tab title all read "WineBid Scout", not "WineBid Deals". Keep these three in sync if either changes again.

## Reporting discipline

Always state **three** numbers together: screened survivors → wines valued → deals — and split valued and deals into **sourced vs. estimated** (the payload funnel carries `estimated_lots` and `estimated_deals`). A valued-but-below-cutoff lot appears in neither the `deals` nor `unvalued` arrays, so reporting only deals-vs-unvalued invites reading `deals / (deals + unvalued)` as the coverage rate. That understates valuation coverage and overstates how many wines were never searched.

Distinguish "no reliable price found" (searched, source insufficient) from "not yet attempted — search budget exhausted" (never searched). Different facts; the note field should say which.

## Working notes

- Read `known-limits.md` before each run.
- Prefer primary sources. State uncertainty rather than guessing.
- Wine type is judgment, not lookup. Hedge conservatively (White over Orange, Red over Rose) and say so.
- After any CSV round-trip, re-apply `fillna('')` — pandas turns empty strings into NaN, which silently undercounts tagged rows. Watch `wine_type` especially: a NaN there fails the builder, which is correct but easier to fix before the build than after.
- Embedded commas in CSV note fields break `pandas.read_csv` column alignment. Fix with a post-append `csv.reader` pass detecting rows with an extra field, rejoining the overflow into column 3, then rewriting with `csv.writer`.
- Drop duplicates on lot id every time you append to the valuation store.
- Run tag calculation in the same script as price appending, so anomalies (reserves above market, implausibly wide ranges) surface before they're locked in.
- The temptation at the end of a long run is to fill a gap with a plausible-looking price. Don't. Unvalued is a legitimate outcome and the dashboard has a tab for it.

## Publishing (automatic, every run — since 2026-08-24)

This repo (`otplabs-io/agentic-auction-template`, main branch) **is** the working directory — since 2026-08-25 there is no separate copy-into-toolkit step; everything (`CLAUDE.md`, `known-limits.md`, `price_cache.csv`, `.claude/`, `toolkit/`) already lives in one clone. **As the last step of every `/execute` run**, without being asked:

1. Copy the built dashboard to `docs/index.html` (`docs/` is the Vercel project's Root Directory). Keep `docs/robots.txt` (`User-agent: *` / `Disallow: /`) and `docs/vercel.json` in place — recreate them if missing.
2. `git add -A && git commit -m "..." && git push origin main` — from the repo root. The push is the deploy: Vercel's GitHub integration builds every push to `main` as a production deployment. There is no Vercel CLI step and no token in this repo.
3. Do **not** commit or push the raw `WineBid-Download-*.xlsx` — it's WineBid's proprietary full-catalog export, not just the user's derived analysis, and redistributing it publicly is a separate copyright/ToS question the user hasn't signed off on. Keep archiving it locally to `inbox/processed/` only (already gitignored). Flag this omission in the run report so the user can override if they actually want it pushed.

**Running from anywhere (added 2026-08-25):** this repo is fully self-sufficient — `.claude/commands/execute.md`, `.claude/settings.json`, `CLAUDE.md`, `known-limits.md`, `price_cache.csv`, and `toolkit/` all travel together in one clone. To run from any device: open a Claude Code cloud session (claude.ai/code, or `claude --cloud` from any machine's CLI) connected to this repo, attach the week's downloaded `.xlsx`, and type `/execute`. Cloud sessions load `.claude/commands/`, `.claude/settings.json`, and this file the same way a local session does. The xlsx itself is never committed — grab it fresh each week (WineBid's bot detection blocks automated download; see `known-limits.md`) and hand it to whichever session (local or cloud) is running that week.

**Exposure the user has explicitly accepted (confirmed 2026-08-24):** this repo is **public**, not private, and the published dashboard has no login-wall (originally GitHub Pages, Vercel since 2026-12-07) — anyone with the URL can see the published dashboard regardless of repo visibility. Pushing `survivors.csv`/`valuations.csv`/`payload.json` here means the user's exact target lots, reserve prices, and market valuations sit in public commit history too, not just the one dashboard page. The user was asked directly and chose to proceed anyway ("push everything, public is fine") rather than making the repo private or holding back the data files. Do not re-litigate this each run — it's a settled, deliberate call. If a future user ever wants this walked back (private repo, or data files withheld), that's a new decision to ask about, not a default to assume.

Served at **https://winebid-scout.vercel.app/** (Vercel project `winebid-scout` in the `cbasiliere-9298s-projects` Hobby team, Git-connected to this repo, Root Directory `docs`, preset Other, no build step). The old GitHub Pages site (otplabs-io.github.io/agentic-auction-template) was retired 2026-12-07; don't re-enable Pages or link to it. The dashboard page itself still carries `noindex, nofollow, noarchive`, `docs/vercel.json` adds the same as an `X-Robots-Tag` header, and `docs/robots.txt` still disallows crawlers — keep all three, they just mean "don't get indexed by search engines," not "don't be public." A deploy usually goes live within a minute of the push; check the masthead auction date (or the Vercel project's Deployments tab) before assuming it failed.
