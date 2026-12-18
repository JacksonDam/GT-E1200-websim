"""No SIM: the boot, idle, menu, calls and messages without a card."""
from common import walk
with walk('nosim', extra=['--no-sim']) as w:
    w.shot('idle')
    w.k('lsk', wait=900); w.shot('menu')
    for d in '123456789':
        w.k(d, wait=900); w.shot('menu_%s' % d)
        w.k('ok', wait=900); w.shot('menu_%s_ok' % d)
        w.k('end', wait=900); w.k('lsk', wait=900)
    w.k('end', wait=900)
    for key in ('up', 'down', 'left', 'right', 'call', 'rsk'):
        w.k(key, wait=1000); w.shot('idle_' + key)
        w.k('end', wait=900)
    for d in '112':
        w.k(d, wait=200)
    w.shot('dial_112')
    w.k('call', wait=1500); w.shot('call_112')
    w.sleep(4000); w.shot('call_112_4s')
    w.k('end', wait=1500); w.shot('call_112_end')
    w.sleep(3000)
    for d in '5550003':
        w.k(d, wait=150)
    w.k('call', wait=1500); w.shot('call_normal')
    w.sleep(3000); w.shot('call_normal_3s')
    w.k('end', wait=1500)
    w.k('lsk', '5', '1', wait=900); w.shot('create_msg')
    w.k('lsk', '9', '5', wait=900); w.shot('security')
    w.k('end', wait=900)
    w.k('lsk', '1', '5', wait=900); w.shot('call_manager')
    w.k('end', wait=900)
    print(w.sheet())
