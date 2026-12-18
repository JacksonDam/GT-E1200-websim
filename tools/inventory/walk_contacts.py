"""Contacts with entries: creating a phone contact and a SIM contact, the list, a contact's
details and Options, search by typing, Favourites (speed dial) assignment."""
from common import walk
with walk('contacts') as w:
    w.k('lsk', '2', '2', wait=900); w.shot('create')
    for k in '2326':                    # "Adam" in Abc multi-tap
        w.k(k, wait=200)
    w.sleep(1200); w.shot('name_typed')
    w.k('down', wait=500); w.shot('mobile_field')
    for k in '5550003':
        w.k(k, wait=150)
    w.sleep(600); w.shot('mobile_typed')
    w.k('down', wait=500); w.k('down', wait=500); w.shot('form_down2')
    for i in range(3, 12):
        w.k('down', wait=300); w.shot('form_d%d' % i)
    w.k('lsk', wait=900); w.shot('form_options')
    for i in range(1, 6):
        w.k('down', wait=300); w.shot('form_options_d%d' % i)
    w.k('rsk', wait=700)
    w.k('lsk', 'ok', wait=1200); w.shot('saved')
    w.sleep(2500); w.shot('saved_later')
    w.k('end', wait=900)
    # second contact, to the SIM: Management > Save new contacts to > SIM
    w.k('lsk', '2', '5', wait=900); w.k('down', 'ok', wait=900); w.k('down', 'down', 'ok', wait=1200)
    w.k('end', wait=900)
    w.k('lsk', '2', '2', wait=900); w.shot('create_sim')
    for k in '262':                     # "Ana"? A n a -> 2 66 2: use "Ama" 2 6 2
        w.k(k, wait=200)
    w.sleep(1200); w.k('down', wait=500)
    for k in '5550004':
        w.k(k, wait=150)
    w.k('down', wait=500); w.shot('sim_form_down')
    w.k('lsk', 'ok', wait=1200); w.shot('sim_saved')
    w.sleep(2500)
    w.k('end', wait=900)
    # the list
    w.k('rsk', wait=900); w.shot('list')
    w.k('down', wait=400); w.shot('list_down')
    w.k('lsk', wait=900); w.shot('list_options')
    for i in range(1, 12):
        w.k('down', wait=300); w.shot('list_options_d%d' % i)
    w.k('rsk', wait=700)
    w.k('ok', wait=900); w.shot('details')
    w.k('down', wait=400); w.shot('details_down')
    w.k('lsk', wait=900); w.shot('details_options')
    for i in range(1, 14):
        w.k('down', wait=300); w.shot('details_options_d%d' % i)
    w.k('rsk', wait=700); w.k('rsk', wait=700)
    w.k('2', wait=600); w.shot('type_2')
    w.k('6', wait=600); w.shot('type_26')
    w.k('rsk', wait=500); w.k('rsk', wait=500); w.shot('type_cleared')
    w.k('left', wait=400); w.shot('left')
    w.k('right', wait=400); w.shot('right')
    w.k('end', wait=900)
    # Favourites: add Adam at 2
    w.k('lsk', '2', '3', wait=900); w.k('down', wait=400); w.k('lsk', wait=900); w.shot('fav_add')
    w.k('ok', wait=900); w.shot('fav_add_ok')
    w.k('ok', wait=900); w.shot('fav_add_ok2')
    w.sleep(2000); w.shot('fav_after')
    w.k('lsk', wait=900); w.shot('fav_lsk')
    w.k('rsk', wait=700)
    w.k('end', wait=900)
    w.k('2', hold=2000, wait=1500); w.shot('long2_speed_dial')
    w.sleep(3000); w.shot('long2_3s')
    w.k('end', wait=1500)
    # Own numbers, Management > Memory status etc.
    w.k('lsk', '2', '5', wait=900)
    for i in range(1, 9):
        w.k('down', wait=300); w.shot('mgmt_d%d' % i)
    print(w.sheet())
