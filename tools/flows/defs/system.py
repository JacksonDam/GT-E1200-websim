"""Phase A flows: power-on, the idle screen, the light, the main menu, the keypad lock.

Every flow starts at power-on (the emulator holds End for 1.5 s from time 0, as a person
switching the phone on); the idle screen is up at 15.24 s.
"""

FLOWS = {
    # the power-on: nothing, the model splash (1.40 s), the Samsung logo (3.87 s), the greeting
    # (11.14 s), the idle screen (15.24 s); frames for the timing, the light all the way
    'power-on': {'steps': '''
        frames start boot
        light 1000 1
        shot dark
        light 1000 1
        shot splash
        light 3000 1
        shot logo
        light 7000 5
        shot greeting
        light 5000 1
        shot idle
        frames stop
        light 15000 5      # dimmed 10 s after the idle screen, off and asleep 5 s later
        shot asleep
    '''},

    # the idle screen registered on the test network: 001 01, five bars
    'idle-home': {'steps': '''
        sleep 20000
        shot idle
        sleep 9000
        key end            # End keeps the light on (it does nothing else here)
        sleep 9000
        key end
        sleep 9000
        key end
        sleep 9000
        key end
        sleep 1300
        frames start minute
        sleep 3000         # 10:09:00 is 60 s after power-on
        frames stop
        shot minute
    '''},

    # no SIM: "Insert SIM", limited service
    'idle-nosim': {'hle': ['--no-sim'], 'web': '&sim=0', 'steps': '''
        sleep 20000
        shot idle
        frames start popup
        key rsk
        sleep 1000
        shot rsk
        sleep 3000
        frames stop
        shot gone
        key rsk
        sleep 500
        key end
        sleep 1000
        shot back
    '''},

    # a SIM but no network: the cell is gone before the phone can register (it stays so; how
    # soon the phone searches again is not modelled yet); End keeps the light on
    'idle-nonet': {'web': '&net=0', 'steps': '''
        network off
        sleep 20000
        shot idle
        sleep 8000
        key end
        sleep 1000
        shot still
    '''},

    # the signal icon: five bars, then fewer (End keeps the light on)
    'idle-signal': {'steps': '''
        sleep 18000
        shot bars5
        signal 3
        sleep 6000
        key end
        sleep 500
        shot bars3
        signal 4
        sleep 6000
        key end
        sleep 500
        shot bars4
        signal 2
        sleep 6000
        key end
        sleep 500
        shot bars2
        signal 1
        sleep 6000
        key end
        sleep 500
        shot bars1
        signal 0
        sleep 6000
        key end
        sleep 500
        shot bars0
    '''},

    # the light: lit, dimmed 10 s after the last key, off and asleep 5 s later (and the keypad
    # locks itself); a key wakes it to the large clock for 3 s
    'light': {'steps': '''
        sleep 16000
        shot lit
        key left 120
        key end 120
        light 17000 5
        shot asleep
        key left 120
        light 300 1
        shot wake
        light 6000 5
        shot asleep-again
    '''},

    # the main menu: open it, every cell, open Settings and back out, End home
    'menu-grid': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        shot menu
        key right
        sleep 300
        shot memo
        key down
        sleep 300
        shot down
        key down
        sleep 300
        shot down2
        key down
        sleep 300
        shot wrap-down
        key left
        sleep 300
        shot left
        key left
        sleep 300
        shot left2
        key left
        sleep 300
        shot wrap-left
        key up
        sleep 300
        shot up
        key right
        sleep 300
        shot right
        key right
        sleep 300
        shot right2
        key right
        sleep 300
        shot wrap-right
        key up
        sleep 300
        shot wrap-up
        key left
        sleep 300
        shot puzzle
        key end
        sleep 500
        shot idle
    '''},

    # open one entry and back out of it
    'menu-open': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key down
        sleep 300
        key right
        sleep 300
        shot settings
        key lsk
        sleep 600
        shot list
        key down
        sleep 300
        shot list-down
        key rsk
        sleep 600
        shot back
        key rsk
        sleep 600
        shot idle
    '''},

    # the keypad lock by a long *: locked, a key while locked, unlocked by a long * again
    'keylock': {'steps': '''
        sleep 20000
        frames start lock
        down star
        sleep 1500
        shot locking
        up star
        sleep 60
        sleep 3000
        shot locked
        key 5
        sleep 300
        shot nag
        sleep 3000
        shot nag-gone
        down star
        sleep 1500
        shot unlocking
        up star
        sleep 3000
        shot unlocked
        frames stop
        key lsk
        sleep 500
        shot menu
    '''},

    # the Settings list scrolled down through all nine rows and round, then up and round; Back
    # to the menu (does the menu keep its focus when opened again?)
    'menu-list-scroll': {'steps': '''
        sleep 20000
        key lsk
        sleep 400
        key down
        sleep 300
        key right
        sleep 300
        frames start open
        key ok
        sleep 600
        frames stop
        shot list
        key down
        key down
        key down
        key down
        sleep 300
        shot row5
        frames start scroll
        key down
        sleep 300
        frames stop
        shot row6
        key down
        key down
        sleep 300
        shot row8
        key down
        sleep 300
        shot row9
        key down
        sleep 300
        shot wrap
        key up
        sleep 300
        shot wrap-up
        key up
        sleep 300
        shot row8-up
        frames start back
        key rsk
        sleep 600
        frames stop
        shot menu
        key rsk
        sleep 600
        key lsk
        sleep 600
        shot menu-again
        key ok
        sleep 600
        shot list-again      # the list reopens on the row it was left at (row 8)
        key end
        sleep 600
        shot idle
    '''},

    # asleep and locked by itself; a key shows the large clock, another the nag, `*` held unlocks
    'wake-unlock': {'steps': '''
        sleep 32000
        key 2
        sleep 400
        shot wake
        key 2
        sleep 400
        shot nag
        down star
        sleep 1200
        shot unlocking
        up star
        sleep 2500
        shot unlocked
        light 12000 5
        shot asleep
    '''},
}
