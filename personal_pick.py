#!/usr/bin/env python3
"""
Step 6 -- Personalized picks.

Stars payload.json deals and unvalued lots that match the user's own taste
history, read from two durable CellarTracker exports (see CLAUDE.md Step 6):

    preferences/cellar.csv          -- "My Cellar"
    preferences/tasting_notes.csv   -- "My Tasting Notes"

    python3 personal_pick.py payload.json

Two levels (`pick_level`), rewritten 2026-12-23:

  loved    solid star. You rated THIS WINE (same bottling, any vintage), and
           your average for it is at or above the bar. The bar is your own
           average over every rating, rounded up -- not a fixed 90, which 88%
           of this user's ratings clear.
  similar  outlined star, any one of:
           - you own this wine but haven't rated it: 2+ bottles, or 1 bottle
             with a CellarTracker score of 93+
           - you rate its village or appellation clearly above your average
           - you rate its grape, in the same country and style (red, white,
             sparkling), clearly above your average

"Clearly above" means at least 3 ratings of 2 different wines, and an average
that still beats yours by 0.75 after being pulled toward it by 3 imaginary
average ratings. That stops three 93s from counting as a preference when your
average is 92.2.

A wine you rated below the bar gets no star at all, whatever its area or grape.

Same wine means same cuvee, never just same producer. Producer-only matching
starred a $25 Bibi Graetz off a 93 for his flagship (2026-09-24), and half that
run's producer stars were the same mistake. See known-limits.md.

Vintage is not required to match, but the reason names the vintage you know,
and `pick_rank` sorts nearer vintages first.
"""
import csv, json, math, os, re, sys, unicodedata
from collections import defaultdict

PREF_DIR = 'preferences'
OWNED_CSCORE = 93       # community score that stars a single unrated bottle you own
MIN_RATINGS = 3
MIN_WINES = 2
PRIOR = 3               # imaginary ratings at your average
CLEAR_LIFT = 0.75
# Appellations so wide that a star says nothing about the lot.
BROAD_AREAS = {'champagne'}

# Words that never say WHICH bottling this is. Tier, colour and vineyard words
# (riserva, blanc, 1er, cru, grand...) are deliberately not here.
FILLER = {'igt', 'igp', 'doc', 'docg', 'doca', 'vdt', 'vino', 'tavola', 'da', 'di', 'de', 'del', 'della',
          'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'and', 'the', 'fils', 'pere', 'co',
          'rothschild'}   # Duhart-Milon(-Rothschild): sources disagree on adding the owner
HOUSE = {'chateau', 'domaine'}      # one source may drop it from the producer name
CRU_WORDS = {'1er', 'premier', 'grand', 'cru'}
REGION_ALIAS = {'tuscany': 'toscana', 'piedmont': 'piemonte', 'sicily': 'sicilia'}


def norm(s):
    s = unicodedata.normalize('NFD', s or '')
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()
    s = re.sub(r"[^\w\s]", ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def norm_area(s):
    """'Saint-Emilion Grand Cru' and 'St.-Emilion' are one place."""
    s = re.sub(r'\b(grand cru|1er cru|premier cru|docg|doc|doca|igt|igp|valley)\b', '', norm(s))
    s = re.sub(r'\bsaint\b', 'st', s)
    return re.sub(r'\s+', ' ', s).strip()


def words(s):
    return [w for w in norm(s).split() if w not in FILLER]


def place(parts):
    parts = [p.strip() for p in parts if p and p.strip()]
    ws = {w for p in parts for w in norm(p).split()}
    ws |= {REGION_ALIAS[w] for w in ws if w in REGION_ALIAS}
    return parts, ws


def color(t):
    t = norm(t)
    return 'sparkling' if 'sparkling' in t else 'red' if t.startswith('red') else 'white' if t == 'white' else ''


def load_rows(path):
    if not os.path.exists(path):
        sys.exit(f'{path} is missing. It is kept on the user\'s Mac and is not in git: '
                 f'ask for a new CellarTracker export (CLAUDE.md, Step 6).')
    with open(path, encoding='utf-8', newline='') as f:
        return list(csv.DictReader(f))


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def item(r):
    parts, ws = place((r.get('Locale') or '').split(','))
    producer = words(r.get('Producer'))
    # CellarTracker's wine name starts with the producer; what's left is the cuvee
    wine = words(r.get('Wine'))
    cuvee = set(wine[len(producer):]) if wine[:len(producer)] == producer else set(wine) - set(producer)
    v = num(r.get('Vintage'))
    return {'name': (r.get('Wine') or '').strip(), 'producer': producer, 'cuvee': cuvee,
            'parts': parts, 'place': ws, 'color': color(r.get('Type')), 'grape': norm(r.get('Varietal')),
            'grape_name': (r.get('Varietal') or '').strip(),
            'vintage': int(v) if v and 1800 < v < 2100 else None}


def build_profile():
    notes, cellar = [], []
    for r in load_rows(f'{PREF_DIR}/tasting_notes.csv'):
        rating = num(r.get('Rating'))
        # a corked/defective bottle says nothing about taste
        if r.get('Defective') != 'True' and rating and rating > 0:
            notes.append(dict(item(r), rating=rating))
    for r in load_rows(f'{PREF_DIR}/cellar.csv'):
        cellar.append(dict(item(r), bottles=int(num(r.get('Quantity')) or 1), cscore=num(r.get('CScore'))))
    mean = avg([n['rating'] for n in notes])

    area, grape = defaultdict(list), defaultdict(list)
    for n in notes:
        if not n['parts']:
            continue
        country = norm(n['parts'][0])
        for a in {norm_area(p) for p in n['parts'][2:]} - {''}:
            area[(country, a)].append(n)
        if n['grape']:
            grape[(country, n['grape'])].append(n)
    return {'notes': notes, 'cellar': cellar, 'mean': mean, 'bar': math.ceil(mean),
            'area': area, 'grape': grape}


def avg(xs):
    return sum(xs) / len(xs)


def clearly_above(items, mean):
    if len(items) < MIN_RATINGS or len({(tuple(i['producer']), frozenset(i['cuvee'])) for i in items}) < MIN_WINES:
        return False
    lift = sum(i['rating'] - mean for i in items) / (len(items) + PRIOR)
    return lift >= CLEAR_LIFT


def same_wine(lot, it):
    """Same producer and same cuvee, ignoring vintage and word order."""
    if not it['producer'] or not lot['words']:
        return False
    if lot['parts'] and it['parts'] and norm(lot['parts'][0]) != norm(it['parts'][0]):
        return False
    if {lot['color'], it['color']} == {'red', 'white'}:
        return False
    p, w = it['producer'], lot['words']
    if w[:len(p)] == p:
        rest = set(w[len(p):])
    else:
        # Same house written differently ("Pertimali ... Livio Sassetti"): every
        # producer word is present, the first distinctive word leads both names,
        # and the region agrees (Chateau Palmer is not Palmer & Co Champagne).
        core_p, core_w = [x for x in p if x not in HOUSE], [x for x in w if x not in HOUSE]
        if not core_p or not core_w or core_p[0] != core_w[0] or not set(core_p) <= set(core_w):
            return False
        if len(''.join(core_p)) < 6:
            return False
        if len(lot['parts']) < 2 or len(it['parts']) < 2 or \
                not set(norm(lot['parts'][1]).split()) & it['place']:
            return False
        rest = set(core_w) - set(core_p)
    # A word only one side has is fine if it is that side's own region name.
    # Subtract from the differences, never from both names up front.
    # CellarTracker files Burgundy under places like "Beaune 1er Cru"; there the
    # cru words are a tier, not a place. In Saint-Emilion Grand Cru they are a place.
    def own(place):
        return place if 'bordeaux' in place else place - CRU_WORDS
    extra = ((rest - it['cuvee']) - own(lot['place'])) | ((it['cuvee'] - rest) - own(it['place']))
    if extra and extra <= CRU_WORDS:
        # "Volnay Caillerets" = "Volnay 1er Cru Les Caillerets", but plain
        # "Beaune" is not "Beaune 1er Cru": a shared vineyard name is needed.
        return bool((rest & it['cuvee']) - lot['place'] - it['place'] - CRU_WORDS)
    return not extra


def fmt(x):
    return f'{x:.1f}'.rstrip('0').rstrip('.')


def join(xs):
    return xs[0] if len(xs) == 1 else ', '.join(xs[:-1]) + ' and ' + xs[-1]


def gap(lot, items):
    vs = [abs(lot['vintage'] - i['vintage']) for i in items if lot['vintage'] and i['vintage']]
    return min(vs) if vs else 50


def score(r, prof):
    """-> (level, reason, rank). level is '', 'similar' or 'loved'."""
    parts, ws = place(r.get('region_path') or [])
    lot = {'words': words(r['wine']), 'parts': parts, 'place': ws, 'vintage': r.get('vintage'),
           'color': color(r.get('wine_type'))}
    this = f"this is the {lot['vintage']}" if lot['vintage'] else 'this one is non-vintage'

    rated = [n for n in prof['notes'] if same_wine(lot, n)]
    if rated:
        if avg([n['rating'] for n in rated]) < prof['bar']:
            return '', '', 0
        said = join([f"the {n['vintage'] or 'NV'} a {fmt(n['rating'])}"
                     for n in sorted(rated, key=lambda n: -(n['vintage'] or 0))])
        same = any(n['vintage'] == lot['vintage'] for n in rated)
        return 'loved', f'You gave {said}' + ('.' if same else f'; {this}.'), 200 - min(gap(lot, rated), 99)

    owned = [c for c in prof['cellar'] if same_wine(lot, c)]
    if owned:
        n = sum(c['bottles'] for c in owned)
        cs = [c['cscore'] for c in owned if c['cscore']]
        if n >= 2 or (cs and avg(cs) >= OWNED_CSCORE):
            vs = join([str(v) for v in sorted({c['vintage'] or 'NV' for c in owned}, key=str)])
            same = any(c['vintage'] == lot['vintage'] for c in owned)
            what = f"{n} bottles of the {vs}" if n > 1 else f'the {vs}'
            tail = '' if same else f'; {this}'
            return 'similar', f"You own {what}{tail}. You haven't rated it yet.", 100 - min(gap(lot, owned), 49)

    if parts:
        country = norm(parts[0])
        mine = fmt(prof['mean'])
        # the village; or the region when it is itself an appellation (Rioja)
        for p in reversed(parts[1:]):
            a = norm_area(p)
            hits = prof['area'].get((country, a), [])
            if a not in BROAD_AREAS and clearly_above(hits, prof['mean']):
                return 'similar', (f"You average {fmt(avg([h['rating'] for h in hits]))} across {len(hits)} "
                                   f"{p} ratings, against {mine} overall."), 40
        name = ' ' + norm(r['wine']) + ' '
        for (c, g), hits in prof['grape'].items():
            if c != country or len(g) < 4 or f' {g} ' not in name:
                continue
            # still Chardonnay says nothing about a Blanc de Blancs Champagne
            hits = [h for h in hits if h['color'] == lot['color']]
            if clearly_above(hits, prof['mean']):
                return 'similar', (f"You average {fmt(avg([h['rating'] for h in hits]))} across {len(hits)} "
                                   f"{lot['color'] + ' ' if lot['color'] == 'sparkling' else ''}"
                                   f"{hits[0]['grape_name']} ratings from {parts[0]}, against {mine} overall."), 30
    return '', '', 0


def main():
    if len(sys.argv) != 2:
        sys.exit('usage: python3 personal_pick.py payload.json')
    path = sys.argv[1]
    with open(path, encoding='utf-8') as f:
        p = json.load(f)
    prof = build_profile()
    lots = p.get('deals', []) + p.get('unvalued', [])
    count = {'loved': 0, 'similar': 0}
    for r in lots:
        level, reason, rank = score(r, prof)
        r['personal_pick'], r['pick_reason'] = bool(level), reason
        r['pick_level'], r['pick_rank'] = level, rank
        if level:
            count[level] += 1
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(p, f, indent=1, ensure_ascii=False)
    print(f"personal_pick: {count['loved']} loved, {count['similar']} similar, of {len(lots)} lots "
          f"(your average {prof['mean']:.1f} over {len(prof['notes'])} ratings; bar {prof['bar']})")


if __name__ == '__main__':
    main()
