"""No SIM, entry by entry from the idle screen."""
from common import walk
with walk('nosim2', extra=['--no-sim']) as w:
    w.no_autolock()
    w.shot('idle')
    for d in '123456789':
        w.k('lsk', d, wait=900); w.shot('m%s' % d)
        w.k('ok', wait=900); w.shot('m%s_ok' % d)
        w.k('end', wait=900); w.k('end', wait=900)
    for d in ('lsk 1 2', 'lsk 1 5', 'lsk 2 1', 'lsk 2 2', 'lsk 2 3', 'lsk 2 4', 'lsk 5 2', 'lsk 5 6', 'lsk 5 7', 'lsk 9 1', 'lsk 9 5', 'lsk 9 5 3', 'lsk 9 6', 'lsk 9 6 1', 'lsk 9 7', 'lsk 9 8 2'):
        w.k(*d.split(), wait=900); w.shot(d.replace(' ', '_'))
        w.k('end', wait=900); w.k('end', wait=900)
    for key in ('up', 'down', 'left', 'right', 'call', 'rsk', 'ok'):
        w.k(key, wait=1000); w.shot('idle_' + key)
        w.k('end', wait=900); w.k('end', wait=900)
    w.typ('112', settle=300); w.k('call', wait=1500); w.shot('call_112')
    w.k('lsk', wait=1500); w.shot('call_112_yes')
    w.sleep(4000); w.shot('call_112_yes_5s')
    w.k('end', wait=2000); w.shot('call_112_end')
    w.sleep(3000)
    w.typ('5550003', settle=300); w.k('call', wait=1500); w.shot('call_normal')
    w.k('lsk', wait=1500); w.shot('call_normal_emergency')
    w.sleep(3000); w.shot('call_normal_emergency_4s')
    w.k('end', wait=2000)
    w.k('rsk', wait=900); w.shot('emergency_rsk')
    w.k('end', wait=900)
    print(w.sheet())
