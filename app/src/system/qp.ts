/** URL parameters.
 *
 *   ?t=HHMM[&s=SS][&d=YYYY-MM-DD]  the phone's clock at power-on (default: the Mac's clock).
 *                                  Without &run=1 the clock is held there (for still pictures);
 *   &run=1                         the clock runs from there
 *   &flow=1                        flow mode: time moves only when tools/flows drives it
 *                                  (window.__e1200.advance); the clock runs with that time, as the
 *                                  emulator's RTC runs with emulated time
 *   &boot=0                        skip the power-on: start on the idle screen (live play)
 *   &sim=0                         no SIM card ("Insert SIM", as e1200-hle --no-sim)
 *   &net=0                         a SIM but no network coverage
 *   &pin=1234                      the SIM asks for PIN1 1234 at start-up (e1200-hle --sim-pin)
 *   &battery=MV                    the battery's voltage (e1200-hle --battery; default 3900)
 *   &charger=1                     the charger plugged in, the phone off: the charging screen
 *                                  (e1200-hle --charger)
 *   &fresh=1                       forget the saved phone and SIM (e1200-hle --fresh; flows are
 *                                  always fresh and never saved: model/persist.ts)
 *   &adn=NAME:NUMBER,...           contacts on the SIM from its first record (URI-encoded; flows'
 *                                  'adn' option, tools/flows/simcard.py)
 *   &lang=pl                       Polish (the firmware's other language)
 *   &scale=N                       N screen pixels per phone pixel (default: the largest that fits)
 */
export const QP = new URLSearchParams(location.search);
export const FLOW = QP.get('flow') === '1';
