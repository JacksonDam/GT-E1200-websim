"""Polish: the genuine phone is switched to Polski in Settings > Phone > Language; the web runs
with &lang=pl from the start (its Phone settings are not built yet, so the keys that switch the
language do nothing there). Shots only after the switch."""

FLOWS = {
    'lang-pl': {'web': '&lang=pl', 'steps': '''
        sleep 20000
        key lsk
        sleep 400
        key down
        sleep 300
        key right
        sleep 300
        key ok             # Settings
        sleep 600
        key down
        sleep 300
        key down
        sleep 300
        key down
        sleep 300
        key ok             # Phone
        sleep 600
        key ok             # Language
        sleep 600
        key down
        sleep 300
        key down
        sleep 300
        key lsk            # Save: Polski
        sleep 800
        key end
        sleep 800
        shot idle
        key lsk
        sleep 600
        shot menu
    '''},
}
