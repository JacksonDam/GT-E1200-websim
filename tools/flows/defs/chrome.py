"""Wave 1B: chrome and popups: the title bar's marquee, the
centre soft-key icon, question and wait popups, and the `end` / `rsk` rules across screens."""

FLOWS = {
    # the options popup over Call duration, its question "Are you sure?" and No
    'chrome-question': {'steps': '''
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
        frames all options
        key lsk
        sleep 800
        frames stop
        shot options
        frames all question
        key ok
        sleep 800
        frames stop
        shot question
        sleep 5000
        shot question-5s
        frames all no
        key rsk
        sleep 800
        frames stop
        shot no
        key lsk
        sleep 600
        key down
        sleep 300
        key ok
        sleep 600
        shot question-all
        key end
        sleep 800
        shot idle
    '''},

    # Profiles > Options > Save: the wait popup "Please wait" and where it returns
    'chrome-wait': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 1
        sleep 600
        shot profiles
        key lsk
        sleep 600
        shot options
        frames all wait
        key ok
        sleep 100
        shot wait-100
        sleep 200
        shot wait-300
        sleep 300
        shot wait-600
        sleep 400
        shot wait-1000
        sleep 1000
        shot wait-2000
        sleep 2000
        frames stop
        shot after
        key end
        sleep 800
        shot idle
    '''},

    # Time and date > Save: the wait popup "Saving"
    'chrome-saving': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 3
        sleep 600
        shot form
        frames all saving
        key lsk
        sleep 200
        shot saving-200
        sleep 400
        shot saving-600
        sleep 1000
        shot saving-1600
        sleep 2000
        frames stop
        shot after
        key end
        sleep 800
        shot idle
    '''},

    # long names: the highlighted row "Power saving m..." scrolls, and so does its title
    'chrome-marquee': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key up
        sleep 300
        frames all row
        sleep 11000
        frames stop
        shot row
        frames all title
        key ok
        sleep 6000
        frames stop
        shot title
        key rsk
        sleep 600
        shot back
        key end
        sleep 800
        shot idle
        key lsk
        sleep 500
        key 5
        sleep 600
        key up
        sleep 300
        frames all scroll-list
        sleep 3000
        frames stop
        shot scroll-list
        key end
        sleep 800
    '''},

    # Reset with something ticked asks "Reset settings?"; No goes back to the list
    'chrome-reset': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 9
        sleep 600
        key down
        sleep 300
        key ok
        sleep 300
        frames all question
        key lsk
        sleep 600
        frames stop
        shot question
        key rsk
        sleep 600
        shot no
        key lsk
        sleep 600
        shot again
        key end
        sleep 800
        shot idle
    '''},

    # End goes home from every kind of screen; Back goes up one level
    'chrome-end': {'steps': '''
        sleep 20000
        key lsk
        sleep 500
        key 9
        sleep 600
        key 1
        sleep 600
        key lsk
        sleep 600
        key end
        sleep 800
        shot from-options
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key 4
        sleep 600
        key end
        sleep 800
        shot from-radio
        key lsk
        sleep 500
        key 9
        sleep 600
        key 3
        sleep 600
        key end
        sleep 800
        shot from-form
        key lsk
        sleep 500
        key 9
        sleep 600
        key 5
        sleep 600
        key 5
        sleep 600
        key end
        sleep 800
        shot from-password
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key 1
        sleep 600
        key end
        sleep 800
        shot from-picker
        key lsk
        sleep 500
        key 9
        sleep 600
        key 2
        sleep 600
        key 3
        sleep 600
        key end
        sleep 800
        shot from-slider
        key lsk
        sleep 500
        key 9
        sleep 600
        key 9
        sleep 600
        key end
        sleep 800
        shot from-check
        key lsk
        sleep 500
        key 1
        sleep 600
        key 2
        sleep 600
        key end
        sleep 800
        shot from-tabs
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
        key 3
        sleep 600
        key end
        sleep 800
        shot from-viewer
        key lsk
        sleep 500
        key 9
        sleep 600
        key 3
        sleep 600
        frames all wait-end
        key lsk
        sleep 300
        key end
        sleep 3000
        frames stop
        shot from-wait
        key end
        sleep 800
        shot idle
    '''},
}
