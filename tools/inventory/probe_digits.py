"""Digit shortcuts inside lists: Settings > Display, one digit at a time from a fresh list."""
from common import walk
with walk('probe_digits') as w:
    for d in '12345':
        w.k('lsk', '9', '2', wait=900)
        w.k(d, wait=900); w.shot('display_%s' % d)
        w.k('end', wait=900); w.k('end', wait=900)
    w.k('lsk', '9', wait=900); w.k('2', wait=900); w.shot('display_list')
    w.k('3', wait=900); w.shot('display_list_3')
    print(w.sheet())
