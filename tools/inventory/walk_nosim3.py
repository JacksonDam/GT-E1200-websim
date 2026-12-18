"""No SIM: every main-menu entry but the game, and the deeper entries that ask for the SIM."""
from common import walk
with walk('nosim3', extra=['--no-sim']) as w:
    w.no_autolock()
    for d in ['1', '2', '3', '5', '6', '7', '8', '9']:
        w.k('lsk', d, wait=900); w.shot('m%s' % d)
        w.k('ok', wait=900); w.shot('m%s_ok' % d)
        w.k('end', wait=900); w.k('end', wait=900)
    for d in ('lsk 1 5', 'lsk 2 3', 'lsk 2 4', 'lsk 2 5', 'lsk 5 1', 'lsk 5 2', 'lsk 5 6', 'lsk 5 7', 'lsk 5 8', 'lsk 9 1', 'lsk 9 5', 'lsk 9 6', 'lsk 9 7', 'lsk 9 8'):
        w.k(*d.split(), wait=900); w.shot(d.replace(' ', '_'))
        w.k('end', wait=900); w.k('end', wait=900)
    for key in ('up', 'left', 'right', 'call', 'rsk'):
        w.k(key, wait=1000); w.shot('idle_' + key)
        w.k('end', wait=900); w.k('end', wait=900)
    print(w.sheet())
