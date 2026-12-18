"""Contacts with SIM entries (saving to the phone memory fails in the emulator): the list,
search, a contact's view and Options, Favourites (speed dial) and its long press, Own numbers,
Memory status, fake call by the hot key."""
from common import walk
with walk('contacts2') as w:
    w.no_autolock()
    w.k('lsk', '2', '5', '2', wait=900); w.shot('save_to_list')
    w.k('down', wait=400); w.shot('save_to_down')
    w.k('lsk', wait=2500); w.k('end', wait=900)
    for name, num in ((['2', '3', '2', '6'], '5550003'), (['2', '2', '6', '6', '6', '2', '2'], '5550004')):
        w.k('lsk', '2', '2', wait=900)
        w.typ(name, settle=1200)
        w.k('down', wait=500); w.typ(num, settle=400)
        w.k('ok', wait=2500)
        w.k('end', wait=900)
    w.k('rsk', wait=900); w.shot('list')
    w.k('down', wait=400); w.shot('list_down')
    w.k('lsk', wait=900); w.shot('list_opts')
    for i in range(1, 12):
        w.k('down', wait=250); w.shot('list_opts_d%d' % i)
    w.k('rsk', wait=700)
    w.k('ok', wait=900); w.shot('view')
    w.k('down', wait=400); w.shot('view_down')
    w.k('lsk', wait=900); w.shot('view_opts')
    for i in range(1, 12):
        w.k('down', wait=250); w.shot('view_opts_d%d' % i)
    w.k('rsk', wait=700)
    w.k('rsk', wait=700)
    w.k('2', wait=200); w.k('2', wait=900); w.shot('search_b')
    w.k('end', wait=900)
    # Favourites: add Adam at 2, then long 2
    w.k('lsk', '2', '3', wait=900); w.k('down', wait=400); w.k('lsk', wait=900); w.shot('fav_add')
    w.k('ok', wait=900); w.shot('fav_add_pick')
    w.k('ok', wait=900); w.shot('fav_add_pick2')
    w.sleep(2000); w.shot('fav_list')
    w.k('lsk', wait=900); w.shot('fav_opts')
    for i in range(1, 6):
        w.k('down', wait=250); w.shot('fav_opts_d%d' % i)
    w.k('end', wait=900)
    w.k('2', hold=2000, wait=1500); w.shot('long2')
    w.sleep(3000); w.shot('long2_3s')
    w.k('end', wait=2000)
    # Own numbers: edit 1
    w.k('lsk', '2', '4', wait=900); w.k('lsk', wait=900); w.shot('own_edit')
    w.typ(['6', '6', '9'], settle=1200); w.k('down', wait=400); w.typ('5550001', settle=400)
    w.k('ok', wait=1500); w.shot('own_saved')
    w.sleep(2000); w.shot('own_list')
    w.k('end', wait=900)
    # Contacts > Management > Memory status? and Settings > Memory > Memory status
    w.k('lsk', '9', '8', '2', wait=900); w.shot('memstatus')
    w.k('ok', wait=900); w.shot('memstatus_phone')
    w.k('down', wait=300); w.k('down', wait=300); w.k('down', wait=300); w.shot('memstatus_phone_d3')
    w.k('rsk', wait=700); w.k('down', wait=300); w.k('ok', wait=900); w.shot('memstatus_sim')
    w.k('end', wait=900)
    # Fake call: hot key On (the cursor opens on the other choice), then long Down
    w.k('lsk', '9', '6', '1', '3', '1', wait=900); w.k('lsk', wait=2500); w.k('end', wait=900)
    w.k('lsk', '9', '6', '1', '3', '2', wait=900); w.shot('fake_timer')
    w.k('end', wait=900)
    w.k('down', hold=3000, wait=300); w.shot('fake_0s3')
    w.sleep(1500); w.shot('fake_1s8')
    w.sleep(9000); w.shot('fake_10s8')
    w.sleep(2000); w.shot('fake_12s8')
    w.k('call', wait=1500); w.shot('fake_answered')
    w.sleep(3000); w.shot('fake_answered_3s')
    w.k('end', wait=1500); w.shot('fake_end')
    print(w.sheet())
with walk('nosim_security', extra=['--no-sim']) as w:
    w.k('lsk', '9', '5', wait=900); w.shot('security')
    for i in range(1, 9):
        w.k('down', wait=250); w.shot('security_d%d' % i)
    w.k('end', wait=900)
    w.k('lsk', '9', '5', '5', wait=900); w.shot('fdn')
    w.sleep(2000); w.shot('fdn_2s')
    print(w.sheet())
