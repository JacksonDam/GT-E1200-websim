# e1200-websim

The Samsung GT-E1200's own screens (firmware E1200XPLD1), rebuilt for the web and matched pixel
for pixel against the genuine firmware running in e1200-hle. It contains Samsung's art, fonts and
text decoded from the firmware, and a product photo of the phone.

Open `index.html` from disk in a browser (no server or install needed). URL parameters:
`?t=1008` sets the clock to 10:08 (held still; add `&run=1` to let it run), `&boot=0` starts on
the idle screen, `&sim=0` without a SIM, `&lang=pl` in Polish, `&pin=1234` a SIM that asks for
its PIN, `&battery=3500` the battery's voltage in mV, `&charger=1` plugged in while off (the
charging screen), `&fresh=1` forgets the phone and SIM kept in the browser (localStorage).

Keys: the photo's keys (hold them with the mouse or a finger) or the keyboard as in e1200-hle's
play window: digits, Shift+8 `*`, Shift+3 `#`, arrows, Return OK, `[` and `]` the soft keys, Tab
Dial, Escape End (held: power off; pressed while off: power on). The test network's far end, as
e1200-hle's window: C plugs the charger in or out, I rings the phone from 5550003, O hangs up, M
sends an SMS, S takes a signal bar away, N switches the network off and on.

Sound: the firmware's melodies, alerts and key tones, as e1200-hle plays them, start after the
first click or key press on the page (browsers allow no sound before one); the phone shakes while
its vibrator runs.

Build: `npm install`, then `npm run build` (writes `index.html` and `build/app.js`).
