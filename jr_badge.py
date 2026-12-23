#!/usr/bin/env python3
"""
Badge every lot Jancis Robinson scored 16 or higher (out of 20).

WineBid's Excel export has no critic scores, but its advanced search can filter
by critic. The run reads the item IDs from that filtered search in Chrome (see
CLAUDE.md, "Step 6b") and saves them as jr16.json:

    {"total": 832, "ids": {"10989496": "16", "10990758": "", ...}}

`total` is the wine count WineBid prints above the results; `ids` maps item ID
to the score chip on the list page, or "" where WineBid shows none.

    python3 jr_badge.py payload.json jr16.json
    python3 jr_badge.py payload.json --missing     # lookup blocked: no badges

Sets `jr16` (true/false) on every deal and unvalued lot, and `jr_checked` on the
payload. WineBid's filter is the authority for the 16+ test, so a listed lot
with no visible chip is still badged. The scores are used only as a sanity
check and never written to the payload: the dashboard is public and the scores
come from a subscription site.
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
    low = {}
    for i, score in ids.items():
        nums = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', score or '')]
        if nums and max(nums) < 16:
            low[i] = score
    if low:
        sys.exit(f"{len(low)} lots show a JR score under 16 -- wrong filter? {low}")
    return {int(i) for i in ids}, sum(1 for s in ids.values() if not s)


def main(payload_path, src):
    path = pathlib.Path(payload_path)
    p = json.loads(path.read_text())
    lots = p.get('deals', []) + p.get('unvalued', [])
    if src == '--missing':
        for r in lots:
            r.pop('jr16', None)
        p['jr_checked'] = False
        print("JR lookup missing: no badges; the page footer will say so")
    else:
        ids, unshown = load_ids(src)
        for r in lots:
            r['jr16'] = int(r['id']) in ids
        p['jr_checked'] = True
        n = sum(r['jr16'] for r in p.get('deals', []))
        print(f"JR 16+: {n} of {len(p.get('deals', []))} deals badged "
              f"({len(ids)} lots listed by WineBid, {unshown} without a visible score)")
    path.write_text(json.dumps(p, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
