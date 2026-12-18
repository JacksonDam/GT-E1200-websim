"""The phone's T9 engine, re-implemented on the decoded LDBs (assets/t9/t9.js, tools/fw/t9.py).

Written to port line by line to TypeScript: plain classes, integers and lists, no Python
tricks the port would have to guess at. Everything here was checked against the firmware's own
T9 core under unicorn (tools/fw/t9.py verify); what is not matched is listed in t9.py's report.

    e = Engine(asset, 'en')     # asset: the parsed window.E1200_T9
    e.key(4); e.key(6); e.key(6); e.key(3)    -> e.text == 'Good'
    e.key(NEXT)                               -> 'Home'

Keys are the T9 core's: 1-9 and 10 (the 0 key), SHIFT 0x10, NEXT 0x11, PREV 0x12, SPACE 0x13,
CLEAR 0x14, LEFT 0x15, RIGHT 0x16. Each call returns the core's status (0 ok, 3 nothing to
delete, 4/5 cursor at the start/end, 7 key rejected: no word).
"""
import base64

SHIFT, NEXT, PREV, SPACE, CLEAR, LEFT, RIGHT = 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16
# aux byte per character (the core's own layout): low nibble the key index (0 = key 1 .. 9 = key 0)
EXPLICIT, UPPER, START, CHOSEN = 0x80, 0x40, 0x20, 0x10


def keyindex(c):
    """'1'..'9','0' -> 0..9"""
    return 9 if c == '0' else ord(c) - ord('1')


class Reader:
    """The LDB readers: nibble stream (0x58D26), threshold integers (0x25FE8), child masks
    (0x589B2), instructions (0x58624 + 0x247BC), pointers (0x58888)."""

    def __init__(self, data, f):
        self.d = data
        self.f = f
        self.pos = 0

    def nib(self):
        b = self.d[self.pos >> 1]
        v = (b >> 4) if (self.pos & 1) == 0 else (b & 15)
        self.pos += 1
        return v

    def be16(self, off):
        return (self.d[off] << 8) | self.d[off + 1]

    def le16(self, off):
        return self.d[off] | (self.d[off + 1] << 8)

    def le32(self, off):
        return self.le16(off) + self.le16(off + 2) * 65536

    def thr(self, v, t):
        i = 0
        while i < 3 and v >= t[i]:
            v = self.nib() + ((v - t[i]) << 4)
            i += 1
        while i > 0:
            i -= 1
            v += t[i]
        return v & 0xFFFF

    def mask(self):
        f = self.f
        v = self.thr(self.nib(), f['thmask'])
        if v == f['maskesc']:
            m = 0
            for _ in range(f['nmasknib']):
                m = (m << 4) + self.nib()
            return m & 0xFFFF
        w = self.be16(f['masks'] + ((3 * v - (v & 1)) >> 1))
        return (w & 0xFFF) if (v & 1) else (w >> 4)

    def instr(self, used):
        """-> (last, parent, letter); used: list of 64 booleans (pairs taken in this node)"""
        f = self.f
        v = self.nib()
        last = (v & 8) != 0
        x = v & 7
        if f['split']:
            x &= 3
        x = self.thr(x, f['thinstr'])
        if x == f['instresc']:
            a = self.nib() << 4
            a = (a + self.nib()) & 0x1F
            b = self.nib()
            return last, a, b
        idx = x - 1 if x > f['instresc'] else x
        # the idx-th pair not yet used in this node (0x247BC tracks the first 64; past them
        # every pair counts as unused)
        p = 0
        n = 0
        while p < 64:
            if not used[p]:
                if n == idx:
                    break
                n += 1
            p += 1
        if p < 64:
            used[p] = True
        else:
            p = 64 + idx - n
        w = self.be16(f['instr'] + 2 * p)
        return last, w & 0xFF, w >> 8

    def node(self):
        used = [False] * 64
        out = []
        while True:
            last, a, b = self.instr(used)
            out.append((a, b))
            if last:
                return out

    def pointer(self):
        f = self.f
        n = self.nib()
        if n == 0:
            return 0
        if n <= f['nptr0']:
            return f['base'] + self.le32(f['ptr0'] + 4 * (n - 1))
        x = self.thr(n - f['nptr0'] - 1, f['thx'])
        y = self.thr(self.nib(), f['thy'])
        g = f['ptrg'] + 6 * x
        return f['base'] + self.le32(g + 2) + self.le16(g) * y


class Ldb:
    """One language database: the trie walk (0x1E73E) and what the core derives from it."""

    def __init__(self, lang_data):
        self.f = lang_data['f']
        self.data = base64.b64decode(lang_data['ldb'])
        self.r = Reader(self.data, self.f)
        self.punct = lang_data['f']['punctchars']

    def perm(self, prevkey, prevletter, key, letter):
        """the context-dependent letter order (0x58D76)"""
        f = self.f
        if prevkey < 0 or letter > 3 or prevletter > 3:
            return letter
        if (f['nopermkeys'] >> prevkey) & 1 or (f['nopermkeys'] >> key) & 1:
            return letter
        b = self.data[f['prob'] + (prevkey - f['permkey0']) * 4 * f['permstride'] + prevletter * f['permstride'] + key - f['permkey0']]
        return (b >> (2 * letter)) & 3

    def char(self, key, letter, upper):
        f = self.f
        return chr(self.r.le16((f['t9up'] if upper else f['t9lo']) + 2 * (f['keystart'][key] + letter)))

    def walk(self, keys):
        """-> (nodes along the key sequence, the reader positioned after the last node, the
        number of siblings after it), or None when a key has no child"""
        r = self.r
        f = self.f
        r.pos = f['base']
        nodes = []
        after = 0
        for d in range(len(keys)):
            k = keys[d]
            m = r.mask()
            if not (m >> k) & 1:
                return None
            nk = 0
            for i in range(f['nkeys']):
                if (m >> i) & 1:
                    nk += 1
            idx = 1
            for x in range(k):
                if (m >> x) & 1:
                    idx += 1
                    r.node()
                    r.pointer()
            nodes.append(r.node())
            after = nk - idx
            if d < len(keys) - 1:
                p = r.pointer()
                if p:
                    r.pos = p
                else:
                    for i in range(after):
                        r.node()
                        r.pointer()
        return nodes, after

    def candidates(self, keys):
        """-> (objects, words): the valid objects at the end of the key sequence, each a list of
        (key, letter, None) cells, and how many of them count as complete words (0x394FA: up to the
        last object nothing continues)"""
        if len(keys) == 0 or len(keys) > 32:
            return [], 0
        w = self.walk(keys)
        if w is None:
            return [], 0
        nodes, after = w
        prev = [[]]
        n = 0x20
        for i in range(len(keys)):
            k = keys[i]
            node = nodes[i]
            c = 0
            for (a, b) in node:
                if a < n:
                    c += 1
                else:
                    break
            cur = []
            for j in range(c):
                a, b = node[j]
                par = prev[a] if i > 0 else []      # the first level has no parent
                pk = par[-1][0] if i > 0 else -1
                pl = par[-1][1] if i > 0 else 0
                cur.append(par + [(k, self.perm(pk, pl, k, b), None)])
            prev = cur
            n = c
            if c == 0:
                return [], 0
        # which of the valid objects have a continuation: the parents used by the child block
        r = self.r
        p = r.pointer()
        if p:
            r.pos = p
        else:
            for i in range(after):
                r.node()
                r.pointer()
        m = r.mask()
        cont = 0
        for i in range(self.f['nkeys']):
            if (m >> i) & 1:
                for (a, b) in r.node():
                    if a < 32:
                        cont |= 1 << a
                r.pointer()
        words = 0
        for i in range(n - 1, -1, -1):
            if not (cont >> i) & 1:
                words = i + 1
                break
        return prev, words


class Udb:
    """The user database (the core keeps it at 0xA80769E8, 1 KB, outside the field info, so it
    outlives an editor): every word kept by a learning commit (space 0x13, word left/right,
    the commit commands, an explicit space) counts one use. In a later candidate list the used
    words of that key sequence come first, most used first, ties in LDB order (words the LDB
    does not know, i.e. spelled ones, before LDB words on a tie); prefixes of spelled words are
    offered after everything else for shorter sequences. Not modelled: its 1 KB capacity
    (what is dropped when full) and any ageing of counts."""

    def __init__(self):
        self.entries = []      # dicts: keys (list), word (lower case str), count, cells

    def use(self, keys, word, cells):
        for e in self.entries:
            if e['keys'] == keys and e['word'] == word:
                e['count'] += 1
                return
        self.entries.append({'keys': list(keys), 'word': word, 'count': 1, 'cells': cells})


class Engine:
    """The editing state the T9 core keeps in its field info: the text and one aux byte per
    character, the cursor, the word under composition (the `word` characters before the
    cursor), the selection in its candidate list, the shift state and the multitap state."""

    def __init__(self, asset, lang='en', maxlen=70, udb=None):
        self.asset = asset
        self.udb = udb if udb is not None else Udb()
        self.maxlen = maxlen
        self.text = []
        self.aux = []
        self.cur = 0
        self.word = 0
        self.sel = 0
        self.lst = []
        self.shift = 1          # bit 0 shift (next letter upper), bit 1 caps lock: starts Ab
        self.multitap = False   # the core's multitap mode (command 2 on, 1 off)
        self.pending = False    # a multitap character waits for its timeout
        self.mtkey = -1
        self.mtidx = 0
        self.set_language(lang)

    def set_language(self, lang):
        self.lang = lang
        self.ldb = Ldb(self.asset[lang])
        self.mt = self.asset[lang]['mt']
        self.mtup = self.asset[lang]['mtup']

    # ---- helpers -------------------------------------------------------------------------
    def string(self):
        return ''.join(self.text)

    def cell_char(self, cell, upper):
        key, letter, ch = cell
        if ch is not None:
            return ch
        return self.ldb.char(key, letter, upper)

    def render(self, cells, start):
        """characters of a candidate placed at text position `start` (case from the aux bytes)"""
        out = []
        for i in range(len(cells)):
            up = (self.aux[start + i] & UPPER) != 0 if start + i < len(self.aux) else False
            out.append(self.cell_char(cells[i], up))
        return out

    def comp_keys(self):
        s = self.cur - self.word
        return [self.aux[i] & 15 for i in range(s, self.cur)]

    def lower(self, cells):
        return ''.join(self.cell_char(c, False) for c in cells).lower()

    # ---- the candidate list of the word under composition (0x3394C) ------------------------
    def punct_list(self):
        """the punctuation key alone: the LDB's punctuation list, then the rest of the key's
        objects"""
        objs, words = self.ldb.candidates([0])
        out = [[(0, -1, ch)] for ch in self.ldb.punct]
        seen = set(self.lower(o) for o in out)
        for o in objs:
            if self.lower(o) not in seen:
                seen.add(self.lower(o))
                out.append(o)
        return out, len(self.ldb.punct)

    def build(self, keys, fixed, comp_text):
        """the candidate list (0x3394C), filtered by what the word must keep; None: split"""
        out = self.build_raw(keys, fixed, comp_text)
        if out is None or not fixed:
            return out
        kept = []
        for o in out:
            lo = self.lower(o)
            ok = True
            for (i, ch) in fixed:
                if i >= len(lo) or lo[i] != ch:
                    ok = False
            if ok:
                kept.append(o)
        if not kept:
            return None               # nothing keeps the fixed characters: split
        return kept

    def build_raw(self, keys, fixed, comp_text):
        """-> list of candidates (cell lists) or None (no match: split the word)"""
        objs, words = self.ldb.candidates(keys)
        if fixed:
            objs2 = []
            for o in objs:
                lo = self.lower(o)
                ok = True
                for (i, ch) in fixed:
                    if i >= len(lo) or lo[i] != ch:
                        ok = False
                if ok:
                    objs2.append(o)
            words = 0 if len(objs2) < len(objs) else words
            objs = objs2
        n = len(keys)
        out = []
        seen = set()

        def add(o):
            s = self.lower(o)
            if s not in seen:
                seen.add(s)
                out.append(o)
        if keys[n - 1] == 0:
            i0 = n - 1
            while i0 > 0 and keys[i0 - 1] == 0:
                i0 -= 1
            if n == 1:
                pl, first = self.punct_list()
                for o in pl:
                    add(o)
                return out
            if i0 == 0:
                if not objs:
                    return None    # punctuation keys the LDB has no object for: split
                i0 = n - 1         # a run of punctuation keys: the last one against the others
            elif n - i0 > 1:
                return None        # a word and two or more punctuation keys: split
            elif 0 in keys[1:i0] and not objs:
                return None        # punctuation inside the word too, and no object: split
            prefix = self.prefix_cells(keys[:i0], comp_text)
            if n - i0 == 1:
                pl, first = self.punct_list()
            else:
                pl = self.build(keys[i0:], [], None if comp_text is None else comp_text[i0:]) or []
                first = len(pl)
            for o in objs[:words]:
                add(o)
            for o in pl[:first]:
                add(prefix + o)
            for o in objs[words:]:
                add(o)
            for o in pl[first:]:
                add(prefix + o)
            return out
        if 0 in keys:
            if not objs:
                return None
            i1 = n
            while keys[i1 - 1] != 0:
                i1 -= 1
            i0 = i1 - 1
            while i0 > 0 and keys[i0 - 1] == 0:
                i0 -= 1
            for o in objs:
                add(o)
            prefix = self.prefix_cells(keys[:i0], comp_text)
            tail, w2 = self.ldb.candidates(keys[i0:])
            best = self.joined(keys[i0:i1], None if comp_text is None else comp_text[i0:i1])
            xobjs, w3 = self.ldb.candidates(keys[i1:])
            for o in tail:
                add(prefix + o)
            for o in xobjs:
                add(prefix + best + o)
            return out
        if not objs and 9 in keys and len(keys) > 1:
            return None               # a 0-key character inside the word: split like punctuation
        if self.udb.entries:
            learned = []
            for i in range(len(objs)):
                for e in self.udb.entries:
                    if e['keys'] == keys and e['word'] == self.lower(objs[i]):
                        learned.append((-e['count'], i, objs[i]))
            for e in self.udb.entries:
                if e['keys'] == keys:
                    known = False
                    for o in objs:
                        if self.lower(o) == e['word']:
                            known = True
                    if not known:
                        learned.append((-e['count'], -1, e['cells']))
            learned.sort(key=lambda t: (t[0], t[1]))
            for t in learned:
                add(t[2])
        for o in objs:
            add(o)
        for e in self.udb.entries:
            if len(e['keys']) > n and e['keys'][:n] == keys:
                add(e['cells'][:n])
        return out

    def prefix_cells(self, keys, comp_text):
        """the part of the word before its last punctuation run: as shown (while typing), or
        settled afresh (comp_text None: after a clear)"""
        if comp_text is None:
            return self.settle(keys, None)
        return [(keys[i], -1, comp_text[i]) for i in range(len(keys))]

    def joined(self, keys, text):
        """a punctuation run as it joins a following word: one key gives the LDB's joining
        character (English '.', Polish '-'), more keys their first candidate"""
        if len(keys) == 1:
            return [(0, -1, chr(self.ldb.f['joinpunct']))]
        p = self.build(keys, [], text) or []
        return p[0] if p else []

    def settle(self, keys, text):
        """the text a part of the word settles on when the word is split after it"""
        n = len(keys)
        if n == 0:
            return []
        if keys[n - 1] == 0:
            i0 = n - 1
            while i0 > 0 and keys[i0 - 1] == 0:
                i0 -= 1
            if i0 > 0:
                w = self.build(keys[:i0], [], None if text is None else text[:i0]) or []
                return (w[0] if w else []) + self.joined(keys[i0:], None if text is None else text[i0:])
            return self.joined(keys, text)
        p = self.build(keys, [], text) or []
        return p[0] if p else []

    def place(self, cells):
        s = self.cur - self.word
        chars = self.render(cells, s)
        self.text[s:self.cur] = chars

    # ---- keys -----------------------------------------------------------------------------
    def key(self, k):
        if k == SHIFT:
            if self.pending:
                self.commit_pending()
            self.shift = {0: 1, 1: 2, 2: 0, 3: 0}[self.shift]
            return 0
        if k == NEXT or k == PREV:
            return self.cycle(1 if k == NEXT else -1)
        if k == CLEAR:
            return self.clear()
        if k == SPACE:
            return self.space()
        if k == LEFT or k == RIGHT:
            return self.move_word(k == LEFT)
        if 1 <= k <= 10:
            if self.multitap or k == 10:
                return self.mt_key(k - 1)
            return self.t9_key(k - 1)
        return 1

    def new_char_flags(self, key):
        f = key
        if self.shift & 3:
            f |= UPPER
        return f

    def t9_key(self, kidx):
        if self.pending:
            self.commit_pending()
        if len(self.text) >= self.maxlen or self.word >= 64:
            return 6
        # the character before gets CHOSEN when the user picked another candidate before a
        # punctuation key (0x229B0)
        if self.cur > 0 and self.word > 0:
            prevkey = self.aux[self.cur - 1]
            punct = (kidx == 0) or ((prevkey & 15) == 0) or (prevkey & EXPLICIT)
            if punct and self.sel > 1:
                self.aux[self.cur - 1] |= CHOSEN
            else:
                self.aux[self.cur - 1] &= ~CHOSEN & 0xFF
        flags = self.new_char_flags(kidx)
        if self.word == 0:
            flags |= START
        save = (list(self.text), list(self.aux), self.cur, self.word, self.sel, list(self.lst))
        self.text.insert(self.cur, '?')
        self.aux.insert(self.cur, flags)
        self.cur += 1
        self.word += 1
        keys = self.comp_keys()
        s = self.cur - self.word
        lst = self.build(keys, self.fixed_text(s), self.text[s:self.cur])
        if lst is None:
            lst = self.split(keys)
        if self.shift == 1:
            self.shift = 0            # a rejected key still uses up the shift
        if not lst:
            self.text, self.aux, self.cur, self.word, self.sel, self.lst = save
            return 7
        self.lst = lst
        self.sel = 1
        self.place(lst[0])
        return 0

    def fixed_text(self, s):
        """what the word under composition must keep: every character up to its last CHOSEN
        one, and its explicit characters, as (position in the word, lower-case character)"""
        last = -1
        for i in range(s, self.cur - 1):
            if self.aux[i] & CHOSEN:
                last = i
        out = []
        for i in range(s, self.cur):
            if i <= last or (self.aux[i] & EXPLICIT):
                out.append((i - s, self.text[i].lower()))
        return out

    def split(self, keys):
        """no candidate for the whole word (0x1ECBE): the word restarts after the last
        punctuation run's start, else after the run, else at the last key; what goes before it
        is settled on its own first candidate (unless the user chose it)"""
        n = len(keys)
        s = self.cur - self.word
        i1 = n
        while i1 > 0 and keys[i1 - 1] != 0:
            i1 -= 1
        i0 = i1
        while i0 > 0 and keys[i0 - 1] == 0:
            i0 -= 1
        starts = []
        if i1 > 0 and not (self.aux[s + i1 - 1] & CHOSEN):
            if i0 > 0:
                starts.append(i0)
        if 0 < i1 < n:
            starts.append(i1)
        if n - 1 not in starts:
            starts.append(n - 1)
        for st in starts:
            sub = keys[st:]
            lst = self.build(sub, [], self.text[s + st:self.cur])
            if lst:
                chosen = False
                for i in range(s, s + st):
                    if self.aux[i] & (CHOSEN | EXPLICIT):
                        chosen = True
                if not chosen:
                    pre = self.settle(keys[:st], self.text[s:s + st])
                    if pre:
                        self.text[s:s + st] = self.render(pre, s)
                self.word = n - st
                self.aux[self.cur - self.word] |= START
                return lst
        return []

    def is_sep(self, i):
        return self.text[i] == ' ' or self.text[i] == '\n'

    def reactivate(self):
        """next/previous with no word under composition: the word before the cursor, else the
        one after it, becomes the composition again (the cursor goes to its end), its candidate
        list rebuilt from its keys and the selection set to where its text is in that list"""
        if self.cur > 0 and not self.is_sep(self.cur - 1):
            s = self.cur - 1
            while not self.word_start(s):
                s -= 1
            if self.reactivate_span(s, self.cur):
                return 0
        if self.cur < len(self.text) and not self.is_sep(self.cur):
            e = self.cur + 1
            while e < len(self.text) and not self.is_sep(e) and not (self.aux[e] & START):
                e += 1
            if self.reactivate_span(self.cur, e):
                return 0
        return 7

    def reactivate_span(self, s, e):
        keys = [self.aux[i] & 15 for i in range(s, e)]
        lst = self.build(keys, [], self.text[s:e]) or []
        want = ''.join(self.text[s:e]).lower()
        for i in range(len(lst)):
            if self.lower(lst[i]) == want:
                self.cur = e
                self.word = e - s
                self.lst = lst
                self.sel = i + 1
                return True
        return False

    def cycle(self, d):
        if self.pending:
            self.commit_pending()
        if self.word == 0:
            return self.reactivate()
        if not self.lst:
            return 7
        n = len(self.lst)
        self.sel = (self.sel - 1 + d) % n + 1
        self.place(self.lst[self.sel - 1])
        return 0

    def clear(self):
        self.shift &= 2               # clear drops a pending shift, even with nothing to delete
        if self.pending:
            self.pending = False
        if self.word > 1 and not self.multitap:
            del self.text[self.cur - 1]
            del self.aux[self.cur - 1]
            self.cur -= 1
            self.word -= 1
            keys = self.comp_keys()
            s = self.cur - self.word
            lst = self.build(keys, [], None) or []
            self.lst = lst
            self.sel = 1
            if self.aux[self.cur - 1] & CHOSEN:
                # the user's choice before the deleted key comes back
                want = ''.join(self.text[s:self.cur]).lower()
                for i in range(len(lst)):
                    if self.lower(lst[i]) == want:
                        self.sel = i + 1
            if lst:
                self.place(lst[self.sel - 1])
            return 0
        if self.cur == 0:
            return 3
        del self.text[self.cur - 1]
        del self.aux[self.cur - 1]
        self.cur -= 1
        self.word = 0
        self.sel = 0
        self.lst = []
        return 0

    def word_start(self, i):
        """is text position i (a word character) the first of its word?"""
        return i == 0 or (self.aux[i] & START) != 0 or self.is_sep(i - 1)

    def move_word(self, left):
        """0x15 / 0x16. With a word under composition: it is kept, and left puts the cursor at
        its start. Otherwise left goes to the start of the word before the cursor and right to
        the end of the word after it (words also end where a new word was started inside)."""
        had = self.word > 0 and not self.pending
        start = self.cur - self.word
        self.learn()
        if self.pending:
            self.commit_pending()
        self.word = 0
        self.sel = 0
        self.lst = []
        c = self.cur
        if had:
            if left:
                self.cur = start
            return 0
        if left:
            if c == 0:
                return 4
            while c > 0 and self.is_sep(c - 1):
                c -= 1
            if c > 0:
                c -= 1
                while not self.word_start(c):
                    c -= 1
        else:
            if c == len(self.text):
                return 5
            while c < len(self.text) and self.is_sep(c):
                c += 1
            if c < len(self.text):
                c += 1
            while c < len(self.text) and not self.is_sep(c) and not (self.aux[c] & START):
                c += 1
        self.cur = c
        return 0

    def learn(self):
        """a learning commit of the word under composition (a plain word: no punctuation)"""
        if self.word < 2 or self.pending:
            return                    # one-letter words are not kept
        s = self.cur - self.word
        keys = self.comp_keys()
        if 0 in keys:
            return
        cells = []
        for i in range(s, self.cur):
            cells.append((self.aux[i] & 15, -1, self.text[i].lower()))
        self.udb.use(keys, ''.join(self.text[s:self.cur]).lower(), cells)

    def char(self, c):
        """event 4: an explicit character (a digit held down, a symbol, a spelled word). It
        takes the key whose T9 characters hold it (else the punctuation key) and stays fixed
        inside the word under composition; a space ends the word as a learning commit."""
        if self.pending:
            self.commit_pending()
        if c == ' ' or c == '\n':
            self.learn()
            if len(self.text) >= self.maxlen:
                return 6
            self.text.insert(self.cur, c)
            self.aux.insert(self.cur, 0)
            self.cur += 1
            self.word = 0
            self.sel = 0
            self.lst = []
            return 0
        if len(self.text) >= self.maxlen or self.word >= 64:
            return 6
        kidx = 0
        for k in range(10):
            if c.lower() in self.asset[self.lang]['t9'][k] or c in self.asset[self.lang]['t9up'][k]:
                kidx = k
                break
        flags = EXPLICIT | kidx
        if self.word == 0:
            flags |= START
        self.text.insert(self.cur, c)
        self.aux.insert(self.cur, flags)
        self.cur += 1
        self.word += 1
        keys = self.comp_keys()
        s = self.cur - self.word
        lst = self.build(keys, self.fixed_text(s), self.text[s:self.cur])
        if not lst:
            self.word = 1
            self.aux[self.cur - 1] |= START
            lst = [[(kidx, -1, c)]]
        self.lst = lst
        self.sel = 1
        self.place(lst[0])
        return 0

    def add_word(self, word):
        """Spell > Add: the word under composition is replaced by `word` (as typed) and kept as
        a user word, as explicit characters (event 4) and a learning commit (command 0x15) do
        in the core. Later lists of its key sequence offer it first (Udb)."""
        if self.pending:
            self.commit_pending()
        s = self.cur - self.word
        del self.text[s:self.cur]
        del self.aux[s:self.cur]
        self.cur = s
        keys = []
        cells = []
        for c in word:
            kidx = 0
            for k in range(10):
                if c.lower() in self.asset[self.lang]['t9'][k] or c in self.asset[self.lang]['t9up'][k]:
                    kidx = k
                    break
            self.text.insert(self.cur, c)
            self.aux.insert(self.cur, EXPLICIT | kidx | (START if self.cur == s else 0))
            self.cur += 1
            keys.append(kidx)
            cells.append((kidx, -1, c.lower()))
        if len(word) >= 2 and 0 not in keys:
            self.udb.use(keys, word.lower(), cells)
        self.word = 0
        self.sel = 0
        self.lst = []
        return 0

    def space(self):
        if self.pending:
            self.commit_pending()
        if not self.after_punct(self.cur):
            self.shift &= 2
        self.learn()
        if len(self.text) >= self.maxlen:
            return 6
        self.text.insert(self.cur, ' ')
        self.aux.insert(self.cur, 0)
        self.cur += 1
        self.word = 0
        self.sel = 0
        self.lst = []
        return 0

    def mt_chars(self, kidx, upper):
        if kidx == 0:
            return self.asset['mtkey1']
        if kidx == 9:
            return self.asset['mtkey0']
        return (self.mtup if upper else self.mt)[kidx]

    def mt_key(self, kidx):
        if self.pending and self.mtkey == kidx:
            up = (self.aux[self.cur - 1] & UPPER) != 0
            chars = self.mt_chars(kidx, up)
            self.mtidx = (self.mtidx + 1) % len(chars)
            self.text[self.cur - 1] = chars[self.mtidx]
            return 0
        if self.pending:
            self.commit_pending()
        if len(self.text) >= self.maxlen:
            return 6
        flags = EXPLICIT | kidx
        if kidx != 9:
            flags = self.new_char_flags(kidx) | EXPLICIT
        self.word = 0
        self.text.insert(self.cur, self.mt_chars(kidx, (flags & UPPER) != 0)[0])
        self.aux.insert(self.cur, flags)
        self.cur += 1
        self.word = 1
        self.sel = 0
        self.lst = []
        self.pending = True
        self.mtkey = kidx
        self.mtidx = 0
        if kidx != 9 and self.shift == 1:
            self.shift = 0
        return 0

    def after_punct(self, i):
        """is the character before text position i one of the punctuation key's?"""
        return i > 0 and (self.aux[i - 1] & 15) == 0 and self.text[i - 1] != ' '

    def commit_pending(self):
        if self.mtkey == 9 and not self.after_punct(self.cur - 1):
            self.shift &= 2           # a kept space uses up a shift, unless it follows punctuation
        self.pending = False
        self.word = 0
        self.mtkey = -1

    def timeout(self):
        if self.pending:
            self.commit_pending()
        return 0

    def command(self, sub):
        """event 5. Seen: 1 T9 on, 2 multitap on, 7 shift, 9 caps lock, 0x0B cursor to the
        start, 0x0C to the end, 0x0F clear all; 0x0B, 0x0C, 0x12, 0x13, 0x15, 0x1D, 0x1E, 0x21,
        0x22 end the word as learning commits (0x12 / 0x13 also move by words: not modelled)."""
        if sub in (0x0B, 0x0C, 0x12, 0x13, 0x15, 0x1D, 0x1E, 0x21, 0x22):
            if self.pending:
                self.commit_pending()
            self.learn()
            self.word = 0
            self.sel = 0
            self.lst = []
            if sub == 0x0B:
                self.cur = 0
            elif sub == 0x0C:
                if self.cur == len(self.text):
                    return 5
                self.cur = len(self.text)
            return 0
        if sub == 0x0F:
            self.text = []
            self.aux = []
            self.cur = 0
            self.word = 0
            self.sel = 0
            self.lst = []
            return 0
        if sub == 1:
            self.multitap = False
        elif sub == 2:
            self.multitap = True
            self.word = 0
        elif sub == 7:
            self.shift = 1
        elif sub == 9:
            self.shift = 2
        return 0
