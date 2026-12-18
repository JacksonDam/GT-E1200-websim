"""The dialler: digits from idle, its Options, long presses, clearing, a call out, codes."""
from common import walk
with walk('dialler') as w:
    w.k('5', wait=400); w.shot('digit5')
    for d in '550003':
        w.k(d, wait=150)
    w.sleep(600); w.shot('number')
    w.k('lsk', wait=900); w.shot('options')
    for i in range(1, 8):
        w.k('down', wait=400); w.shot('options_d%d' % i)
    w.k('rsk', wait=700); w.shot('options_back')
    w.k('rsk', wait=500); w.shot('clear1')
    w.k('rsk', hold=1500, wait=700); w.shot('clear_long')
    # long number, wrap
    for d in '0123456789012345678901234567890123456789':
        w.k(d, wait=120)
    w.sleep(600); w.shot('long_number')
    w.k('left', wait=400); w.shot('left')
    w.k('up', wait=400); w.shot('up')
    w.k('end', wait=900); w.shot('end')
    # * and # and +
    w.k('star', wait=300); w.k('star', wait=300); w.k('hash', wait=300); w.k('0', hold=1500, wait=600); w.shot('star_hash_plus')
    w.k('star', hold=1500, wait=600); w.shot('star_long_in_dialler')
    w.k('hash', hold=1500, wait=600); w.shot('hash_long_in_dialler')
    w.k('end', wait=900)
    # the IMEI code
    for d in ('star', 'hash', '0', '6', 'hash'):
        w.k(d, wait=200)
    w.sleep(1500); w.shot('imei')
    w.k('lsk', wait=900); w.shot('imei_lsk')
    w.k('end', wait=900)
    # a call out: Dial key
    for d in '5550003':
        w.k(d, wait=120)
    w.k('call', wait=600); w.shot('dialling_0s6')
    w.sleep(1500); w.shot('dialling_2s')
    w.sleep(2500); w.shot('connected_4s5')
    w.sleep(3000); w.shot('connected_7s5')
    w.k('lsk', wait=900); w.shot('incall_options')
    for i in range(1, 12):
        w.k('down', wait=300); w.shot('incall_options_d%d' % i)
    w.k('rsk', wait=700); w.shot('incall_options_back')
    w.k('rsk', wait=700); w.shot('incall_rsk')
    w.k('up', wait=700); w.shot('incall_up')
    w.k('down', wait=700); w.shot('incall_down')
    w.k('5', wait=700); w.shot('incall_digit')
    w.k('end', wait=700); w.shot('incall_end_digit')
    w.k('end', wait=300); w.shot('ended_0s3')
    w.sleep(1200); w.shot('ended_1s5')
    w.sleep(2500); w.shot('ended_4s')
    w.k('call', wait=900); w.shot('call_key_after')
    w.k('end', wait=900)
    print(w.sheet())
