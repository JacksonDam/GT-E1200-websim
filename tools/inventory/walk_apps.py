"""Applications: the calculator's keys, the convertor with a value, the timer running out,
the stopwatch running with laps, the torch."""
from common import walk
with walk('apps') as w:
    # Calculator: 12 + 3.5 x 2 =
    w.k('lsk', '7', 'ok', wait=900); w.shot('calc')
    for k in ['1', '2']:
        w.k(k, wait=200)
    w.shot('calc_12')
    w.k('right', wait=400); w.shot('calc_plus')
    w.k('3', wait=200); w.k('lsk', wait=400); w.shot('calc_lsk_dot')
    w.k('5', wait=200); w.shot('calc_3_5')
    w.k('up', wait=400); w.shot('calc_times')
    w.k('2', wait=200); w.k('ok', wait=700); w.shot('calc_equals')
    w.k('left', wait=400); w.k('9', wait=200); w.k('9', wait=200); w.k('ok', wait=700); w.shot('calc_minus')
    w.k('down', wait=400); w.k('0', wait=200); w.k('ok', wait=900); w.shot('calc_div0')
    w.sleep(2500); w.shot('calc_div0_later')
    w.k('star', wait=400); w.shot('calc_star')
    w.k('hash', wait=400); w.shot('calc_hash')
    w.k('lsk', wait=300); w.k('lsk', wait=300); w.shot('calc_lsk2')
    w.k('lsk', wait=300); w.shot('calc_lsk3')
    w.k('rsk', wait=400); w.shot('calc_clear1')
    w.k('rsk', hold=1500, wait=600); w.shot('calc_clear_long')
    w.k('rsk', wait=700); w.shot('calc_back')
    # Convertor: Length, type 12
    w.k('down', 'ok', wait=900)            # Convertor
    w.k('down', 'ok', wait=900); w.shot('conv_length')
    w.k('down', wait=500); w.shot('conv_length_down')
    for k in '12':
        w.k(k, wait=200)
    w.sleep(500); w.shot('conv_length_12')
    w.k('up', wait=500); w.k('right', wait=500); w.shot('conv_length_unit_cm')
    w.k('down', wait=500); w.k('down', wait=500); w.k('right', wait=500); w.k('right', wait=500); w.k('right', wait=500); w.shot('conv_length_to_m')
    w.k('star', wait=400); w.shot('conv_star')
    w.k('lsk', wait=800); w.shot('conv_lsk_reverse')
    w.k('end', wait=900)
    # Temperature: # gives the sign
    w.k('lsk', '7', 'down', 'ok', wait=900)
    for i in range(5):
        w.k('down', wait=200)
    w.k('ok', wait=900); w.k('down', wait=500); w.k('hash', wait=400); w.k('4', wait=200); w.k('0', wait=200); w.shot('conv_temp_minus40')
    w.k('end', wait=900)
    # Currency with a rate
    w.k('lsk', '7', 'down', 'ok', wait=900); w.k('ok', wait=900)
    w.k('down', wait=500); w.k('5', wait=200); w.shot('conv_currency_5')
    w.k('end', wait=900)
    # Timer: 5 s
    w.k('lsk', '7', '3', wait=900); w.shot('timer')
    w.k('lsk', wait=900); w.shot('timer_set')
    for k in '000005':
        w.k(k, wait=200)
    w.shot('timer_set_5s')
    w.k('lsk', wait=900); w.shot('timer_started')
    w.sleep(2000); w.shot('timer_2s')
    w.sleep(4000); w.shot('timer_done_6s')
    w.sleep(3000); w.shot('timer_done_9s')
    w.k('ok', wait=900); w.shot('timer_done_ok')
    w.sleep(60000); w.shot('timer_60s')
    w.k('end', wait=900)
    # Timer with a pause, then End leaves it running?
    w.k('lsk', '7', '3', wait=900); w.k('lsk', wait=900)
    for k in '000100':
        w.k(k, wait=200)
    w.k('lsk', wait=900); w.sleep(3000); w.k('lsk', wait=700); w.shot('timer_lsk_while_running')
    w.k('rsk', wait=700); w.shot('timer_rsk_while_running')
    w.k('end', wait=900); w.shot('timer_end_idle')
    w.sleep(60000); w.shot('timer_rang_on_idle')
    w.sleep(3000); w.shot('timer_rang_on_idle_3s')
    w.k('rsk', wait=900); w.shot('timer_rang_rsk')
    w.k('end', wait=900)
    # Stopwatch
    w.k('lsk', '7', '4', wait=900); w.shot('sw')
    w.k('lsk', wait=300); w.shot('sw_start')
    w.sleep(2500); w.shot('sw_2s5')
    w.k('lsk', wait=300); w.shot('sw_record1')
    w.sleep(1500); w.k('lsk', wait=300); w.shot('sw_record2')
    w.k('ok', wait=500); w.shot('sw_ok')
    w.sleep(2000); w.shot('sw_ok_2s')
    w.k('ok', wait=500); w.shot('sw_ok2')
    w.k('rsk', wait=500); w.shot('sw_rsk')
    w.k('lsk', wait=500); w.shot('sw_lsk_after_stop')
    w.k('rsk', wait=700); w.shot('sw_back')
    print(w.sheet())
