"""Probe: which way of saving a new contact works in the emulator."""
from common import walk
with walk('probe_contact') as w:
    w.k('lsk', '2', '2', wait=900)
    for k in '2326':
        w.k(k, wait=200)
    w.sleep(1200); w.k('down', wait=500)
    for k in '5550003':
        w.k(k, wait=150)
    w.sleep(600)
    w.k('ok', wait=300); w.shot('ok_0s3')
    w.sleep(700); w.shot('ok_1s')
    w.sleep(2000); w.shot('ok_3s')
    w.k('end', wait=900)
    w.k('rsk', wait=900); w.shot('list')
    w.k('end', wait=900)
    # to SIM
    w.k('lsk', '2', '5', wait=900); w.k('down', 'ok', wait=900); w.k('down', 'down', 'ok', wait=1200); w.shot('set_sim')
    w.k('end', wait=900)
    w.k('lsk', '2', '2', wait=900); w.shot('create_sim')
    for k in '262':
        w.k(k, wait=200)
    w.sleep(1200); w.k('down', wait=500)
    for k in '5550004':
        w.k(k, wait=150)
    w.k('ok', wait=300); w.shot('sim_ok_0s3')
    w.sleep(700); w.shot('sim_ok_1s')
    w.sleep(2000); w.shot('sim_ok_3s')
    w.k('end', wait=900)
    w.k('rsk', wait=900); w.shot('list2')
    print(w.sheet())
