#!/usr/bin/env python3
"""
Add Jancis Robinson's score to every lot she scored 16 or higher (out of 20).

WineBid's Excel export has no critic scores, but its advanced search can filter
by critic. The run reads that filtered search in Chrome (see CLAUDE.md, "Step
6b") and saves it as jr16.json:

    {"total": 832, "ids": {"10989496": "16", "10990758": "", ...}}

`total` is the wine count WineBid prints above the results; `ids` maps item ID
to the score on the list page, or "" where it shows none. The list page prints
at most six critics per lot, so some scores are only on the lot's own page;
jr_pages.js reads those into jr_pages.json ({item ID: score or ""}).

    python3 jr_badge.py payload.json jr16.json --need-pages   # IDs to look up
    python3 jr_badge.py payload.json jr16.json [jr_pages.json]
    python3 jr_badge.py payload.json --missing     # lookup blocked: no scores

Sets `jr16` (true/false) on every deal and unvalued lot, `jr_score` on the
true ones, and `jr_checked` on the payload. WineBid's filter is the authority
for the 16+ test: a lot it returns with no score printed anywhere keeps jr16
true with an empty jr_score, and the dashboard shows "JR ≥16". Never fill in a
guessed score.
"""
import json
import pathlib
import re
import sys


def load_ids(path):
    d = json.loads(pathlib.Path(path).read_text())
    total, ids = d.get('total'), d.get('ids') or {}
    if not total or len(ids) != total:
        sys.exit(f"jr16.json holds {len(ids)} lots but WineBid listed {total} -- "
                 f"incomplete read; collect it again or pass --missing")
    return {int(i): s or '' for i, s in ids.items()}


def check_scores(scores):
    low = {}
    for i, score in scores.items():
        nums = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', score)]
        if nums and max(nums) < 16:
            low[i] = score
    if low:
        sys.exit(f"{len(low)} lots show a JR score under 16 -- wrong filter? {low}")


def main(payload_path, src, extra=None):
    path = pathlib.Path(payload_path)
    p = json.loads(path.read_text())
    lots = p.get('deals', []) + p.get('unvalued', [])
    for r in lots:
        r.pop('jr16', None)
        r.pop('jr_score', None)
    if src == '--missing':
        p['jr_checked'] = False
        print("JR lookup missing: no scores; the page footer will say so")
    else:
        scores = load_ids(src)
        if extra == '--need-pages':
            print(json.dumps([r['id'] for r in lots if scores.get(int(r['id'])) == '']))
            return
        if extra:
            for i, s in json.loads(pathlib.Path(extra).read_text()).items():
                if s and scores.get(int(i)) == '':
                    scores[int(i)] = s
        check_scores(scores)
        for r in lots:
            r['jr16'] = int(r['id']) in scores
            if r['jr16']:
                r['jr_score'] = scores[int(r['id'])]
        p['jr_checked'] = True
        deals = [r for r in p.get('deals', []) if r['jr16']]
        print(f"JR 16+: {len(deals)} of {len(p.get('deals', []))} deals "
              f"({sum(1 for r in deals if not r['jr_score'])} with no score shown by WineBid; "
              f"{len(scores)} lots listed)")
    path.write_text(json.dumps(p, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    main(*sys.argv[1:])
