"""Calendar: the month view's keys, the day list, creating an event, week view, go to date,
and the event's reminder going off."""
from common import walk
with walk('calendar') as w:
    w.k('lsk', '3', wait=900); w.shot('month')
    w.k('right', wait=400); w.shot('right')
    w.k('down', wait=400); w.shot('down')
    w.k('up', wait=400); w.k('up', wait=400); w.shot('up2')
    for i in range(3):
        w.k('down', wait=300)
    w.k('left', wait=300)
    w.k('down', wait=300); w.k('down', wait=300); w.shot('next_month')
    w.k('star', wait=400); w.shot('star')
    w.k('hash', wait=400); w.shot('hash')
    w.k('1', wait=400); w.shot('digit1')
    w.k('3', wait=400); w.shot('digit3')
    w.k('end', wait=900)
    w.k('lsk', '3', wait=900)
    w.k('ok', wait=900); w.shot('day_ok')
    w.k('lsk', wait=900); w.shot('day_lsk')
    w.k('rsk', wait=700)
    w.k('rsk', wait=700)
    # Options > Create
    w.k('lsk', wait=900); w.shot('options')
    for i in range(1, 8):
        w.k('down', wait=300); w.shot('options_d%d' % i)
    w.k('rsk', wait=700)
    w.k('lsk', 'ok', wait=900); w.shot('create')
    w.k('right', wait=500); w.shot('create_right')
    w.k('left', wait=500)
    w.k('ok', wait=900); w.shot('create_ok')
    w.k('rsk', wait=700)
    # walk the form
    for i in range(1, 14):
        w.k('down', wait=400); w.shot('create_d%d' % i)
    w.k('end', wait=900)
    # create a memo-type event with text at 10:10 today
    w.k('lsk', '3', wait=900)
    w.k('lsk', 'ok', wait=900)
    w.k('down', wait=500)
    for k in ['8', '8', '8', 'right', '3', '3', '3', '3', '3', '3', '3']:   # "tee"? just letters
        w.k(k, wait=150)
    w.sleep(1000); w.shot('typed')
    w.k('lsk', wait=900); w.shot('typed_lsk')
    w.k('ok', wait=1200); w.shot('saved')
    w.sleep(2500); w.shot('saved_later')
    w.k('ok', wait=900); w.shot('day_after_save')
    w.k('ok', wait=900); w.shot('event_view')
    w.k('lsk', wait=900); w.shot('event_view_lsk')
    for i in range(1, 8):
        w.k('down', wait=300); w.shot('event_view_lsk_d%d' % i)
    w.k('end', wait=900)
    w.k('lsk', '3', wait=900); w.shot('month_with_event')
    w.k('lsk', wait=900); w.k('down', wait=300); w.k('ok', wait=900); w.shot('view_mode2')
    w.k('lsk', wait=900); w.shot('view_mode2_lsk')
    w.k('end', wait=900)
    w.sleep(120000); w.shot('after_2min')
    w.sleep(3000); w.shot('after_2min_3s')
    w.k('ok', wait=900); w.shot('reminder_ok')
    print(w.sheet())
