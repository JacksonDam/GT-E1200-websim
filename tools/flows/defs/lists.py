"""Wave 1C: lists: digit shortcuts, greyed rows, radio
and checkbox lists, the options popup, tabbed lists, two-line rows and the text page viewer."""

FLOWS = {
    # digits open entries directly: 9 in the main menu is Settings, 2 in Settings is Display
    'lists-digits': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        frames all digit
        key 9
        sleep 800
        frames stop
        shot settings
        key 2
        sleep 800
        shot display
        key rsk
        sleep 600
        shot back
        key 7
        sleep 800
        shot network
        key rsk
        sleep 600
        shot back2
        key end
        sleep 600
        key lsk
        sleep 500
        key 1
        sleep 800
        shot calllog
        key 5
        sleep 800
        shot callmanager
        key down
        sleep 300
        shot greyed
        key ok
        sleep 600
        shot greyed-ok
        key 2
        sleep 600
        shot greyed-2
        key up
        sleep 300
        key ok
        sleep 800
        shot duration
        key end
        sleep 600
        shot idle
    '''},
}

FLOWS.update({
    # radio lists: Backlight time (5), Keypad auto-lock (On / Off), Language (3), Profiles (8, icons)
    'lists-radio': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        frames all open
        key 4
        sleep 600
        frames stop
        shot backlight
        frames all move
        key down
        sleep 300
        frames stop
        shot down
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot bottom
        key down
        sleep 300
        shot wrap
        key up
        sleep 300
        shot wrap-up
        key rsk
        sleep 600
        shot cancel
        key 4
        sleep 600
        shot again
        key rsk
        sleep 600
        key rsk
        sleep 600
        key 4
        sleep 600
        key 3
        sleep 600
        shot autolock
        key rsk
        sleep 600
        key 1
        sleep 600
        shot language
        key end
        sleep 600
        key lsk
        sleep 500
        key 9
        sleep 600
        key 1
        sleep 600
        shot profiles
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot profiles-6
        key down
        sleep 300
        key down
        sleep 300
        shot profiles-8
        key down
        sleep 300
        shot profiles-wrap
        key end
        sleep 600
        shot idle
    '''},

    # checkbox lists: Reset (All ticks every row), Nothing selected; Privacy lock
    'lists-check': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        frames all open
        key 9
        sleep 600
        frames stop
        shot reset
        frames all tick
        key ok
        sleep 300
        frames stop
        shot all
        key down
        sleep 300
        shot down
        key ok
        sleep 300
        shot untick
        key up
        sleep 300
        key ok
        sleep 300
        shot all-again
        key ok
        sleep 300
        shot none
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot bottom
        key down
        sleep 300
        shot wrap
        frames all nothing
        key lsk
        sleep 600
        shot nothing
        sleep 2500
        frames stop
        shot nothing-gone
        key rsk
        sleep 600
        shot cancel
        key 5
        sleep 600
        key 4
        sleep 600
        shot privacy
        key ok
        sleep 300
        shot privacy-tick
        key end
        sleep 600
        shot idle
    '''},

    # the Call log's lists: one tabbed screen, left and right cycle the four
    'lists-tabs': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 1
        sleep 600
        key 1
        sleep 600
        shot recent
        frames all tab
        key right
        sleep 400
        frames stop
        shot missed
        key right
        sleep 400
        shot received
        key right
        sleep 400
        shot dialled
        key right
        sleep 400
        shot wrap
        key left
        sleep 400
        shot wrap-left
        key ok
        sleep 400
        shot ok
        key lsk
        sleep 400
        shot lsk
        key rsk
        sleep 600
        shot back
        key 3
        sleep 600
        shot received-3
        key end
        sleep 600
        shot idle
    '''},

    # two-line rows: Call duration (label over value), scrolling and wrapping
    'lists-twoline': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 1
        sleep 600
        key 5
        sleep 600
        key 1
        sleep 600
        shot duration
        frames all move
        key down
        sleep 300
        frames stop
        shot dialled
        key down
        sleep 300
        shot received
        key down
        sleep 300
        shot all
        key down
        sleep 300
        shot wrap
        key up
        sleep 300
        shot wrap-up
        key rsk
        sleep 600
        shot back
        key end
        sleep 600
    '''},

    # the text page viewer: Fake call > Help
    'lists-viewer': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 6
        sleep 600
        key 1
        sleep 600
        key 3
        sleep 600
        shot fakecall
        frames all open
        key 3
        sleep 600
        frames stop
        shot help
        frames all scroll
        key down
        sleep 300
        frames stop
        shot down
        key down
        sleep 300
        shot down2
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot down5
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot down10
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot down15
        key up
        sleep 300
        shot up
        key right
        sleep 300
        shot right
        key rsk
        sleep 600
        shot back
        key end
        sleep 600
        shot idle
    '''},

    # counts at the right: the Messages list
    'lists-counts': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key ok
        sleep 600
        shot messages
        key down
        sleep 300
        shot inbox
        key up
        sleep 300
        key up
        sleep 300
        shot wrap
        key up
        sleep 300
        key up
        sleep 300
        key up
        sleep 300
        shot templates
        key end
        sleep 600
        shot idle
    '''},

    # options popups: the dialler's five rows (move, wrap, Back), a digit in Profiles' Options,
    # Power saving mode's Options with its Help page, then Save
    'lists-options': {'steps': '''
        sleep 20000
        key star
        sleep 500
        frames all open
        key lsk
        sleep 600
        frames stop
        shot dialler
        frames all move
        key down
        sleep 300
        frames stop
        shot down
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot bottom
        key down
        sleep 300
        shot wrap
        key up
        sleep 300
        shot wrap-up
        frames all back
        key rsk
        sleep 600
        frames stop
        shot back
        key end
        sleep 600
        key end
        sleep 600
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key 5
        sleep 600
        shot powersaving
        key lsk
        sleep 600
        shot ps-options
        key 2
        sleep 600
        shot ps-help
        key down
        sleep 300
        key down
        sleep 300
        shot ps-help-down
        key rsk
        sleep 600
        shot ps-help-back
        key lsk
        sleep 600
        shot ps-help-ok
        key 1
        sleep 300
        shot ps-digit
        key down
        sleep 300
        frames all save
        key lsk
        sleep 600
        key 1
        sleep 600
        frames stop
        shot ps-saved
        key end
        sleep 600
        shot idle
    '''},
})
