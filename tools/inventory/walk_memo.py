"""Memo with an entry: create, save, the list, view, Options."""
from common import walk
with walk('memo') as w:
    w.k('lsk', '6', wait=900); w.k('lsk', wait=900)
    w.typ(['4', '6', '6', '3'], settle=1200); w.shot('typed')
    w.k('ok', wait=600); w.shot('ok_0s6')
    w.sleep(2000); w.shot('ok_2s6')
    w.k('down', wait=400); w.shot('list_down')
    w.k('lsk', wait=900); w.shot('list_opts')
    for i in range(1, 7):
        w.k('down', wait=250); w.shot('list_opts_d%d' % i)
    w.k('rsk', wait=700)
    w.k('ok', wait=900); w.shot('view')
    w.k('lsk', wait=900); w.shot('view_opts')
    for i in range(1, 5):
        w.k('down', wait=250); w.shot('view_opts_d%d' % i)
    w.k('end', wait=900)
    w.k('lsk', '6', wait=900); w.k('lsk', wait=900)
    w.typ(['2', '2', '8'], settle=1200)
    w.k('end', wait=900); w.shot('end_with_text')
    w.sleep(2000); w.shot('end_with_text_2s')
    print(w.sheet())
