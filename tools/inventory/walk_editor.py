"""The text editor, through Messages > Create message: input modes, multi-tap, T9, symbols,
the editor's Options, the recipient field, sending."""
from common import walk
with walk('editor') as w:
    w.k('lsk', '5', 'ok', wait=900); w.shot('create')          # Messages > Create message
    w.k('down', wait=600); w.shot('body')                        # into the message body
    # default mode: type "hello" by multi-tap (4433555 555 666)
    for k in ['4', '4', '3', '3', '5', '5', '5', 'right', '5', '5', '5', '6', '6', '6']:
        w.k(k, wait=150)
    w.sleep(1200); w.shot('typed_hello_default')
    w.k('hash', wait=700); w.shot('hash1')
    w.k('hash', wait=700); w.shot('hash2')
    w.k('hash', wait=700); w.shot('hash3')
    w.k('hash', wait=700); w.shot('hash4')
    w.k('hash', wait=700); w.shot('hash5')
    w.k('hash', hold=1500, wait=900); w.shot('hash_long')
    w.k('rsk', wait=700); w.shot('after_hash_long_rsk')
    w.k('star', wait=900); w.shot('star')
    w.k('down', wait=400); w.shot('star_down')
    w.k('rsk', wait=700); w.shot('star_rsk')
    w.k('star', hold=1500, wait=900); w.shot('star_long')
    w.k('rsk', wait=700)
    w.k('0', wait=700); w.shot('zero')
    w.k('1', wait=200); w.k('1', wait=200); w.shot('one_one')
    w.sleep(1200)
    w.k('rsk', wait=500); w.shot('clear1')
    w.k('rsk', hold=1500, wait=700); w.shot('clear_long')
    w.k('lsk', wait=900); w.shot('options')
    for i in range(1, 12):
        w.k('down', wait=300); w.shot('options_d%d' % i)
    w.k('rsk', wait=700); w.shot('options_back')
    # T9: switch to T9 via the options, type 4663 (good/home)
    w.k('lsk', wait=900)
    w.k('ok', wait=900); w.shot('options_ok_first')
    w.k('rsk', wait=700)
    w.k('up', wait=600); w.shot('to_field')
    w.k('lsk', wait=900); w.shot('to_options')
    for i in range(1, 8):
        w.k('down', wait=300); w.shot('to_options_d%d' % i)
    w.k('rsk', wait=700)
    for k in '5550003':
        w.k(k, wait=150)
    w.sleep(800); w.shot('to_number')
    w.k('ok', wait=900); w.shot('to_ok')
    w.k('down', wait=600)
    for k in ['4', '4', '6', '6', '6']:
        w.k(k, wait=150)
    w.sleep(1200); w.shot('body_typed')
    w.k('ok', wait=900); w.shot('body_ok')
    w.sleep(3000); w.shot('body_ok_3s')
    w.sleep(5000); w.shot('body_ok_8s')
    print(w.sheet())
