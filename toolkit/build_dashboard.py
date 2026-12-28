#!/usr/bin/env python3
"""
Build the WineBid dashboard: one self-contained HTML file.

Schema 3: every lot carries wine_type -- the analyst's judgment of what is in
the bottle (Red, White, Rose, Sparkling, Dessert, Orange), rendered as a colour
swatch and filterable in the rail. It is required rather than optional so a
week where the classification was skipped fails here instead of shipping a
column of blanks.

Schema 2 kept pct_below on buyer_price (reserve + buyer's premium) rather than
on the reserve, and schema 1 measured it on the reserve. Both are rejected
rather than silently reinterpreted: a v2 payload has no wine_type, and in v1
the same field name means a different number.

Schema 4 adds `personal_pick` (bool, required on every deal and unvalued lot)
and `pick_reason` (string, required and non-empty when personal_pick is true)
-- see personal_pick.py and CLAUDE.md's "Personalized picks" step. A schema-3
payload has neither field, so it's rejected rather than treated as "no picks."

`jr16` (bool per lot), `jr_score` (string, on jr16 lots) and the top-level
`jr_checked` are additive to schema 4:
jr_badge.py writes them. A payload without them still builds, with a warning
and a line in the page footer, because a blocked critic lookup must not hold
up the weekly publish. If jr_checked is true, every lot has to carry jr16.

    python3 build_dashboard.py payload.json [-o output.html]

Reads a schema-3 payload, injects it plus the app JS and the flag font subset
into template.html, and writes a single file. Validates the payload first --
a malformed payload should fail here, loudly, rather than render a broken page.
"""
import json, re, sys, argparse, datetime, pathlib

HERE = pathlib.Path(__file__).resolve().parent

DEAL_REQ = ['id','wine','vintage','format','region_path','country_code',
            'reserve','buyer_price','market','pct_below','tag','source','source_type',
            'wine_type','personal_pick']
UNVAL_REQ = ['id','wine','vintage','format','region_path','country_code','reserve',
             'wine_type','personal_pick']
TAGS = {'Good','Great','Steal'}
SRC_TYPES = {'ws_vintage','ws_adjacent','ws_allvintage','ws_single_retailer','auction','estimate'}
# Judged from the wine itself, not read off a column in the export. 'Rose' is
# stored unaccented so it survives a URL hash and a CSV round-trip unmangled;
# the dashboard renders it as Rose with the accent.
WINE_TYPES = {'Red','White','Rose','Sparkling','Dessert','Orange'}


def sale_errors(r, rate):
    """A lot from a special sale (e.g. WineBid Première, added 2027-01-03) carries
    its own premium_rate, an auction name and an ends date (YYYY-MM-DD); its
    buyer_price is checked against its own rate. Weekly lots carry none of them."""
    e = []
    lr = r.get('premium_rate')
    if lr is not None and not (isinstance(lr, (int, float)) and 0 <= lr < 1):
        e.append(f"premium_rate must be a fraction such as 0.25, got {lr!r}")
    if lr is not None and lr != rate and not str(r.get('auction', '')).strip():
        e.append(f"has its own premium_rate {lr} but no auction name -- say which sale charges it")
    if r.get('auction') is not None and not str(r.get('auction')).strip():
        e.append("auction is blank -- leave it out for weekly lots")
    ends = r.get('ends')
    if ends is not None and not re.match(r'^\d{4}-\d\d-\d\d', str(ends)):
        e.append(f"ends must be a YYYY-MM-DD date, got {ends!r}")
    return e


def validate(p):
    errs, warns = [], []
    if p.get('schema') != 4:
        errs.append(f"schema must be 4, got {p.get('schema')!r} "
                    f"(v3 carries no personal_pick; v2 carries no wine_type; "
                    f"v1 also measured pct_below on the reserve rather than the buyer price)")
    rate = p.get('premium_rate')
    if not isinstance(rate, (int, float)) or not (0 <= rate < 1):
        errs.append(f"premium_rate must be a fraction such as 0.17, got {rate!r}")
        rate = 0.17
    if not p.get('auction_date'):
        warns.append("no auction_date -- the header and CSV filename will be vague")

    for i, r in enumerate(p.get('deals', [])):
        where = f"deals[{i}] (id={r.get('id')})"
        for k in DEAL_REQ:
            if k not in r:
                errs.append(f"{where}: missing {k}")
        if r.get('tag') not in TAGS:
            errs.append(f"{where}: tag {r.get('tag')!r} not in {sorted(TAGS)}")
        if r.get('source_type') not in SRC_TYPES:
            errs.append(f"{where}: source_type {r.get('source_type')!r} not recognised")
        if r.get('wine_type') not in WINE_TYPES:
            errs.append(f"{where}: wine_type {r.get('wine_type')!r} not in "
                        f"{sorted(WINE_TYPES)} -- every lot needs a judged type")
        rp = r.get('region_path')
        if not isinstance(rp, list) or not rp:
            errs.append(f"{where}: region_path must be a non-empty list")
        errs.extend(f"{where}: {e}" for e in sale_errors(r, rate))
        lot_rate = r.get('premium_rate', rate)
        if not isinstance(lot_rate, (int, float)): lot_rate = rate
        res, buy = r.get('reserve'), r.get('buyer_price')
        mkt, pb = r.get('market'), r.get('pct_below')
        if isinstance(res, (int, float)) and res > 150:
            errs.append(f"{where}: reserve {res} exceeds the $150 cap")
        if all(isinstance(x, (int, float)) for x in (res, buy)):
            expect = res * (1 + lot_rate)
            if abs(expect - buy) > 0.01:
                errs.append(f"{where}: buyer_price {buy} != reserve {res} "
                            f"+ {lot_rate:.0%} premium ({expect:.2f})")
        if all(isinstance(x, (int, float)) for x in (buy, mkt, pb)) and mkt:
            calc = (mkt - buy) / mkt
            if abs(calc - pb) > 0.005:
                errs.append(f"{where}: pct_below {pb:.4f} != computed {calc:.4f} "
                            f"(must be measured on buyer_price, not reserve)")
            if pb < 0.25:
                errs.append(f"{where}: pct_below {pb:.3f} is under the 25% cutoff")
            tier = 'Steal' if pb >= 0.55 else 'Great' if pb >= 0.40 else 'Good'
            if r.get('tag') != tier:
                errs.append(f"{where}: tag {r.get('tag')!r} should be {tier!r} at {pb:.1%}")
        if not str(r.get('source', '')).strip():
            errs.append(f"{where}: source is blank -- every price must name its origin")
        if r.get('source_type') == 'estimate' and 'estimate' not in str(r.get('source', '')).lower():
            errs.append(f"{where}: source_type 'estimate' but source does not say 'estimate' -- "
                        f"memory-based prices must be labelled as such")
        if 'personal_pick' in r and not isinstance(r.get('personal_pick'), bool):
            errs.append(f"{where}: personal_pick must be true/false, got {r.get('personal_pick')!r}")
        if r.get('personal_pick') and not str(r.get('pick_reason', '')).strip():
            errs.append(f"{where}: personal_pick is true but pick_reason is blank")
        if r.get('personal_pick') and r.get('pick_level') not in ('loved', 'similar'):
            errs.append(f"{where}: personal_pick is true but pick_level is {r.get('pick_level')!r} "
                        f"-- rerun personal_pick.py")

    for i, r in enumerate(p.get('unvalued', [])):
        where = f"unvalued[{i}] (id={r.get('id')})"
        errs.extend(f"{where}: {e}" for e in sale_errors(r, rate))
        for k in UNVAL_REQ:
            if k not in r:
                errs.append(f"{where}: missing {k}")
        if 'wine_type' in r and r.get('wine_type') not in WINE_TYPES:
            errs.append(f"{where}: wine_type {r.get('wine_type')!r} not in "
                        f"{sorted(WINE_TYPES)} -- every lot needs a judged type")
        if 'personal_pick' in r and not isinstance(r.get('personal_pick'), bool):
            errs.append(f"{where}: personal_pick must be true/false, got {r.get('personal_pick')!r}")
        if r.get('personal_pick') and not str(r.get('pick_reason', '')).strip():
            errs.append(f"{where}: personal_pick is true but pick_reason is blank")
        if r.get('personal_pick') and r.get('pick_level') not in ('loved', 'similar'):
            errs.append(f"{where}: personal_pick is true but pick_level is {r.get('pick_level')!r} "
                        f"-- rerun personal_pick.py")

    if p.get('jr_checked') is True:
        for r in p.get('deals', []) + p.get('unvalued', []):
            if not isinstance(r.get('jr16'), bool):
                errs.append(f"id={r.get('id')}: jr_checked is true but jr16 is "
                            f"{r.get('jr16')!r} -- run jr_badge.py")
            score = r.get('jr_score', '')
            if r.get('jr16') and not isinstance(r.get('jr_score'), str):
                errs.append(f"id={r.get('id')}: jr16 is true but jr_score is "
                            f"{r.get('jr_score')!r} -- use '' when WineBid shows none")
            elif score and not re.fullmatch(r'(1[6-9]|20)(\.\d)?(-(1[6-9]|20)(\.\d)?)?\+?', score):
                errs.append(f"id={r.get('id')}: jr_score {score!r} is not a 16-20 score")
    else:
        warns.append("no Jancis Robinson lookup (jr_checked) -- page ships without "
                     "JR badges and says so in the footer")
        if any(r.get('jr16') for r in p.get('deals', []) + p.get('unvalued', [])):
            errs.append("jr16 badges present but jr_checked is not true")

    ids = [r['id'] for r in p.get('deals', []) + p.get('unvalued', []) if 'id' in r]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        errs.append(f"duplicate item ids: {sorted(dupes)}")
    return errs, warns


def build(payload_path, out_path):
    p = json.loads(pathlib.Path(payload_path).read_text())
    errs, warns = validate(p)
    for w in warns:
        print(f"  warn: {w}")
    if errs:
        print(f"\n{len(errs)} problem(s) -- nothing written:\n", file=sys.stderr)
        for e in errs[:40]:
            print(f"  {e}", file=sys.stderr)
        if len(errs) > 40:
            print(f"  ... and {len(errs)-40} more", file=sys.stderr)
        sys.exit(1)

    p.setdefault('generated', datetime.datetime.now(datetime.timezone.utc)
                 .replace(microsecond=0).isoformat().replace('+00:00', 'Z'))

    html = (HERE / 'template.html').read_text()
    app = (HERE / 'app.js').read_text()
    font = (HERE / 'flags_b64.txt').read_text().strip()

    # </script> inside the JSON island would close the tag early
    data = json.dumps(p, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')

    html = html.replace('__TITLE__', 'WineBid Scout')
    html = html.replace('__FONT__', font)
    html = html.replace('__PAYLOAD__', data)
    html = html.replace('__APP__', app)

    out = pathlib.Path(out_path)
    out.write_text(html, encoding='utf-8')
    kb = out.stat().st_size / 1024
    print(f"  {out}  ({kb:.0f} KB, {len(p.get('deals',[]))} deals, "
          f"{len(p.get('unvalued',[]))} unvalued)")
    return out


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('payload')
    ap.add_argument('-o', '--out', default=None)
    a = ap.parse_args()
    p = json.loads(pathlib.Path(a.payload).read_text())
    default = f"/mnt/user-data/outputs/WineBid_Deals_{p.get('auction_date','undated')}.html"
    build(a.payload, a.out or default)
