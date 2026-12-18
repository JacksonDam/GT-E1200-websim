"""Wave 1D: forms and fields: the setting form, time and
date entry, the password popup, the slider and volume bars, the image picker."""

FLOWS = {
    # Time and date: the form, typing into the time, the pickers, the date; Cancel
    'forms-timedate': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        frames all open
        key 3
        sleep 600
        frames stop
        shot form
        frames all cursor
        sleep 2000
        frames stop
        shot cursor
        key 0
        sleep 300
        shot typed-0
        key 9
        sleep 300
        shot typed-9
        key 4
        sleep 300
        key 5
        sleep 300
        shot typed-4
        key down
        sleep 300
        shot format
        key right
        sleep 300
        shot format-12
        key up
        sleep 300
        shot time-12
        key down
        sleep 300
        key left
        sleep 300
        shot format-24
        key down
        sleep 300
        shot date
        key 3
        sleep 300
        shot date-3
        key down
        sleep 300
        shot dateformat
        key right
        sleep 300
        shot dateformat-r
        key down
        sleep 300
        shot wrap
        key rsk
        sleep 600
        shot cancel
        key 3
        sleep 600
        shot again
        key end
        sleep 600
        shot idle
    '''},

    # the password popup: Change password (no password yet: new, then confirm)
    'forms-password': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 5
        sleep 600
        frames all open
        key 5
        sleep 2000
        frames stop
        shot new
        frames all type
        key 1
        sleep 1500
        frames stop
        shot typed-1
        key 2
        sleep 300
        key 3
        sleep 300
        shot typed-3
        key rsk
        sleep 300
        shot cleared
        key 3
        sleep 300
        key 4
        sleep 300
        shot typed-4
        frames all confirm
        key ok
        sleep 3000
        frames stop
        shot confirm
        key 1
        sleep 300
        key 2
        sleep 300
        key 3
        sleep 300
        key 5
        sleep 300
        frames all mismatch
        key ok
        sleep 600
        shot mismatch
        sleep 2500
        frames stop
        shot mismatch-gone
        key 1
        sleep 300
        frames all short
        key ok
        sleep 600
        shot short
        sleep 2500
        frames stop
        shot short-gone
        key rsk
        sleep 300
        shot back-empty
        key rsk
        sleep 600
        shot cancel
        key end
        sleep 600
        shot idle
    '''},

    # LCD brightness: the slider; the light follows it at once (sampled), Cancel restores it
    'forms-slider': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        frames all open
        key 3
        sleep 600
        frames stop
        shot brightness
        frames all move
        key right
        light 300 1
        frames stop
        shot right
        key right
        light 300 1
        shot right2
        key right
        light 300 1
        shot right3
        key left
        light 300 1
        key left
        light 300 1
        key left
        light 300 1
        shot level2
        key left
        light 300 1
        shot level1
        key left
        light 300 1
        shot left5
        key right
        light 300 1
        key right
        light 300 1
        shot level3
        key rsk
        light 600 1
        shot cancel
        key 3
        sleep 600
        key right
        light 300 1
        key left
        light 300 1
        frames all save
        key lsk
        light 600 1
        frames stop
        shot saved
        key end
        sleep 600
        shot idle
        sleep 9000
        key end
        light 12000 5
        shot asleep
    '''},

    # Profiles > Normal > Edit: the profile editor (a setting form) and its Volume bars
    'forms-volume': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 1
        sleep 600
        key lsk
        sleep 600
        key 2
        sleep 600
        shot editor
        key down
        sleep 300
        shot editor-2
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        shot editor-6
        key down
        sleep 300
        shot editor-wrap
        key up
        sleep 300
        frames all open
        key lsk
        sleep 600
        frames stop
        shot volume
        key right
        sleep 300
        shot right
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        shot left3
        key down
        sleep 300
        shot msg
        key down
        sleep 300
        shot keypad
        key down
        sleep 300
        shot alert
        key down
        sleep 300
        shot wrap
        key rsk
        sleep 600
        shot cancel
        key lsk
        sleep 600
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        key left
        sleep 300
        shot min
        frames all save
        key lsk
        sleep 600
        frames stop
        shot saved
        key lsk
        sleep 600
        shot again
        key rsk
        sleep 600
        key rsk
        sleep 600
        shot editor-back
        key end
        sleep 600
        shot idle
    '''},

    # Display > Wallpaper: the full-screen picker
    'forms-wallpaper': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        frames all open
        key 1
        sleep 600
        frames stop
        shot wallpaper1
        key right
        sleep 400
        shot wallpaper2
        key right
        sleep 400
        shot random
        key right
        sleep 400
        shot wrap
        key left
        sleep 400
        shot wrap-left
        key right
        sleep 400
        frames all save
        key lsk
        sleep 600
        shot saved
        sleep 2500
        frames stop
        shot after
        key end
        sleep 800
        shot idle
    '''},

    # Phone > Keypad light and Call time limit: forms with value boxes, pickers and time entry
    'forms-setting': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 4
        sleep 600
        key 5
        sleep 600
        shot keypadlight
        key down
        sleep 300
        shot keypadlight-down
        key lsk
        sleep 600
        shot keypadlight-change
        key down
        sleep 300
        frames all light-save
        key lsk
        sleep 600
        frames stop
        shot keypadlight-off
        key rsk
        sleep 600
        key rsk
        sleep 600
        key 6
        sleep 600
        key 1
        sleep 600
        key 1
        sleep 600
        key 6
        sleep 600
        shot ctl
        key right
        sleep 300
        shot ctl-on
        key down
        sleep 300
        shot ctl-time
        key 1
        sleep 300
        shot ctl-typed
        key down
        sleep 300
        shot ctl-note
        frames all note
        sleep 5000
        frames stop
        shot ctl-note-5s
        key rsk
        sleep 600
        shot cancel
        key rsk
        sleep 600
        shot no
        key 6
        sleep 600
        key right
        sleep 300
        frames all ctl-save
        key lsk
        sleep 1500
        frames stop
        shot ctl-saved
        key end
        sleep 600
        shot idle
    '''},
}
