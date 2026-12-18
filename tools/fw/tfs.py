#!/usr/bin/env python3
"""Read the phone's file system partition "a" (E1200XPLD1.tfi, mounted as /a).

    python3 tools/fw/tfs.py                 # list every file with its path, size and blocks
    python3 tools/fw/tfs.py extract DIR     # write the files under DIR (paths kept)

What was found (by reading the image; no documentation exists):
- 256-byte blocks, numbered from the start of the partition. A block carries 255 bytes of data
  and a trailer byte (0xF0 in the metadata blocks).
- Metadata from block 0x82 (0x8200) on: a stream of variable-length records. An entry is a
  type byte, four (u16 sector, u16 slot) links, the name (NUL-terminated), then
  02, u16 last block, u16 bytes in the last block, u32 created, u32 modified, u32 entry id,
  u32 size, u16 first block, u16 last block (0xFFFF for a directory).
- A file's data is blocks first..last, 255 bytes each, the last one holding `bytes in the last
  block`: idle_011.ifg is 62 x 255 + 216 = 16026 bytes, its size field exactly.
- Paths: the four links before a name are the tree, but how they nest is not worked out. The
  image carries its own build manifests instead ("Samsung Tfs&Csc Maker" cfg.txt files at
  /a/test/cfg.txt for the TFS part and /a/testCSC/cfg.txt for the CSC part), listing every file
  with its size in creation order; paths are assigned by matching each file entry to the next
  manifest line with the same name and size. Every file is matched (main() says so if not).
"""
import os, re, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hle

META_FROM, META_TO = 0x8200, 0xA000


def entries(t=None):
    t = t or hle.tfi()
    s = b''.join(t[a:a + 255] for a in range(META_FROM, META_TO, 256))
    out = []
    for m in re.finditer(rb'([\x20-\x7e]{1,64})\x00\x02', s):
        name = m.group(1).decode()
        links = struct.unpack_from('<8H', s, m.start() - 16)
        last, last_len, ctime, mtime, eid, size, first, last2 = struct.unpack_from('<HHIIIIHH', s, m.end())
        out.append(dict(name=name, links=[(links[i], links[i + 1]) for i in range(0, 8, 2)], last=last,
                        last_len=last_len, id=eid, size=size, first=first, dir=first == 0xFFFF))
    return out


def tree(es, t=None):
    """Give each file its path from the image's own manifests (see the module docstring)."""
    t = t or hle.tfi()
    manifests = [e for e in es if not e['dir'] and e['name'] == 'cfg.txt']
    # the CSC part (/customer) was written first, then the TFS part: take their lines in that order
    texts = []
    for m in manifests:
        txt = data(m, t).decode('latin1')
        csc = '\\CSC\\' in txt
        m['path'] = '/a/testCSC/cfg.txt' if csc else '/a/test/cfg.txt'   # the manifests themselves
        texts.append((0 if csc else 1, txt))
    lines = []
    for _, txt in sorted(texts):
        lines += re.findall(r'FILE_NAME : (.*?)\r?\nFILE_SIZE : (\d+)', txt)
    queue = {}
    for path, size in lines:
        queue.setdefault((path.rsplit('/', 1)[-1], int(size)), []).append(path)
    for e in es:
        if e['dir']:
            e['path'] = None
            continue
        if e.get('path'):
            continue
        q = queue.get((e['name'], e['size']))
        e['path'] = '/a' + q.pop(0) if q else None
    return es


def data(e, t=None):
    t = t or hle.tfi()
    out = b''.join(t[b * 256:b * 256 + 255] for b in range(e['first'], e['last'] + 1))
    return out[:e['size']]


def files():
    es = tree(entries())
    return [e for e in es if not e['dir']]


def by_path():
    return {e['path']: e for e in files()}


def main():
    es = tree(entries())
    if len(sys.argv) > 2 and sys.argv[1] == 'extract':
        t = hle.tfi()
        for e in es:
            if e['dir']:
                continue
            p = os.path.join(sys.argv[2], (e['path'] or '/a/unlisted/' + e['name']).lstrip('/'))
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, 'wb').write(data(e, t))
        return
    for e in es:
        if not e['dir']:
            print('%-58s %6d  blocks %x-%x' % (e['path'] or '(no manifest line: %s)' % e['name'], e['size'], e['first'], e['last']))


if __name__ == '__main__':
    main()
