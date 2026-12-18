#!/usr/bin/env python3
"""Extract the firmware's text tables (English and Polish) -> assets/strings/strings.js.

    python3 tools/fw/strings.py             # write the asset
    python3 tools/fw/strings.py grep TEXT   # find a string: table, index, both languages

The language block at 0x26CFD8 holds four pointer tables, all of NUL-terminated UTF-8 strings:
    0x26E5D4  English, 1171 strings    0x26F820  Polish, 1171 strings
    0x270A6C  English, 58 short ones   0x270B54  Polish, 58 short ones (soft keys: "Menu", ...)
Index i of the English table and index i of the Polish one are the same text.
strings.js sets window.E1200_STRINGS = {en: [...], pl: [...], en_short: [...], pl_short: [...]}.
"""
import json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, 'assets', 'strings')
BLOCK = 0x26CFD8


def load():
    d = hle.cla()
    en, pl, en_s, pl_s = struct.unpack_from('<4I', d, BLOCK)

    def table(a, n):
        out = []
        for i in range(n):
            p = struct.unpack_from('<I', d, a + 4 * i)[0]
            out.append(d[p:d.index(b'\0', p)].decode('utf-8'))
        return out
    n_main, n_short = (pl - en) // 4, (pl_s - en_s) // 4
    return dict(en=table(en, n_main), pl=table(pl, n_main), en_short=table(en_s, n_short), pl_short=table(pl_s, n_short))


def main():
    s = load()
    if len(sys.argv) > 2 and sys.argv[1] == 'grep':
        q = sys.argv[2].lower()
        for t in ('en', 'en_short'):
            for i, v in enumerate(s[t]):
                if q in v.lower() or q in s[t.replace('en', 'pl')][i].lower():
                    print('%-9s %4d  %-40s %s' % (t, i, v, s[t.replace('en', 'pl')][i]))
        return
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'strings.js'), 'w', encoding='utf-8') as f:
        f.write('/* Decoded from E1200XPLD1 by tools/fw/strings.py. Samsung\'s text: local use only. */\n')
        f.write('window.E1200_STRINGS = ')
        json.dump(s, f, ensure_ascii=False, separators=(',', ':'))
        f.write(';\n')
    print('en %d, pl %d, short %d + %d' % (len(s['en']), len(s['pl']), len(s['en_short']), len(s['pl_short'])))


if __name__ == '__main__':
    main()
