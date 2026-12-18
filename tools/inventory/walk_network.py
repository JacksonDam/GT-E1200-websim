"""What the test network raises: an incoming call (answered, rejected, missed), an SMS arriving,
signal and coverage changes."""
from common import walk
with walk('network') as w:
    # 1. incoming call, answered
    w.cmd('call 5550003'); w.sleep(1500); w.shot('incoming_1s5')
    w.sleep(1500); w.shot('incoming_3s')
    w.k('lsk', wait=900); w.shot('incoming_lsk')
    w.k('rsk', wait=700); w.shot('incoming_lsk_back')
    w.k('call', wait=1200); w.shot('answered')
    w.sleep(2000); w.shot('answered_3s')
    w.cmd('hangup'); w.sleep(500); w.shot('far_hangup_0s5')
    w.sleep(3000); w.shot('far_hangup_3s5')
    # 2. incoming call, rejected with the right soft key
    w.cmd('call 5550003'); w.sleep(1500); w.shot('incoming2')
    w.k('rsk', wait=500); w.shot('rejected_0s5')
    w.sleep(3000); w.shot('rejected_3s5')
    # 3. missed call
    w.cmd('call 5550003'); w.sleep(4000); w.cmd('hangup'); w.sleep(800); w.shot('missed_0s8')
    w.sleep(3000); w.shot('missed_3s8')
    w.k('lsk', wait=900); w.shot('missed_lsk')
    w.k('rsk', wait=900); w.shot('missed_rsk')
    w.k('end', wait=900); w.shot('missed_end')
    # 4. an SMS arriving
    w.cmd('sms 5550003 Hello from the test network. This is a longer message to see how the viewer wraps and scrolls its text over several lines.')
    w.sleep(1500); w.shot('sms_1s5')
    w.sleep(3000); w.shot('sms_4s5')
    w.k('lsk', wait=1000); w.shot('sms_view')
    w.k('down', wait=400); w.shot('sms_view_down')
    w.k('down', wait=400); w.k('down', wait=400); w.shot('sms_view_down3')
    w.k('lsk', wait=900); w.shot('sms_view_options')
    for i in range(1, 12):
        w.k('down', wait=300); w.shot('sms_view_options_d%d' % i)
    w.k('rsk', wait=700)
    w.k('rsk', wait=900); w.shot('sms_back')
    w.k('end', wait=900); w.shot('idle_after')
    # 5. a second SMS, left unread, then idle notification
    w.cmd('sms 5550003 Second'); w.sleep(1500); w.shot('sms2_1s5')
    w.k('rsk', wait=900); w.shot('sms2_rsk')
    w.sleep(5000); w.shot('sms2_later')
    # 6. signal and coverage
    w.cmd('signal 2'); w.sleep(3000); w.shot('signal2')
    w.cmd('signal 0'); w.sleep(3000); w.shot('signal0')
    w.cmd('signal 5'); w.cmd('network off'); w.sleep(20000); w.shot('network_off_20s')
    w.sleep(40000); w.shot('network_off_60s')
    w.cmd('network on'); w.sleep(30000); w.shot('network_on_30s')
    # 7. call log with entries
    w.k('call', wait=900); w.shot('recent')
    w.k('right', wait=500); w.shot('recent_right1')
    w.k('right', wait=500); w.shot('recent_right2')
    w.k('right', wait=500); w.shot('recent_right3')
    w.k('right', wait=500); w.shot('recent_right4')
    w.k('lsk', wait=900); w.shot('recent_options')
    for i in range(1, 12):
        w.k('down', wait=300); w.shot('recent_options_d%d' % i)
    w.k('rsk', wait=700)
    w.k('ok', wait=900); w.shot('recent_ok')
    w.k('lsk', wait=900); w.shot('recent_ok_lsk')
    for i in range(1, 10):
        w.k('down', wait=300); w.shot('recent_ok_lsk_d%d' % i)
    print(w.sheet())
