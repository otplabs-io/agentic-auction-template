#!/usr/bin/env python3
"""Tests for personal_pick.py. Every wine-matching case here is a mistake that
was made once on real data, or one the 2026-12-23 rewrite was built to avoid.

    python3 test_personal_pick.py
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import personal_pick as pp

fails = 0
def ok(name, cond, got=''):
    global fails
    fails += not cond
    print(('  PASS  ' if cond else '  FAIL  ') + name + ('' if cond else f'  -> {got}'))

def ct(producer, wine, locale, typ='Red', vintage='2015', varietal=''):
    return pp.item({'Producer': producer, 'Wine': wine, 'Locale': locale, 'Type': typ,
                    'Vintage': vintage, 'Varietal': varietal})
def lot(wine, path, typ='Red', vintage=2010):
    return {'wine': wine, 'region_path': path, 'wine_type': typ, 'vintage': vintage}
def same(l, it):
    parts, ws = pp.place(l['region_path'])
    return pp.same_wine({'words': pp.words(l['wine']), 'parts': parts, 'place': ws,
                         'vintage': l['vintage'], 'color': pp.color(l['wine_type'])}, it)

BDX, TUS = ['France', 'Bordeaux', 'Pauillac'], ['Italy', 'Tuscany', 'Brunello di Montalcino']
CDP = ['France', 'Rhône Valley', 'Châteauneuf-du-Pape']
CTC = 'France, Rhône, Southern Rhône, Châteauneuf-du-Pape'
BRU = 'Italy, Tuscany, Montalcino, Brunello di Montalcino'

print('\n— same wine —')
for name, l, it in [
    ('owner added to the name', lot('Château Duhart-Milon-Rothschild', BDX),
     ct('Château Duhart-Milon', 'Château Duhart-Milon', 'France, Bordeaux, Médoc, Pauillac')),
    ('hyphens and accents', lot('Château Leoville-Las-Cases', ['France', 'Bordeaux', 'St.-Julien']),
     ct('Château Léoville Las Cases', 'Château Léoville Las Cases', 'France, Bordeaux, Médoc, Saint-Julien')),
    ('producer words in another order', lot('Pertimali Brunello di Montalcino Sassetti Livio', TUS),
     ct('Pertimali (Livio Sassetti)', 'Pertimali (Livio Sassetti) Brunello di Montalcino', BRU)),
    ('appellation repeated in one source', lot('Clos des Papes Châteauneuf-du-Pape', CDP),
     ct('Clos des Papes', 'Clos des Papes Châteauneuf-du-Pape', CTC)),
    ('IGT added in one source', lot('Isole e Olena Cepparello', ['Italy', 'Tuscany']),
     ct('Isole e Olena', 'Isole e Olena Cepparello Toscana IGT', 'Italy, Tuscany, Toscana IGT')),
    ('premier cru named in one source only', lot('Bouchard Pere et Fils Volnay Caillerets', ['France', 'Burgundy', 'Volnay']),
     ct('Bouchard Père et Fils', 'Bouchard Père et Fils Volnay 1er Cru Les Caillerets', 'France, Burgundy, Côte de Beaune, Volnay 1er Cru')),
    ('Saint-Émilion Grand Cru is a place', lot('Clos Fourtet', ['France', 'Bordeaux', 'St.-Émilion']),
     ct('Clos Fourtet', 'Clos Fourtet Saint-Émilion Grand Cru', 'France, Bordeaux, Libournais, Saint-Émilion Grand Cru')),
]:
    ok(name, same(l, it))

print('\n— different wine —')
for name, l, it in [
    ('minor bottling that reuses the flagship name', lot('Bibi Graetz/Testamatta Grilli Del Testamatta', ['Italy', 'Tuscany']),
     ct('Bibi Graetz', 'Bibi Graetz Testamatta Toscana IGT', 'Italy, Tuscany, Toscana IGT')),
    ('plain Brunello vs single vineyard', lot('Casanova di Neri Brunello di Montalcino', TUS),
     ct('Casanova di Neri', 'Casanova di Neri Brunello di Montalcino Tenuta Nuova', BRU)),
    ('Riserva vs base', lot('Pertimali Brunello di Montalcino Sassetti Livio Riserva', TUS),
     ct('Pertimali (Livio Sassetti)', 'Pertimali (Livio Sassetti) Brunello di Montalcino', BRU)),
    ('red vs white', lot('Château de Beaucastel Châteauneuf-du-Pape', CDP),
     ct('Château de Beaucastel', 'Château de Beaucastel Châteauneuf-du-Pape Blanc', CTC, 'White')),
    ('second wine', lot('Echo de Lynch-Bages', BDX),
     ct('Château Lynch-Bages', 'Château Lynch-Bages', 'France, Bordeaux, Médoc, Pauillac')),
    ('Palmer Champagne vs Château Palmer', lot('Palmer & Co Brut Rosé Solera', ['France', 'Champagne'], 'Sparkling'),
     ct('Château Palmer', 'Château Palmer', 'France, Bordeaux, Médoc, Margaux')),
    ('village vs premier cru', lot('Domaine Chanson Beaune', ['France', 'Burgundy', 'Beaune']),
     ct('Domaine Chanson', 'Domaine Chanson Beaune 1er Cru', 'France, Burgundy, Côte de Beaune, Beaune 1er Cru')),
]:
    ok(name, not same(l, it))

print('\n— levels —')
def profile(notes=(), cellar=(), mean=92.2):
    prof = {'notes': [dict(i, rating=r) for i, r in notes],
            'cellar': [dict(i, bottles=b, cscore=c) for i, b, c in cellar],
            'mean': mean, 'bar': 93, 'area': {}, 'grape': {}}
    for n in prof['notes']:
        c = pp.norm(n['parts'][0])
        for a in {pp.norm_area(p) for p in n['parts'][2:]}:
            prof['area'].setdefault((c, a), []).append(n)
        if n['grape']:
            prof['grape'].setdefault((c, n['grape']), []).append(n)
    return prof
papes = ct('Clos des Papes', 'Clos des Papes Châteauneuf-du-Pape', CTC, vintage='2017')
L = lot('Clos des Papes Châteauneuf-du-Pape', CDP, vintage=2001)
lv, why, _ = pp.score(L, profile([(papes, 96)]))
ok('rated above the bar is loved', lv == 'loved', lv)
ok('reason names both vintages', '2017 a 96' in why and '2001' in why, why)
ok('rated below the bar gets no star, even if owned', pp.score(L, profile([(papes, 90)], [(papes, 6, 95)]))[0] == '')
ok('owned and unrated is similar', pp.score(L, profile([], [(papes, 2, None)]))[0] == 'similar')
ok('one bottle with an ordinary score is not enough', pp.score(L, profile([], [(papes, 1, 91)]))[0] == '')
near, far = (pp.score(dict(L, vintage=v), profile([(papes, 96)]))[2] for v in (2016, 1990))
ok('nearer vintage ranks higher', near > far, (near, far))

def rot(n):
    return ct(f'Grower{n}', f'Grower{n} Côte-Rôtie', 'France, Rhône, Northern Rhône, Côte-Rôtie', varietal='Syrah')
CR = lot('E. Guigal Cote-Rotie Brune et Blonde', ['France', 'Rhône Valley', 'Côte-Rôtie'])
ok('village matches across the two path styles', pp.score(CR, profile([(rot(1), 95), (rot(2), 95), (rot(3), 94)]))[0] == 'similar')
ok('two ratings are not a pattern', pp.score(CR, profile([(rot(1), 97), (rot(2), 97)]))[0] == '')
ok('one wine rated three times is not a pattern', pp.score(CR, profile([(rot(1), 97)] * 3))[0] == '')
ok('average ratings are not a preference', pp.score(CR, profile([(rot(i), 93) for i in range(3)]))[0] == '')

ries = [(ct(f'G{i}', f'G{i} Riesling', 'Austria, Wachau', 'White', varietal='Riesling'), 97) for i in range(4)]
ok('grape does not cross countries', pp.score(lot('Trimbach Riesling', ['France', 'Alsace'], 'White'), profile(ries))[0] == '')
ok('grape matches in its own country', pp.score(lot('Jamek Riesling', ['Austria', 'Wachau'], 'White'), profile(ries))[0] == 'similar')
chard = [(ct(f'G{i}', f'G{i} Meursault', 'France, Burgundy, Côte de Beaune, Meursault', 'White', varietal='Chardonnay'), 97) for i in range(4)]
ok('still Chardonnay does not star a Champagne',
   pp.score(lot('Guiborat Prisme Chardonnay', ['France', 'Champagne'], 'Sparkling'), profile(chard))[0] == '')

print(f"\n{'all passed' if not fails else str(fails) + ' FAILED'}")
sys.exit(bool(fails))
