"""t9engine.py against the firmware's T9 core (tools/fw/t9.py verify).

    python3 tools/fw/t9.py verify                 # every suite
    python3 tools/fw/t9.py verify words 2000      # one suite, N random runs
    python3 tools/fw/t9.py verify show 'en 4 6 6 3 N 1 4'   # one run, both sides step by step

Suites: `lists` (every key sequence of letter keys up to 4 keys and random longer ones: the whole
candidate list, both languages), then random event runs: `words` (letters, next/previous,
clear), `punct` (with the 1 key), `space` (the 0 key and its timeout, shift), `multitap`.
Each run starts from the snapshot (empty field, Ab), compares text, cursor, the word under
composition, the selection and the status after every event, and stops at the first difference.
"""
import itertools, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import t9, t9engine  # noqa: E402

TOK = {'N': 0x11, 'P': 0x12, 'S': 0x10, '_': 0x13, 'C': 0x14, 'L': 0x15, 'R': 0x16, '0': 10}


def apply_o(o, tok):
    if tok.startswith('c') and len(tok) == 2:
        return o.char(tok[1])
    if tok == 'T':
        return o.timeout()
    if tok.startswith('m'):
        return o.command(int(tok[1:]))
    return o.key(TOK[tok] if tok in TOK else int(tok))


def apply_e(e, tok):
    if tok.startswith('c') and len(tok) == 2:
        return e.char(tok[1])
    if tok == 'T':
        return e.timeout()
    if tok.startswith('m'):
        return e.command(int(tok[1:]))
    return e.key(TOK[tok] if tok in TOK else int(tok))


def state_e(e):
    return dict(text=e.string(), cursor=e.cur, word=e.word, sel=e.sel if e.word else 0)


def state_o(o):
    s = o.state()
    return dict(text=s['text'], cursor=s['cursor'], word=s['word'], sel=s['sel'] if s['word'] else 0)


def run(o, A, lang, toks, verbose=False):
    o.reset(lang)
    e = t9engine.Engine(A, lang)
    for i, tok in enumerate(toks):
        ro = apply_o(o, tok)
        re_ = apply_e(e, tok)
        so, se = state_o(o), state_e(e)
        so['status'], se['status'] = ro, re_
        if verbose:
            print('%-4s fw %-40s %s' % (tok, so, '' if so == se else 'MINE %s' % se))
        if so != se:
            return i, so, se
    return None


SUITES = {
    'words': ('2345678923456789NNPC', 40),
    'punct': ('23456789234567891111NPC', 30),
    'space': ('2345678923456789NC00TS', 40),
    'move': ('234567892345678NPC00TLR', 40),
    'multitap': ('23456789234567890011CTS', 40),
    'learn': ('2345678923456789NNN__0TC', 50),
    'explicit': ('', 25),
}


def lists(o, A, n):
    bad = total = 0
    for lang in ('en', 'pl'):
        L = t9engine.Ldb(A[lang])
        rnd = random.Random(7)
        seqs = [''.join(p) for k in range(1, 5) for p in itertools.product('23456789', repeat=k)]
        seqs += [''.join(rnd.choice('23456789') for _ in range(rnd.randint(5, 14))) for _ in range(n)]
        for s in seqs:
            objs, words = L.candidates([t9engine.keyindex(c) for c in s])
            mine = [''.join(L.char(k, l, False) for k, l, c in ob) for ob in objs]
            o.reset(lang)
            o.key(0x10), o.key(0x10)
            got = []
            if all(o.key(int(c)) == 0 for c in s):
                first = o.text()
                got = [first]
                for _ in range(300):
                    o.key(0x11)
                    if o.text() == first:
                        break
                    got.append(o.text())
            total += 1
            if mine != got:
                bad += 1
                if bad <= 5:
                    print('  %s %s: mine %s firmware %s' % (lang, s, mine[:6], got[:6]))
    print('lists: %d key sequences (en + pl), %d differ' % (total, bad))
    return bad


def suite(o, A, name, n):
    alpha, length = SUITES[name]
    rnd = random.Random(hash(name) & 0xFFFF)
    bad = 0
    for i in range(n):
        lang = 'en' if i % 3 else 'pl'
        pre = rnd.choice([[], ['S', 'S'], ['S']])
        if name == 'multitap':
            pre = ['m2'] + pre
        toks = pre + [rnd.choice(alpha or '2') for _ in range(rnd.randint(4, length))]
        if name == 'explicit':
            toks = pre + [rnd.choice(['2', '3', '4', '6', '8', 'N', 'C', '_', 'c5', 'ca', 'cb', 'c@', 'c ']) for _ in range(rnd.randint(4, 25))]
        r = run(o, A, lang, toks)
        if r:
            bad += 1
            if bad <= 4:
                k, so, se = r
                print('  %s %s\n     at %d (%s): firmware %s\n     mine %s' % (lang, ' '.join(toks[:k + 1]), k, toks[k], so, se))
    print('%s: %d runs, %d differ' % (name, n, bad))
    return bad


def main(args):
    A = t9.load_asset()
    o = t9.Oracle()
    if args and args[0] == 'show':
        parts = args[1].split()
        run(o, A, parts[0], parts[1:], verbose=True)
        return
    n = int(args[1]) if len(args) > 1 else 1000
    names = [args[0]] if args else ['lists'] + list(SUITES)
    for name in names:
        if name == 'lists':
            lists(o, A, n)
        else:
            suite(o, A, name, n)
