#!/usr/bin/env python3
"""The phone's predictive text: Tegic T9 core V07.00.01 ("T9 V07.00.01" at cla 0x570D8) and its
two language databases (LDBs), decoded from the firmware.

    python3 tools/fw/t9.py snap          # RAM after Memo > Create opens (T9 initialised) -> scratch/fw/t9ram.bin
    python3 tools/fw/t9.py decode        # -> assets/t9/t9.js (both LDBs, their parsed headers, key maps)
    python3 tools/fw/t9.py words en 4663 # the candidate list of a key sequence, from the decoded data
    python3 tools/fw/t9.py oracle en 4663  # the same from the firmware's own T9 core under unicorn
    python3 tools/fw/t9.py verify [N]    # t9engine.py against the firmware's core (exhaustive + random)

Where things are (all found in the image, nothing documented):
- LDBs: English at cla 0x21235C (0x8D16 bytes), Polish at 0x21B072 (0x14985 bytes), each starting
  "Copyright (c) 2007 Tegic Comm.". The MMI's read callback 0x57D1C copies LDB bytes in 1 KB
  pieces (0x4C470 / 0x4C488 add the base; ldb number 0x109 English, 0x115 Polish).
- The T9 core: an event API, T9HandleEvent at 0x5741C (field info, event); the MMI's wrappers:
  key 0x4A012 (event 3), explicit char 0x49FFC (event 4), command 0x4A994 (event 5, sub-code),
  timer 0x58344 (event 6), language 0x4A028 (event 0x10). Field info for Memo at 0xA81B7C6C.
- LDB format (all big-endian unless said):
  * a nibble stream (high nibble first) from header field `base` (in nibbles); reader 0x58D26,
    seek 0x58E30 (32-byte windows);
  * integers coded with three thresholds (0x25FE8): v = first value; while v >= t[i]:
    v = next nibble + ((v - t[i]) << 4); then add the thresholds back;
  * the trie of key sequences: a block is a child-key mask (0x589B2: a coded index into a table
    of packed 12-bit masks, or an escape and 3 explicit nibbles) followed, for each child key in
    order, by that child's node (instructions until one has bit 3 set) and a pointer to the
    child's own block (0x58888: 0 = right after the sibling list, 1..n a table of common
    pointers, else a group (6-byte entries: u16 LE stride, u32 LE base) and an index);
  * an instruction (0x58624) is a coded index into a table of (parent object, letter) byte pairs
    at header `instr`, counted over the pairs not yet used in this node (0x247BC), or an escape
    and explicit 5-bit parent + 4-bit letter;
  * the letter index is context dependent (0x58D76): for letter keys the 2-bit fields of the
    byte at header `prob` + (prevkey-1)*36 + prevletter*9 + key-1 permute the first four letters
    of the key, given the previous key and letter;
  * the trie is a graph (nodes are shared and can loop): an object is valid only while its
    parent index is below the number of valid objects one level up; a node's valid objects are
    the leading run of its instructions that satisfy this (0x58580). The valid objects in order
    are the candidate list; none means the key is rejected (status 7).
- The header is parsed by the firmware's own code: `decode` runs the language event under
  unicorn and reads the parsed fields from the field info (offsets in FIELDS below).
"""
import base64, json, os, struct, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SNAP = os.path.join(REPO, 'scratch', 'fw')
OUT = os.path.join(REPO, 'assets', 't9', 't9.js')
TMP = os.path.join(REPO, 'scratch', 'tmp', 'e1200-web-text')
FI = 0xA81B7C6C          # Memo's T9 field info in the snapshot
LDBS = {'en': (0x109, 0x21235C, 0x8D16), 'pl': (0x115, 0x21B072, 0x14985)}

# parsed header fields in the field info (fi + offset), as the core's readers use them
FIELDS = [
    ('nkeys', 0x21, 'B'), ('nmasknib', 0x3A, 'B'), ('split', 0x3B, 'B'), ('permkey0', 0x3D, 'B'),
    ('nptr0', 0x3F, 'B'), ('permstride', 0x40, 'B'), ('t9lo', 0x8C, 'H'), ('t9up', 0x8E, 'H'),
    ('mtlo', 0x90, 'H'), ('mtup', 0x92, 'H'), ('base', 0x94, 'I'), ('prob', 0x98, 'H'),
    ('masks', 0x9A, 'H'), ('ptr0', 0x9C, 'H'), ('ptrg', 0x9E, 'H'), ('instr', 0xA0, 'H'),
    ('maskesc', 0xA2, 'H'), ('instresc', 0xA4, 'H'), ('thx', 0xA6, '3H'), ('thy', 0xAC, '3H'),
    ('punct', 0xB2, 'H'), ('nopermkeys', 0xB4, 'H'), ('thmask', 0xB6, '3H'), ('thinstr', 0xBC, '3H'),
    ('npunct', 0xC2, 'H'), ('joinpunct', 0xC4, 'H'), ('keystart', 0x61, '10B'), ('mtend', 0x6E, '10B'), ('mtendup', 0x7B, '10B'),
]

# The core's multitap characters for keys 1 and 0 come from the MMI's table at cla 0x3084F0
# (keys 1-9 then 0, 20 UTF-16 slots each, the first character repeated after the last as an end marker);
# letters come from each LDB's own multitap table (header mtlo/mtup).
MT_TABLE = 0x3084F0


def cla():
    return hle.cla()


def snap():
    """RAM and DTCM with Memo's editor open: the T9 core initialised for English."""
    from hle import Phone
    os.makedirs(SNAP, exist_ok=True)
    with Phone(os.path.join(TMP, 'runs', 't9snap')) as ph:
        ph.cmd('sleep 20000')
        for k in ['lsk', '6', 'lsk']:
            ph.cmd('key ' + k)
            ph.cmd('sleep 900')
        out = {}
        for name, base, size in [('t9ram.bin', 0xA0000000, 0x400000), ('t9dtcm.bin', 0x1F000000, 0x10000)]:
            b = bytearray()
            for a in range(base, base + size, 256):
                b += bytes.fromhex(ph.cmd('peek 0x%x 256' % a))
            out[name] = bytes(b)
    for name, b in out.items():
        open(os.path.join(SNAP, name), 'wb').write(b)
    print('t9ram.bin, t9dtcm.bin in', SNAP)


class Oracle:
    """The firmware's T9 core under unicorn, on the snapshot. Every run starts from the
    snapshot (Memo's empty field, English, Ab)."""

    def __init__(self):
        import ctypes
        import guest
        if not os.path.exists(os.path.join(SNAP, 't9ram.bin')):
            raise SystemExit('no T9 snapshot: python3 tools/fw/t9.py snap')
        os.makedirs(os.path.join(TMP, 'snapview'), exist_ok=True)
        # guest.Guest reads ram.bin / dtcm.bin from guest.SNAP: point it at a folder of links
        view = os.path.join(TMP, 'snapview')
        for a, b in [('ram.bin', 't9ram.bin'), ('dtcm.bin', 't9dtcm.bin')]:
            p = os.path.join(view, a)
            if os.path.lexists(p):
                os.unlink(p)
            os.symlink(os.path.join(SNAP, b), p)
        old = guest.SNAP
        guest.SNAP = view
        try:
            self.g = guest.Guest()
        finally:
            guest.SNAP = old
        self.ctypes = ctypes
        self.ram0 = bytes(self.g._ram.raw)
        self.dtcm0 = self.g.read(0x1F000000, 0x10000)
        self.evbuf = self.g.alloc(0x40)

    def reset(self, lang='en'):
        self.ctypes.memmove(self.g._ram, self.ram0, len(self.ram0))
        self.g.write(0x1F000000, self.dtcm0)
        if lang != 'en':
            self.language(lang)

    def language(self, lang):
        return self.g.call(0x4A029, FI, LDBS[lang][0], self.g.u32(FI + 0x138))

    def key(self, k):
        """T9 key: 1-9, 10 (the 0 key), 0x10 shift, 0x11 next, 0x12 previous, 0x13 space,
        0x14 clear, 0x15 / 0x16 word left / right."""
        return self.g.call(0x4A013, FI, k)

    def char(self, c):
        return self.g.call(0x49FFD, FI, c if isinstance(c, int) else ord(c))

    def event(self, etype, data, data2=0):
        self.g.write(self.evbuf, bytes([etype, 0, 0, 0]) + struct.pack('<II', data, data2) + bytes(0x34))
        return self.g.call(0x5741D, FI, self.evbuf)

    def command(self, sub):
        return self.event(5, sub)

    def timeout(self):
        return self.event(6, 1)

    def text(self):
        g = self.g
        n = g.u32(FI + 0xC)
        return ''.join(map(chr, struct.unpack('<%dH' % n, g.read(g.u32(FI), 2 * n)))) if n else ''

    def state(self):
        g = self.g
        n = g.u32(FI + 0xC)
        return dict(text=self.text(), cursor=g.u32(FI + 0x10), word=g.u32(FI + 0x14),
                    sel=g.u32(FI + 0x24), flags=g.u32(FI + 0x28) & 0x1F,
                    aux=list(g.read(g.u32(FI + 4), n)))

    def fields(self):
        out = {}
        for name, off, fmt in FIELDS:
            v = struct.unpack_from('<' + fmt, self.g.read(FI + off, struct.calcsize('<' + fmt)))
            out[name] = list(v) if len(v) > 1 else v[0]
        return out


def mt_table_keys(c):
    """Keys 1 and 0 of the MMI's multitap table (UTF-16, 20 slots per key, end marker)."""
    def slot(i):
        s = []
        for j in range(20):
            ch = struct.unpack_from('<H', c, MT_TABLE + 40 * i + 2 * j)[0]
            if ch == 0 or (s and chr(ch) == s[0] and j > 1):
                break
            s.append(chr(ch))
        return ''.join(s)
    return slot(0), slot(9)


def decode():
    o = Oracle()
    c = cla()
    data = {}
    for lang, (num, off, ln) in LDBS.items():
        o.reset('en')
        if lang != 'en':
            o.language(lang)
        f = o.fields()
        ldb = c[off:off + ln]

        def keys(table, starts, end):
            out = []
            for k in range(10):
                a, b = starts[k], (starts[k + 1] if k < 9 else end)
                out.append(''.join(chr(struct.unpack_from('<H', ldb, table + 2 * i)[0]) for i in range(a, b)))
            return out
        n9 = ldb[0x76:0x80]                       # T9 characters per key (keys 1..9, 0)
        t9end = sum(n9)
        mstarts = [0] + f['mtend'][:9]
        ustarts = [0] + f['mtendup'][:9]
        f['punctchars'] = ''.join(chr(struct.unpack_from('<H', ldb, f['punct'] + 2 * i)[0]) for i in range(f['npunct']))
        data[lang] = dict(
            ldb=base64.b64encode(ldb).decode(), f=f,
            t9=keys(f['t9lo'], f['keystart'], t9end), t9up=keys(f['t9up'], f['keystart'], t9end),
            mt=keys(f['mtlo'], mstarts, f['mtend'][9]), mtup=keys(f['mtup'], ustarts, f['mtendup'][9]),
            copyright=ldb[:0x20].decode('latin-1').rstrip())
    k1, k0 = mt_table_keys(c)
    data['mtkey1'], data['mtkey0'] = k1, k0
    data['version'] = c[0x570D8:0x570E4].decode().strip()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as fh:
        fh.write('/* Decoded from E1200XPLD1 by tools/fw/t9.py: the Tegic T9 language databases '
                 '(English, Polish). Local use only. */\n')
        fh.write('window.E1200_T9 = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(OUT, os.path.getsize(OUT), 'bytes')
    for lang in LDBS:
        print(lang, 'T9 keys', data[lang]['t9'], 'multitap', data[lang]['mt'], 'punct', data[lang]['f']['punctchars'])
    print('multitap 1 %r, 0 %r' % (k1, k0))


def load_asset():
    s = open(OUT, encoding='utf-8').read()
    return json.loads(s[s.index('{'):s.rindex('}') + 1])


def main():
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        return
    if a[0] == 'snap':
        snap()
    elif a[0] == 'decode':
        decode()
    elif a[0] in ('words', 'oracle'):
        lang = a[1]
        if a[0] == 'words':
            import t9engine
            e = t9engine.Engine(load_asset(), lang)
            for s in a[2:]:
                objs, words = e.ldb.candidates([t9engine.keyindex(ch) for ch in s])
                print(s, [''.join(e.ldb.char(k, l, False) for k, l, c in o) for o in objs], 'words', words)
        else:
            o = Oracle()
            for s in a[2:]:
                o.reset(lang)
                o.key(0x10), o.key(0x10)
                ok = all(o.key(10 if ch == '0' else int(ch)) == 0 for ch in s)
                lst = []
                if ok:
                    first = o.text()
                    lst = [first]
                    for _ in range(200):
                        o.key(0x11)
                        if o.text() == first:
                            break
                        lst.append(o.text())
                print(s, lst)
    elif a[0] == 'verify':
        import t9verify
        t9verify.main(a[1:])
    else:
        print(__doc__)


if __name__ == '__main__':
    main()
