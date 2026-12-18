"""Wave 2J, Settings part 1: Profiles (activating, the editor, its value
lists, previews, Offline), Display (Theme on every built screen, Backlight time, the wallpaper on
the idle screen), Time and date (formats on the idle screen and the large clock, range checks),
Phone (Language, Shortcuts, Caller information, Keypad light's Custom times).

Every flow starts from a fresh phone; the menus are reached by digits."""


def keys(seq, gap=600):
    """`key K` then `sleep gap` for each key of a space-separated list"""
    return ''.join('        key %s\n        sleep %d\n' % (k, gap) for k in seq.split())


SETTINGS = '        sleep 20000\n        key lsk\n        sleep 500\n        key 9\n        sleep 600\n'
PROFILES = SETTINGS + keys('1')


def activate(downs, name, extra=''):
    """from the Profiles list: move `downs` rows, Options > Save, the frames until Settings is back"""
    return keys('down ' * downs, 300) + keys('lsk') + '''
        frames all %(n)s
        key 1
        %(x)ssleep 2500
        frames stop
        shot %(n)s-saved
''' % {'n': name, 'x': extra}


FLOWS = {
    # Profiles > Options > Save on each profile in turn: Silent (its buzz), Driving, Meeting; the
    # idle screen's profile icon after each; where the list reopens
    'settings-profiles-activate': {'steps': PROFILES + '''
        shot profiles
''' + activate(1, 'silent', 'vib 1500 10\n        ') + keys('end') + '''
        shot idle-silent
''' + keys('lsk 9 1') + '''
        shot list-silent
''' + activate(1, 'driving') + keys('end') + '''
        shot idle-driving
''' + keys('lsk 9 1') + '''
        shot list-driving
''' + activate(1, 'meeting') + keys('end') + '''
        shot idle-meeting
''' + keys('lsk 9 1') + keys('down down', 300) + '''
        shot list-moved
''' + keys('rsk 1') + '''
        shot list-kept
''' + keys('end') + '''
        shot idle-meeting-2
    '''},

    # the other profiles: Outdoor (its buzz), Offline ("Please wait"; the idle screen without the
    # network), My profile 1 and 2, then Normal again
    'settings-profiles-activate2': {'steps': PROFILES + activate(4, 'outdoor', 'vib 1500 10\n        ')
                                    + keys('end') + '''
        shot idle-outdoor
''' + keys('lsk 9 1') + activate(1, 'offline') + keys('end') + '''
        shot idle-offline
''' + keys('lsk 9 1') + '''
        shot list-offline
''' + activate(1, 'my1') + keys('end') + '''
        shot idle-my1
''' + keys('lsk 9 1') + activate(1, 'my2') + keys('end') + '''
        shot idle-my2
''' + keys('lsk 9 1') + activate(1, 'normal') + keys('end') + '''
        shot idle-normal
    '''},
}


def edit(downs):
    """from the Profiles list: move `downs` rows, Options > Edit"""
    return keys('down ' * downs, 300) + keys('lsk 2')


FLOWS.update({
    # the editors of the profiles whose rows differ from Normal's (forms-volume has Normal's):
    # Silent, Meeting, Outdoor, Offline (and its two-bar Volume), My profile 1
    'settings-profiles-editors': {'steps': PROFILES + edit(1) + '''
        shot silent
''' + keys('down', 300) + '''
        shot silent-2
''' + keys('down', 300) + '''
        shot silent-wrap
''' + keys('rsk') + edit(2) + '''
        shot meeting
''' + keys('down down down', 300) + '''
        shot meeting-4
''' + keys('rsk') + edit(1) + '''
        shot outdoor
''' + keys('down down down down down', 300) + '''
        shot outdoor-6
''' + keys('rsk') + edit(1) + '''
        shot offline
''' + keys('down', 300) + '''
        shot offline-2
        frames all volume
''' + keys('lsk') + '''
        frames stop
        shot offline-volume
''' + keys('down', 300) + '''
        shot offline-volume-2
''' + keys('rsk rsk') + edit(1) + '''
        shot my1
''' + keys('down down down down down', 300) + '''
        shot my1-6
''' + keys('end') + '''
        shot idle
    '''},

    # Normal's value lists: Call alert type (7 rows, scrolling), Save Vibration (frames: the Call
    # ringtone row goes), Cancel; Keypad tone (Beep / Mute) saved Mute; Message alert type (5) saved
    # Mute (the Message alert tone row goes); the editor again
    'settings-profiles-lists': {'steps': PROFILES + edit(0) + '''
        frames all calltype
''' + keys('lsk') + '''
        frames stop
        shot calltype
''' + keys('down', 300) + '''
        shot calltype-2
''' + keys('down down down down', 300) + '''
        shot calltype-6
''' + keys('down', 300) + '''
        shot calltype-7
''' + keys('down', 300) + '''
        shot calltype-wrap
''' + keys('up up up up up', 300) + '''
        shot calltype-3
        frames all save-calltype
        record start save-calltype
        key lsk
        vib 1500 10
        record stop
        frames stop
        shot editor-vibration
''' + keys('down', 300) + '''
        shot editor-down
''' + keys('up', 300) + keys('lsk') + '''
        shot calltype-again
''' + keys('down down down down', 300) + keys('rsk') + '''
        shot editor-cancel
''' + keys('down down down', 300) + '''
        shot keypad-focus
        frames all keypad
''' + keys('lsk') + '''
        frames stop
        shot keypad
''' + keys('down', 300) + '''
        shot keypad-mute
        frames all save-keypad
        key lsk
        sleep 1500
        frames stop
        shot editor-keypad
''' + keys('up up', 300) + '''
        frames all msgtype
''' + keys('lsk') + '''
        frames stop
        shot msgtype
''' + keys('down down down down', 300) + '''
        shot msgtype-5
        frames all save-msgtype
        key lsk
        sleep 1500
        frames stop
        shot editor-mute
''' + keys('down', 300) + '''
        shot editor-mute-down
''' + keys('rsk') + '''
        shot profiles
''' + keys('lsk 2') + '''
        shot editor-kept
''' + keys('down down down', 300) + '''
        shot editor-kept-4
''' + keys('end') + '''
        shot idle
    '''},

    # Normal's tones: Call ringtone ("Default melodies", previews as the cursor moves), Save
    # Tripping; Message alert tone (previews), Save Message tone 3; Cancel after a preview
    'settings-profiles-tones': {'steps': PROFILES + edit(0) + keys('down', 300) + '''
        frames all ringtone
''' + keys('lsk') + '''
        frames stop
        shot ringtone
        record start ringtone
        key down
        sleep 4000
        shot tripping
        key down
        sleep 5000
        shot twinkling
        key down
        sleep 4000
        shot wrap
        key up
        sleep 300
        key up
        sleep 3000
        record stop
        shot tripping-again
        frames all save-ringtone
        record start save-ringtone
        key lsk
        sleep 1500
        record stop
        frames stop
        shot editor-tripping
''' + keys('down down', 300) + '''
        frames all msgtone
''' + keys('lsk') + '''
        frames stop
        shot msgtone
        record start msgtone
        key down
        sleep 3500
        key down
        sleep 2500
        record stop
        shot msgtone-3
        frames all save-msgtone
        key lsk
        sleep 1500
        frames stop
        shot editor-msgtone
''' + keys('lsk') + '''
        shot msgtone-again
        record start cancel
        key down
        sleep 600
        key rsk
        sleep 3000
        record stop
        shot editor-cancel
''' + keys('end') + '''
        shot idle
    '''},

    # with Silent in use, a sound setting of another profile asks first: "Play sound in Silent
    # profile?" No: the list without its previews; Yes: with them; Volume asks too
    'settings-profiles-silent': {'steps': PROFILES + activate(1, 'silent') + keys('1') + keys('up', 300)
                                 + keys('lsk 2') + keys('down', 300) + '''
        frames all ask
''' + keys('lsk') + '''
        frames stop
        shot ask
        frames all no
        record start no
        key rsk
        sleep 1000
        frames stop
        shot no
        key down
        sleep 4000
        record stop
        shot no-down
''' + keys('rsk') + '''
        shot cancel
''' + keys('lsk') + '''
        frames all yes
        record start yes
        key lsk
        sleep 1000
        frames stop
        shot yes
        key down
        sleep 4000
        record stop
        shot yes-down
''' + keys('rsk') + keys('up', 300) + keys('lsk') + '''
        shot calltype
''' + keys('rsk') + keys('down down down', 300) + keys('lsk') + '''
        shot msgtone-ask
''' + keys('rsk') + '''
        shot msgtone
''' + keys('rsk') + keys('down down', 300) + keys('lsk') + '''
        shot volume-ask
''' + keys('lsk') + '''
        shot volume
''' + keys('rsk') + keys('up', 300) + keys('lsk') + '''
        shot keypad
''' + keys('end') + '''
        shot idle
    '''},
})


def tour():
    """every screen wave 1 built, in the theme in force: the menus, lists, radio and checkbox
    lists, forms, popups, options, the dialler, the keypad lock, tabs, two-line rows, a text page"""
    return keys('end') + '''
        shot idle
''' + keys('lsk') + '''
        shot menu
''' + keys('right', 300) + '''
        shot menu-calllog
''' + keys('rsk star') + '''
        shot dialler
''' + keys('end') + '''
        down star
        sleep 1500
        up star
        sleep 300
        shot locked-popup
        sleep 2500
        shot lockclock
        key 5
        sleep 300
        shot nag
        down star
        sleep 1500
        up star
        sleep 300
        shot unlocked
        sleep 2500
''' + keys('lsk 9') + '''
        shot settings
''' + keys('1') + '''
        shot profiles
''' + keys('lsk') + '''
        shot options
''' + keys('2') + '''
        shot editor
''' + keys('down down down down down', 300) + '''
        shot editor-volume
''' + keys('lsk') + '''
        shot volume
''' + keys('rsk') + keys('up up up up up', 300) + keys('lsk') + '''
        shot calltype
''' + keys('rsk rsk rsk 3') + '''
        shot timedate
''' + keys('down', 300) + '''
        shot timedate-format
''' + keys('rsk 9') + '''
        shot reset
''' + keys('ok', 300) + '''
        shot reset-all
''' + keys('lsk') + '''
        shot reset-question
''' + keys('rsk rsk 5 5') + '''
        sleep 400
        shot password
''' + keys('rsk rsk 2 3') + '''
        shot slider
''' + keys('rsk 1') + '''
        shot wallpaper
''' + keys('right', 400) + keys('right', 400) + '''
        shot random
''' + keys('rsk 4') + '''
        shot backlight
''' + keys('rsk rsk 3') + '''
        frames all saving
        key lsk
        sleep 2800
        frames stop
''' + keys('9 lsk') + '''
        shot nothing
        sleep 2500
''' + keys('end lsk 1') + '''
        shot calllog
''' + keys('1') + '''
        shot tabs
''' + keys('rsk 5 1') + '''
        shot twoline
''' + keys('lsk') + '''
        shot twoline-options
''' + keys('end lsk 9 6 1 3') + keys('3', 1000) + '''
        shot help
''' + keys('down', 300) + '''
        shot help-down
''' + keys('end lsk 9 2 1') + keys('lsk', 1000) + '''
        shot saved
        sleep 3000
''' + keys('end') + '''
        shot idle-end
'''


def theme(downs, name):
    """Display > Theme: move `downs` rows and Save"""
    return SETTINGS + keys('2 2') + keys('down ' * downs, 300) + '''
        frames all save
        key lsk
        sleep 1500
        frames stop
        shot %s-saved
''' % name


FLOWS.update({
    # Display > Theme: the list restyles as the cursor moves (the title is the theme under it),
    # Cancel; then Skyline saved (frames) and Ocean again
    'settings-theme-list': {'steps': SETTINGS + keys('2') + '''
        frames all open
''' + keys('2') + '''
        frames stop
        shot theme
        frames all move
        key down
        sleep 600
        frames stop
        shot skyline
        frames all move2
        key down
        sleep 600
        frames stop
        shot emerald
''' + keys('down', 300) + '''
        shot ocean
''' + keys('up', 300) + '''
        shot emerald-up
''' + keys('rsk') + '''
        shot cancel
''' + keys('2') + '''
        shot again
''' + keys('down', 300) + '''
        frames all save
        key lsk
        sleep 1500
        frames stop
        shot skyline-saved
''' + keys('2') + '''
        shot skyline-list
''' + keys('down', 300) + '''
        shot skyline-emerald
''' + keys('down', 300) + '''
        shot skyline-ocean
        frames all save2
        key lsk
        sleep 1500
        frames stop
        shot ocean-saved
''' + keys('end') + '''
        shot idle
    '''},

    'settings-theme-skyline': {'steps': theme(1, 'skyline') + tour()},
    'settings-theme-emerald': {'steps': theme(2, 'emerald') + tour()},
})


def backlight(downs, name, wait):
    """Display > Backlight time: move `downs` rows, Save (frames), then the idle screen's light
    from just before it dims to after the panel sleeps, sampled every 5 ms (so that e1200-hle's
    under-5 ms "asleep, still dim" passage is dropped by the comparison)"""
    return SETTINGS + keys('2 4') + keys('down ' * downs, 300) + '''
        frames all save
        key lsk
        sleep 1000
        frames stop
        shot %(n)s-saved
''' % {'n': name} + keys('end') + '''
        shot idle
        sleep %(w)d
        light 8000 5
        shot asleep
        key end
        light 4000 5
        shot woken
''' % {'w': wait}


FLOWS.update({
    # Backlight time: each length, the light timed from the last key (End on the idle screen);
    # 10 secs is the 'light' flow's (defs/system.py)
    'settings-backlight-30': {'steps': backlight(1, 'b30', 28000)},
    'settings-backlight-60': {'steps': backlight(2, 'b60', 58000)},
    'settings-backlight-180': {'steps': backlight(3, 'b180', 178000)},
    'settings-backlight-600': {'steps': backlight(4, 'b600', 598000)},

    # the wallpaper on the idle screen: Wallpaper 2, then Random (what the idle screen shows,
    # over a minute, after the panel sleeps (the keypad locks itself) and wakes, unlocked, locked
    # by `*`, unlocked), then Wallpaper 1 again
    'settings-wallpaper-idle': {'steps': SETTINGS + keys('2 1') + keys('right', 400) + '''
        frames all save
        key lsk
        sleep 3000
        frames stop
''' + keys('end') + '''
        shot idle-2
''' + keys('lsk 9 2 1') + '''
        shot picker-2
''' + keys('right', 400) + keys('lsk', 3000) + keys('end') + '''
        shot idle-random
        sleep 60000
        shot idle-random-1min
        sleep 16000
        key end
        sleep 1000
        shot woken
        sleep 3000
        down star
        sleep 1500
        up star
        sleep 3000
        shot unlocked
        down star
        sleep 1500
        up star
        sleep 3000
        shot locked
        down star
        sleep 1500
        up star
        sleep 3000
        shot unlocked-2
''' + keys('lsk 9 2 1') + '''
        shot picker-random
''' + keys('right', 400) + keys('lsk', 3000) + keys('end') + '''
        shot idle-1
    '''},
})


LOCK = '''
        down star
        sleep 1500
        up star
        sleep 2500
'''

FLOWS.update({
    # Time format 12 hours and Date format YYYY/MM/DD saved together: the form, the idle screen's
    # clock and the large clock; the form again (" AM"); both back (the idle screen in 24 hours,
    # the large clock DD/MM/YYYY)
    'settings-timedate-formats': {'steps': SETTINGS + keys('3') + keys('down right', 300) + '''
        shot form-12
''' + keys('down down right', 300) + '''
        shot form-ymd
        frames all save
        key lsk
        sleep 2800
        frames stop
''' + keys('end') + '''
        shot idle-12
''' + LOCK + '''
        shot lockclock-12
''' + LOCK + keys('lsk 9 3') + '''
        shot form-again
''' + keys('down', 300) + '''
        shot form-again-format
''' + keys('left down down left', 300) + '''
        shot form-back
''' + keys('lsk', 2800) + keys('end') + '''
        shot idle-24
''' + LOCK + '''
        shot lockclock-24
''' + LOCK + '''
        shot unlocked
    '''},

    # the entries: digits out of range (an hour of 25 or 61, a day of 35 in June, month 19 and 70,
    # year 1970), left and right inside an entry; a day of 31 in February; year 1970 saved
    'settings-timedate-checks': {'steps': SETTINGS + keys('3') + keys('2', 300) + '''
        shot d2
''' + keys('5', 300) + '''
        shot d25
''' + keys('6', 300) + '''
        shot d6
''' + keys('1', 300) + '''
        shot d61
''' + keys('9', 300) + '''
        shot d9
''' + keys('left', 300) + '''
        shot left
''' + keys('left', 300) + '''
        shot left2
''' + keys('right', 300) + '''
        shot right
''' + keys('3', 300) + '''
        shot m3
''' + keys('7', 300) + '''
        shot m37
''' + keys('right', 300) + '''
        shot right-last
''' + keys('down down', 300) + '''
        shot date
''' + keys('3', 300) + '''
        shot dd3
''' + keys('5', 300) + '''
        shot dd35
''' + keys('1', 300) + '''
        shot dd1
''' + keys('5', 300) + '''
        shot dd15
''' + keys('1 9', 300) + '''
        shot mm19
''' + keys('7 0', 300) + '''
        shot mm70
''' + keys('2', 300) + '''
        shot mm2
''' + keys('left', 300) + '''
        shot dleft
''' + keys('3 1', 300) + '''
        shot dd31-feb
''' + keys('right right 1 9 7 0', 300) + '''
        shot y1970
''' + keys('lsk', 2800) + keys('3') + keys('down down', 300) + '''
        shot saved
''' + keys('end') + '''
        shot idle
    '''},
})


PHONE = SETTINGS + keys('4')

FLOWS.update({
    # Phone > Shortcuts: the form (Up, Down, Left, Right), each one's list of 15, Up changed to
    # Alarms and saved; the idle screen's up key opens it
    'settings-phone-shortcuts': {'steps': PHONE + '''
        frames all open
''' + keys('2') + '''
        frames stop
        shot shortcuts
''' + keys('down', 300) + '''
        shot down
''' + keys('down', 300) + '''
        shot left
''' + keys('down', 300) + '''
        shot right
''' + keys('down', 300) + '''
        shot wrap
        frames all list
''' + keys('lsk') + '''
        frames stop
        shot list
''' + keys('down down down down down', 300) + '''
        shot list-6
''' + keys('down down down down down down down down down', 300) + '''
        shot list-15
''' + keys('down', 300) + '''
        shot list-wrap
''' + keys('up up up up up up', 300) + '''
        shot list-none
''' + keys('up', 300) + '''
        shot list-up-wrap
''' + keys('rsk') + '''
        shot cancel
''' + keys('down', 300) + keys('lsk') + '''
        shot list-down
''' + keys('rsk up up up', 300) + keys('lsk') + keys('up up up up up', 300) + '''
        shot list-alarms
        frames all save
        key lsk
        sleep 1500
        frames stop
        shot saved
''' + keys('rsk') + '''
        shot phone
''' + keys('2') + '''
        shot again
''' + keys('end') + '''
        frames all up
''' + keys('up') + '''
        frames stop
        shot idle-up
''' + keys('end') + keys('right') + '''
        shot idle-right
''' + keys('end') + '''
        shot idle
    '''},

    # Phone > Caller information (Show / Hide: Options, Save and Help) and Language (Automatic,
    # English, Polski: the Phone list in Polish, then Automatic)
    'settings-phone-caller': {'steps': PHONE + '''
        frames all open
''' + keys('4') + '''
        frames stop
        shot caller
        frames all options
''' + keys('lsk') + '''
        frames stop
        shot options
        frames all save
        key 1
        sleep 1500
        frames stop
        shot saved
''' + keys('4') + '''
        shot caller-again
''' + keys('lsk 2') + '''
        shot help
''' + keys('rsk') + '''
        shot help-rsk
''' + keys('lsk') + '''
        shot help-ok
''' + keys('rsk 1') + '''
        shot language
''' + keys('down down', 300) + '''
        frames all polski
        key lsk
        sleep 1500
        frames stop
        shot polski
''' + keys('1') + '''
        shot language-pl
''' + keys('up up', 300) + '''
        frames all automatic
        key lsk
        sleep 1500
        frames stop
        shot automatic
''' + keys('rsk') + '''
        shot settings
''' + keys('end') + '''
        shot idle
    '''},

    # Phone > Keypad light > Set time: Custom, its Start and End times, Save
    'settings-phone-keypadlight': {'steps': PHONE + keys('5 lsk') + keys('down down', 300) + '''
        frames all custom
        key lsk
        sleep 1500
        frames stop
        shot custom
''' + keys('down', 300) + '''
        shot start
''' + keys('down', 300) + '''
        shot end
''' + keys('down', 300) + '''
        shot wrap
''' + keys('down', 300) + keys('1 8 3 0', 300) + '''
        shot start-typed
''' + keys('down', 300) + keys('0 6 1 5', 300) + '''
        shot end-typed
        frames all back
        key rsk
        sleep 1500
        frames stop
        shot back
''' + keys('5') + '''
        shot again
''' + keys('down down', 300) + '''
        shot again-end
''' + keys('2 2 1 5', 300) + '''
        frames all save
        key lsk
        sleep 1500
        frames stop
        shot saved
''' + keys('5') + keys('down down', 300) + '''
        shot saved-again
''' + keys('end') + '''
        shot idle
    '''},
})


def tour2():
    """the text editor's screens (1E) and the lists with counts and greyed rows, in the theme in
    force: Memo's empty list and editor, a T9 word, the symbol picker, Messages (counts) and its
    message editor, Call manager (a greyed row); End on the memo ("Save?" on the phone, 2G's) and
    No leave it"""
    return keys('end lsk 6', 900) + '''
        shot memo
''' + keys('lsk', 900) + '''
        shot editor
''' + keys('4 6 6 3', 150) + '''
        sleep 600
        shot typed
''' + keys('star', 300) + '''
        shot symbols
''' + keys('2', 600) + '''
        shot symbols-typed
''' + keys('lsk', 900) + '''
        shot symbols-ok
''' + keys('end rsk end lsk 5', 900) + '''
        shot messages
''' + keys('1', 900) + '''
        shot message-editor
''' + keys('end end lsk 1 5') + '''
        shot callmanager
''' + keys('down', 300) + '''
        shot greyed
''' + keys('end') + '''
        shot idle
'''


FLOWS.update({
    'settings-theme-text-skyline': {'steps': theme(1, 'skyline') + tour2()},
    'settings-theme-text-emerald': {'steps': theme(2, 'emerald') + tour2()},
})


def idle_keys(name):
    """a recording of keys on the idle screen: a digit (DTMF, opening the dialler), another, End
    (the 1046 Hz beep) and End again"""
    return '''
        record start %s
        key 5
        sleep 400
        key 0
        sleep 400
        key end
        sleep 600
        key end
        sleep 800
        record stop
''' % name


FLOWS.update({
    # the profile in force decides the key tones and the charger's tones (1G's sound API):
    # Normal (keypad level 2), Meeting (Keypad tone Mute: none), Outdoor (level 7; the charger
    # at its Alert tone level 7), Offline (level 2), and Normal with its Keypad tone set to Mute.
    # Compare with tools/flows/sound.py settings-sound-
    'settings-sound-profiles': {'steps': PROFILES + keys('end') + idle_keys('normal') + keys('lsk 9 1')
                                + activate(3, 'meeting') + keys('end') + idle_keys('meeting') + keys('lsk 9 1')
                                + activate(1, 'outdoor') + keys('end') + idle_keys('outdoor') + '''
        record start outdoor-charger
        charger on
        sleep 1500
        charger off
        sleep 1500
        record stop
''' + keys('lsk 9 1') + activate(1, 'offline') + keys('end') + idle_keys('offline') + keys('lsk 9 1')
                                + keys('up up up up up', 300) + keys('lsk 1', 2500) + keys('1 lsk 2')
                                + keys('down down down down', 300) + keys('lsk down lsk', 600) + keys('end')
                                + idle_keys('normal-mute') + '''
        shot idle
    '''},
})


FLOWS.update({
    # Offline: the idle screen without the network; a call from the test network does not ring;
    # back to Normal, the network comes back (frames: the signal icon and the name)
    'settings-profiles-offline': {'steps': PROFILES + activate(5, 'offline') + keys('end') + '''
        shot idle
        call 5550003
        sleep 4000
        shot no-ring
        hangup
        sleep 1000
''' + keys('end lsk 9 1') + keys('up up up up up', 300) + keys('lsk') + '''
        key 1
        sleep 800
        frames all back
        key end
        sleep 6000
        frames stop
        shot back
        sleep 2000
        key end
        sleep 600
        shot normal
    '''},
})


FLOWS.update({
    # 12 hours in Time and date's Time entry: AM / PM is a part after the minutes (right from the
    # minutes, and the minutes typed in full move onto it); right, OK and digits switch it, star
    # does nothing, left goes back; the centre soft key is the other one, lower case after the
    # Time format was switched ("am"), upper case when the form opens in 12 hours ("AM"); an hour
    # of 00 or past 12 gives 12 and stays; saved as PM, the idle screen's clock
    'settings-timedate-ampm': {'steps': SETTINGS + keys('3') + keys('down right up', 300) + '''
        shot lower
        frames all ampm
''' + keys('right right', 300) + '''
        frames stop
        shot ampm
        frames all toggle
''' + keys('right', 300) + '''
        frames stop
        shot toggle
''' + keys('ok', 300) + '''
        shot ok
''' + keys('star', 300) + '''
        shot star
''' + keys('5', 300) + '''
        shot digit
''' + keys('left', 300) + '''
        shot left
''' + keys('left 0 0', 300) + '''
        shot h00
''' + keys('1 3', 300) + '''
        shot h13
''' + keys('0 1', 300) + '''
        shot h01
''' + keys('2 2', 300) + '''
        shot m22
''' + keys('ok', 300) + '''
        shot m22-ok
''' + keys('down', 300) + '''
        shot down
''' + keys('up', 300) + '''
        shot up
''' + keys('lsk', 2800) + keys('end') + '''
        shot idle
''' + keys('lsk 9 3') + '''
        shot upper
''' + keys('right right', 300) + '''
        shot upper-ampm
''' + keys('right', 300) + '''
        shot upper-toggle
''' + keys('rsk') + '''
        shot cancel
''' + keys('rsk') + '''
        shot no
    '''},
})
