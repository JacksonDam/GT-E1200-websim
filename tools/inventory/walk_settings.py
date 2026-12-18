"""Settings screens the crawl did not open fully: wallpapers, brightness, time and date entry,
keypad light, passwords and PIN changes, mobile tracker, call settings that ask the network,
memory status, reset with the password, profile Offline."""
from common import walk
PW = ['0', '0', '0', '0']
with walk('settings') as w:
    # Display > Wallpaper: all pictures
    w.k('lsk', '9', '2', '1', wait=900); w.shot('wallpaper1')
    for i in range(2, 9):
        w.k('right', wait=600); w.shot('wallpaper_r%d' % i)
    w.k('left', wait=600); w.shot('wallpaper_left')
    w.k('ok', wait=900); w.shot('wallpaper_ok')
    w.k('end', wait=900); w.shot('idle_new_wallpaper')
    # LCD brightness slider
    w.k('lsk', '9', '2', '3', wait=900); w.shot('brightness')
    for i in range(1, 5):
        w.k('right', wait=400); w.shot('brightness_r%d' % i)
    for i in range(1, 6):
        w.k('left', wait=300)
    w.shot('brightness_min')
    w.k('end', wait=900)
    # Theme Skyline look
    w.k('lsk', '9', '2', '2', wait=900); w.k('down', wait=400); w.shot('theme_skyline_preview')
    w.k('lsk', wait=1500); w.shot('theme_skyline_saved')
    w.sleep(2000); w.shot('theme_skyline_list')
    w.k('end', wait=900); w.k('lsk', wait=900); w.shot('theme_skyline_menu')
    w.k('ok', wait=900); w.shot('theme_skyline_messages')
    w.k('end', wait=900)
    w.k('lsk', '9', '2', '2', wait=900); w.k('up', wait=400); w.k('lsk', wait=2500)   # back to Ocean
    w.k('end', wait=900)
    # Time and date: type a time, a date, 12 hours
    w.k('lsk', '9', '3', wait=900); w.shot('td')
    w.k('ok', wait=700); w.shot('td_time_ok')
    for k in '0945':
        w.k(k, wait=200)
    w.shot('td_time_typed')
    w.k('down', wait=500); w.shot('td_format')
    w.k('right', wait=500); w.shot('td_format_12')
    w.k('ok', wait=800); w.shot('td_format_list')
    w.k('rsk', wait=700)
    w.k('down', wait=500); w.shot('td_date')
    for k in '01022013':
        w.k(k, wait=200)
    w.shot('td_date_typed')
    w.k('down', wait=500); w.k('right', wait=500); w.shot('td_dateformat_right')
    w.k('ok', wait=800); w.shot('td_dateformat_list')
    w.k('rsk', wait=700)
    w.k('down', wait=500); w.shot('td_more')
    w.k('lsk', wait=1200); w.shot('td_saving')
    w.sleep(2500); w.shot('td_saved')
    w.k('end', wait=900); w.shot('idle_after_td')
    # Phone > Keypad light > Custom
    w.k('lsk', '9', '4', '5', wait=900); w.k('ok', wait=900); w.k('down', 'down', wait=400); w.k('lsk', wait=900); w.shot('keypadlight_custom')
    w.sleep(2000); w.shot('keypadlight_custom_2s')
    w.k('down', wait=400); w.shot('keypadlight_custom_down')
    w.k('end', wait=900)
    # Phone > Language list scrolled
    # Security > Change password
    w.k('lsk', '9', '5', '5', wait=900); w.shot('chpw')
    for k in PW:
        w.k(k, wait=150)
    w.shot('chpw_typed4')
    w.k('ok', wait=900); w.shot('chpw_ok4')
    w.sleep(2500); w.shot('chpw_ok4_later')
    w.k('end', wait=900)
    w.k('lsk', '9', '5', '5', wait=900)
    for k in '00000000':
        w.k(k, wait=150)
    w.k('ok', wait=900); w.shot('chpw_ok8')
    for k in '12345678':
        w.k(k, wait=150)
    w.k('ok', wait=900); w.shot('chpw_new')
    for k in '12345678':
        w.k(k, wait=150)
    w.k('ok', wait=1200); w.shot('chpw_confirm')
    w.sleep(2500); w.shot('chpw_done')
    w.k('end', wait=900)
    # Change PIN (PIN check off)
    w.k('lsk', '9', '5', '6', wait=1200); w.shot('chpin')
    w.sleep(2500); w.shot('chpin_later')
    w.k('end', wait=900)
    # PIN lock on with PIN 0000
    w.k('lsk', '9', '5', '3', wait=900); w.k('up', wait=400); w.k('lsk', wait=900); w.shot('pinlock_enter')
    for k in '0000':
        w.k(k, wait=150)
    w.k('ok', wait=1500); w.shot('pinlock_0000')
    w.sleep(2500); w.shot('pinlock_0000_later')
    w.k('end', wait=900)
    # Mobile tracker
    w.k('lsk', '9', '5', '7', wait=1200); w.shot('tracker')
    for k in '12345678':
        w.k(k, wait=150)
    w.k('ok', wait=1500); w.shot('tracker_pw')
    w.sleep(1500); w.shot('tracker_pw_later')
    w.k('down', wait=400); w.shot('tracker_down')
    w.k('lsk', wait=900); w.shot('tracker_lsk')
    w.k('ok', wait=900); w.shot('tracker_lsk_ok')
    w.sleep(2000); w.shot('tracker_after')
    w.k('end', wait=900)
    # Applications > Call > Voice calls > Call diverting > Always
    w.k('lsk', '9', '6', '1', '2', '1', wait=900); w.shot('divert')
    w.k('ok', wait=900); w.shot('divert_always')
    w.k('lsk', wait=900); w.shot('divert_always_lsk')
    w.k('ok', wait=2500); w.shot('divert_activate')
    w.sleep(5000); w.shot('divert_activate_later')
    w.sleep(20000); w.shot('divert_activate_25s')
    w.k('end', wait=900)
    w.k('lsk', '9', '6', '1', '2', '3', wait=1500); w.shot('call_waiting')
    w.sleep(3000); w.shot('call_waiting_later')
    w.k('lsk', wait=900); w.shot('call_waiting_lsk')
    w.k('end', wait=900)
    # Call settings > All calls > Call time limit: on
    w.k('lsk', '9', '6', '1', '1', '6', wait=900); w.k('right', wait=400); w.shot('ctl_on')
    w.k('down', wait=400); w.shot('ctl_time')
    for k in '0130':
        w.k(k, wait=150)
    w.shot('ctl_time_typed')
    w.k('lsk', wait=1200); w.shot('ctl_saved')
    w.k('end', wait=900)
    # Fake call: hot key on, then long Down
    w.k('lsk', '9', '6', '1', '3', '1', wait=900); w.k('up', wait=400); w.k('lsk', wait=1500); w.shot('fake_hotkey_on')
    w.k('end', wait=900)
    w.k('down', hold=2500, wait=1000); w.shot('fake_long_down')
    w.sleep(3000); w.shot('fake_long_down_3s')
    w.sleep(10000); w.shot('fake_10s')
    w.sleep(3000); w.shot('fake_13s')
    w.k('call', wait=1500); w.shot('fake_answer')
    w.sleep(3000); w.shot('fake_answer_3s')
    w.k('end', wait=1500); w.shot('fake_end')
    w.sleep(2000)
    # Memory status
    w.k('lsk', '9', '8', '2', wait=900); w.k('ok', wait=900); w.shot('memstatus_phone')
    w.k('down', wait=400); w.shot('memstatus_phone_down')
    w.k('rsk', wait=700); w.k('down', 'ok', wait=900); w.shot('memstatus_sim')
    w.k('end', wait=900)
    # Clear phone memory: All
    w.k('lsk', '9', '8', '1', wait=900); w.k('ok', wait=500); w.k('lsk', wait=900); w.shot('clearmem_lsk')
    for k in '12345678':
        w.k(k, wait=150)
    w.k('ok', wait=900); w.shot('clearmem_pw')
    w.k('lsk', wait=900); w.shot('clearmem_yes')
    w.sleep(3000); w.shot('clearmem_done')
    w.k('end', wait=900)
    # Profiles: Offline
    w.k('lsk', '9', '1', wait=900)
    for i in range(5):
        w.k('down', wait=300)
    w.k('ok', wait=900); w.shot('offline_ok')
    w.k('lsk', wait=900); w.shot('offline_lsk')
    w.k('ok', wait=1500); w.shot('offline_lsk_ok')
    w.sleep(3000); w.shot('offline_later')
    w.k('end', wait=900); w.shot('offline_idle')
    for k in '5550003':
        w.k(k, wait=150)
    w.k('call', wait=1500); w.shot('offline_call')
    w.sleep(2000)
    w.k('end', wait=900)
    # Reset all with the password
    w.k('lsk', '9', '9', wait=900); w.k('ok', wait=500); w.k('lsk', wait=900); w.shot('reset_lsk')
    for k in '12345678':
        w.k(k, wait=150)
    w.k('ok', wait=900); w.shot('reset_pw')
    w.k('lsk', wait=900); w.shot('reset_yes')
    w.sleep(3000); w.shot('reset_3s')
    w.sleep(10000); w.shot('reset_13s')
    w.sleep(20000); w.shot('reset_33s')
    print(w.sheet())
