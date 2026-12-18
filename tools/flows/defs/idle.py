"""Wave 2A: the idle screen's keys and shortcuts, the dialler, codes, the notification cards and
the lock screen.

Every flow starts at power-on; the idle screen is up at 15.24 s. Shots of other apps' screens
(the Calendar, the Contact list, Create contact, the torch, the call screens) are left to their
owners: these flows shoot what wave 2A draws and the entry screens that exist.
"""

K = {'*': 'star', '#': 'hash'}


def typ(s, hold=100, gap=100):
    """type characters in the dialler: each a press of `hold` ms, then 60 + `gap` ms"""
    return '\n'.join('key %s %d\nsleep %d' % (K.get(c, c), hold, gap) for c in s)


def held(key, ms=1200, after=0):
    out = 'down %s\nsleep %d\nup %s' % (key, ms, key)
    return out + ('\nsleep %d' % after if after else '')


FLOWS = {
    # the keys that open other screens from the idle screen, each with Back or End
    'idle-keys': {'steps': '''
        sleep 18000
        frames all up
        key up
        sleep 800
        frames stop
        shot profiles
        frames all upback
        key rsk
        sleep 800
        frames stop
        shot back
        frames all right
        key right
        sleep 800
        frames stop
        shot messages
        frames all rightback
        key rsk
        sleep 800
        frames stop
        shot back2
        frames all call
        key call
        sleep 800
        frames stop
        shot recent
        key rsk
        sleep 800
        frames all left
        key left
        sleep 1500
        frames stop
        shot create
        key end
        sleep 800
        shot back3
        key ok
        sleep 800
        shot menu
        key end
        sleep 800
        key lsk
        sleep 800
        shot menu2
        key end
        sleep 800
        shot idle
    '''},

    # the same keys held: Call, left, right, OK and the left soft key do what they do pressed
    'idle-keys-long': {'steps': '''
        sleep 18000
        ''' + held('call', 1200, 600) + '''
        shot recent
        key end
        sleep 600
        ''' + held('left', 1200, 600) + '''
        shot create
        key end
        sleep 600
        ''' + held('right', 1200, 600) + '''
        shot messages
        key end
        sleep 600
        ''' + held('ok', 1200, 600) + '''
        shot menu
        key end
        sleep 600
        ''' + held('lsk', 1200, 600) + '''
        shot menu2
        key end
        sleep 600
        shot idle
    '''},

    # no SIM: left, right, Call and the right soft key answer "Insert SIM card"; up and the
    # menu work
    'idle-keys-nosim': {'hle': ['--no-sim'], 'web': '&sim=0', 'steps': '''
        sleep 18000
        frames all left
        key left
        sleep 600
        frames stop
        shot left
        sleep 2500
        shot left-gone
        key right
        sleep 600
        shot right
        sleep 2500
        key call
        sleep 600
        shot call
        sleep 2500
        key rsk
        sleep 600
        shot rsk
        sleep 2500
        key up
        sleep 800
        shot profiles
        key end
        sleep 800
        key 5
        sleep 600
        shot dialler
        key end
        sleep 800
        shot idle
    '''},

    # `#` held: Silent on (the dialler with "#", the status bar's icon, "Silent profile on"),
    # then again: "Normal profile on"
    'idle-silent': {'steps': '''
        sleep 18000
        frames all on
        down hash
        sleep 1500
        shot held
        up hash
        sleep 300
        shot popup
        sleep 2500
        frames stop
        shot idle-silent
        key end
        sleep 500
        frames all off
        down hash
        sleep 1500
        shot held2
        up hash
        sleep 2800
        frames stop
        shot idle-normal
    '''},

    # 2-9 held: speed dial, none set ("Entry is empty"); 0 held: "+"; 1 held: the voice server
    'idle-long': {'steps': '''
        sleep 18000
        frames all two
        down 2
        sleep 1200
        shot two-held
        up 2
        sleep 2800
        frames stop
        shot two-after
        ''' + held('9', 1200, 300) + '''
        shot nine
        sleep 3000
        frames all zero
        down 0
        sleep 1200
        shot zero-held
        up 0
        sleep 600
        frames stop
        shot plus
        key end
        sleep 600
        frames all one
        down 1
        sleep 1200
        shot one-held
        up 1
        sleep 600
        frames stop
        shot one
    '''},

    # typing: the 32-px digits six a line up to 18, then the 24-px digits eight a line, four
    # lines with the ellipsis past 32
    'idle-dial-type': {'steps': '''
        sleep 18000
        frames all type
        ''' + '\n'.join('key %s 100\nsleep 200\nshot n%02d' % (c, i + 1) if (i + 1) in (1, 2, 6, 7, 12, 13, 18, 19, 24, 25, 32, 33, 40, 41, 43) else 'key %s 100\nsleep 200' % c
                        for i, c in enumerate('1234567890123456789012345678901234567890123')) + '''
        frames stop
        sleep 1000
        shot blink
    '''},

    # the cursor: up, down, left, right in the 32-px form, the 24-px form and past four lines
    'idle-dial-cursor': {'steps': '''
        sleep 18000
        ''' + typ('12345678901234', 100, 40) + '''
        shot typed14
        frames all move
        ''' + '\n'.join('key %s 100\nsleep 40\nshot %s' % (k, n) for k, n in [
            ('up', 'up0'), ('up', 'up1'), ('up', 'up2'), ('down', 'down0'), ('down', 'down1'), ('down', 'down2'),
            ('left', 'left0'), ('left', 'left1'), ('left', 'left2'), ('up', 'upmid'), ('down', 'downmid'),
            ('right', 'right0'), ('right', 'right1'), ('right', 'right2'), ('right', 'right3')]) + '''
        frames stop
        sleep 600
        ''' + typ('1234567890', 100, 40) + '''
        shot typed24
        ''' + '\n'.join('key %s 100\nsleep 40\nshot %s' % (k, n) for k, n in [
            ('up', 'up24-0'), ('up', 'up24-1'), ('up', 'up24-2'), ('up', 'up24-3'), ('left', 'left24')]) + '''
        ''' + typ('1234567890', 100, 40) + '''
        shot typed34
        ''' + '\n'.join('key %s 100\nsleep 40\nshot %s' % (k, n) for k, n in [
            ('up', 'up34-0'), ('up', 'up34-1'), ('down', 'down34-0'), ('down', 'down34-1'), ('down', 'down34-2'),
            ('down', 'down34-3'), ('down', 'down34-4'), ('down', 'down34-5')]) + '''
    '''},

    # a long number: the view follows the cursor a line at a time, the ellipses at both ends
    'idle-dial-long': {'steps': '''
        sleep 18000
        ''' + typ('123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890', 60, 40) + '''
        sleep 300
        shot typed
        ''' + '\n'.join('key %s 100\nsleep 40\nshot %s' % (k, n) for k, n in [
            ('up', 'up0'), ('up', 'up1'), ('up', 'up2'), ('up', 'up3'), ('up', 'up4'), ('up', 'up5'), ('up', 'up6'),
            ('up', 'up7'), ('down', 'down0'), ('down', 'down1'), ('down', 'down2')]) + '''
        key 5 1200
        sleep 40
        shot long5
        key 1 1200
        sleep 40
        shot long1
        key hash 1200
        sleep 40
        shot longhash
        key star 1200
        sleep 40
        shot longstar
    '''},

    # editing: insert in the middle, Clear (one, then held: it repeats), 0 held "+", * held "P"
    # (twice), # held, the Exit soft key, Exit
    'idle-dial-edit': {'steps': '''
        sleep 18000
        ''' + typ('12345') + '''
        sleep 200
        key left
        sleep 200
        key left
        sleep 200
        frames all insert
        key 9
        sleep 200
        frames stop
        shot insert9
        key rsk
        sleep 200
        shot del-mid
        key right
        sleep 200
        key rsk
        sleep 200
        shot del-end
        frames all clearheld
        key rsk 1500
        sleep 400
        frames stop
        shot cleared
        key 7
        sleep 200
        frames all plus
        key 0 1500
        sleep 200
        frames stop
        shot plus
        key star 1500
        sleep 200
        shot pause
        key star 1500
        sleep 200
        shot pause2
        key hash 1500
        sleep 200
        shot hashlong
        key star
        sleep 200
        key hash
        sleep 200
        shot starhash
        ''' + typ('5678901234') + '''
        frames all clearheld2
        key rsk 3000
        sleep 400
        frames stop
        shot cleared2
        frames all exit
        key rsk
        sleep 600
        frames stop
        shot exit
    '''},

    # the dialler's Options: open, move, Back; Send message (the number in To); Update existing
    # with no contacts ("Entry is empty", then the dialler); Exit; OK and End
    'idle-dial-options': {'steps': '''
        sleep 18000
        ''' + typ('5550003') + '''
        sleep 300
        frames all open
        key lsk
        sleep 600
        frames stop
        shot options
        key down
        sleep 300
        shot down
        frames all back
        key rsk
        sleep 800
        frames stop
        shot back
        key lsk
        sleep 600
        frames all send
        key 2
        sleep 1000
        frames stop
        shot send
        key end
        sleep 800
        ''' + typ('5550003') + '''
        sleep 300
        key lsk
        sleep 600
        frames all update
        key 4
        sleep 3000
        frames stop
        shot update
        key lsk
        sleep 600
        frames all exit
        key 5
        sleep 800
        frames stop
        shot exit
        ''' + typ('12') + '''
        sleep 300
        frames all end
        key end
        sleep 800
        frames stop
        shot end
    '''},

    # codes: the IMEI and the version popups; any key closes them, and the dialler
    'idle-codes': {'steps': '''
        sleep 18000
        frames all imei
        ''' + typ('*#06#') + '''
        sleep 1000
        frames stop
        shot imei
        sleep 3000
        shot imei-4s
        key lsk
        sleep 800
        shot imei-closed
        ''' + typ('*#1111#') + '''
        sleep 1000
        shot sw
        key 5
        sleep 800
        shot sw-closed
        ''' + typ('*#1234#') + '''
        sleep 1000
        shot dev
        key end
        sleep 800
        ''' + typ('*#2222#') + '''
        sleep 1000
        shot hw
        key rsk
        sleep 800
        ''' + typ('*#03#') + '''
        sleep 1000
        shot unique
        key ok
        sleep 800
        ''' + typ('*#737425#') + '''
        sleep 1000
        shot version
        key down
        sleep 800
        shot idle
        ''' + typ('*#07#') + '''
        sleep 1000
        shot notacode
        key end
        sleep 800
    '''},
}

FLOWS.update({
    # a message on the lit idle screen: the envelope, then the card; End drops it; the count is
    # the unread messages; Exit; View (the Inbox, 2D's: not shot) drops it; a message during the
    # menu shows its card when the idle screen comes back
    'idle-card-sms': {'steps': '''
        sleep 18000
        key end
        sleep 1000
        frames all sms1
        sms 5550003 Hello
        sleep 4000
        frames stop
        shot card1
        frames all end
        key end
        sleep 500
        frames stop
        shot card1-end
        sms 5550003 Second
        sleep 4000
        shot card2
        frames all exit
        key rsk
        sleep 800
        frames stop
        shot exit
        sms 5550003 Third
        sleep 4000
        shot card3
        key lsk
        sleep 1000
        key end
        sleep 800
        shot after-view
        key lsk
        sleep 600
        sms 5550003 Menu
        sleep 4000
        shot in-menu
        frames all back
        key end
        sleep 800
        frames stop
        shot after-menu
    '''},

    # missed calls: the card after the call ends unanswered (the ring and "Call missed" are 2B's:
    # not shot); a second; a message too: two tabs, newest first, left / right, Exit, the dialler
    # over the card, End
    'idle-card-missed': {'steps': '''
        sleep 18000
        key end
        sleep 1000
        call 5550003
        sleep 3000
        frames all missed
        hangup
        sleep 5000
        frames stop
        shot missed1
        key rsk
        sleep 800
        shot exit
        call 5550003
        sleep 3000
        hangup
        sleep 5000
        shot missed2
        key up
        sleep 300
        sms 5550003 Hello
        sleep 4000
        shot both
        frames all right
        key right
        sleep 600
        frames stop
        shot right
        key right
        sleep 600
        shot right2
        key left
        sleep 600
        shot left
        key up
        sleep 600
        shot up
        key down
        sleep 600
        shot down
        key rsk
        sleep 800
        shot exit-sms
        key 5
        sleep 800
        shot five
        key end
        sleep 800
        shot five-end
        key star 1500
        sleep 3000
        shot locked
        key 5
        sleep 600
        shot nag
        down star
        sleep 1200
        up star
        sleep 2500
        shot unlocked
        key end
        sleep 800
        shot end
    '''},

    # a message while the panel sleeps and the keypad is locked: the panel wakes to the locked
    # idle screen with the card and no soft keys; a key: the nag over it; `*` held: unlocked,
    # with View / Exit
    'idle-card-locked': {'steps': '''
        sleep 18000
        sleep 20000
        shot asleep
        light 1000 5
        sms 5550003 Asleep
        light 4000 5
        shot sms-asleep
        key 5
        sleep 800
        shot nag
        down star
        sleep 1200
        up star
        sleep 2500
        shot unlocked
        key rsk
        sleep 800
        shot exit
    '''},

    # Polish: the cards' words ("Nowa wiad.", "Wiadomości", "Poł.nieodeb.", "Nieodebrane")
    'idle-card-pl': {'web': '&lang=pl', 'steps': '''
        sleep 18000
        hle: key lsk
        sleep 780
        hle: key 9
        sleep 780
        hle: key 4
        sleep 780
        hle: key 1
        sleep 780
        hle: key down
        sleep 480
        hle: key down
        sleep 480
        hle: key lsk
        sleep 980
        key end
        sleep 800
        sms 5550003 Hello
        sleep 4000
        shot sms1
        sms 5550003 Hello
        sleep 4000
        shot sms2
        key up
        sleep 300
        call 5550003
        sleep 3000
        hangup
        sleep 5000
        shot missed1
        key up
        sleep 300
        call 5550003
        sleep 3000
        hangup
        sleep 5000
        shot missed2
    '''},
})

FLOWS.update({
    # the sounds of wave 2A's screens: "Entry is empty", the IMEI popup, "Voice server not
    # entered", a message's arrival on the idle screen (its card), the dialler's keys and Clear
    # held
    'idle-sound': {'steps': '''
        sleep 18000
        record start empty
        down 2
        sleep 1200
        up 2
        sleep 2500
        record stop
        record start imei
        ''' + typ('*#06#', 100, 300) + '''
        sleep 1500
        key end
        sleep 800
        record stop
        record start voice
        down 1
        sleep 1200
        up 1
        sleep 2500
        key end
        sleep 1000
        record stop
        key end
        sleep 1000
        record start sms
        sms 5550003 Hello
        sleep 6000
        sms 5550003 Again
        sleep 6000
        record stop
        key rsk
        sleep 1000
        record start dialler
        ''' + typ('123', 100, 300) + '''
        key left
        sleep 400
        key rsk 2000
        sleep 600
        key rsk
        sleep 1000
        record stop
    '''},
})

FLOWS.update({
    # the PIN at start-up, checked from the idle screen: switched off there with End held (from
    # the dialler), on again with End held, the PIN asked again, the idle screen
    'idle-power-pin': {'hle': ['--sim-pin', '1234'], 'web': '&pin=1234', 'steps': '''
        sleep 12000
        shot pin
        ''' + typ('1234') + '''
        key ok
        light 6000 5
        shot idle
        key 5
        sleep 500
        frames all off
        down end
        light 2000 5
        up end
        light 4000 5
        frames stop
        shot off
        sleep 2000
        frames all on
        down end
        light 2000 5
        up end
        light 9000 5
        frames stop
        shot pin-again
        ''' + typ('1234') + '''
        key ok
        light 6000 5
        shot idle-again
        key lsk
        sleep 600
        down end
        light 2000 5
        up end
        light 4000 5
        shot off-from-menu
    '''},
})

FLOWS.update({
    # the 12-hour form (Settings > Time and date): AM / PM on the idle screen, the card and the
    # lock screen; then 15:08 typed: PM
    'idle-12h': {'steps': '''
        sleep 18000
        key lsk
        sleep 600
        key 9
        sleep 600
        key 3
        sleep 800
        key down
        sleep 300
        key right
        sleep 300
        key ok
        sleep 3500
        key end
        sleep 800
        shot am
        sms 5550003 Hi
        sleep 4000
        shot card
        key rsk
        sleep 600
        key star 1500
        sleep 3000
        shot lock
        down star
        sleep 1200
        up star
        sleep 2500
        key lsk
        sleep 600
        key 9
        sleep 600
        key 3
        sleep 800
        key down
        sleep 300
        key left
        sleep 300
        key up
        sleep 300
        key 1
        sleep 300
        key 5
        sleep 300
        key 0
        sleep 300
        key 8
        sleep 300
        key down
        sleep 300
        key right
        sleep 300
        key ok
        sleep 3500
        key end
        sleep 800
        shot pm
        key star 1500
        sleep 3000
        shot lockpm
    '''},
})

FLOWS.update({
    # the main menu's digits: each moves the focus to its cell (drawn first), then opens it
    # (the screens behind 2-4, 7 and 8 are other apps': shot before they open)
    'idle-menu-digits': {'steps': '''
        sleep 18000
        key lsk
        sleep 600
        down 1
        sleep 20
        shot digit1
        up 1
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 2
        sleep 20
        shot digit2
        up 2
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 3
        sleep 20
        shot digit3
        up 3
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 4
        sleep 20
        shot digit4
        up 4
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 5
        sleep 20
        shot digit5
        up 5
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 6
        sleep 20
        shot digit6
        up 6
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 7
        sleep 20
        shot digit7
        up 7
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 8
        sleep 20
        shot digit8
        up 8
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        down 9
        sleep 20
        shot digit9
        up 9
        sleep 1000
        key end
        sleep 800
        key lsk
        sleep 600
        key 0
        sleep 600
        key star
        sleep 600
        key hash
        sleep 600
        key call
        sleep 600
        shot others
        key end
        sleep 800
        shot idle
    '''},

    # no SIM: Messages answers "Insert SIM card" over the menu, by OK, the left soft key or 5
    'idle-menu-nosim': {'hle': ['--no-sim'], 'web': '&sim=0', 'steps': '''
        sleep 18000
        key lsk
        sleep 600
        frames all ok
        key ok
        sleep 300
        shot ok
        sleep 2500
        frames stop
        shot ok-later
        key lsk
        sleep 300
        shot lsk
        sleep 2500
        key 1
        sleep 600
        shot calllog
        key end
        sleep 600
        key lsk
        sleep 600
        frames all five
        key 5
        sleep 300
        shot five
        sleep 2500
        frames stop
        shot five-later
        key rsk
        sleep 600
        shot back
    '''},
})
