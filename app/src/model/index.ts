/**
 * The phone model: the data and the outside world every app reads.
 *
 *   battery   the battery and the charger: level 0-5, voltage, charger, events
 *   sim       the SIM card: presence, IMSI, PIN/PUK, its phonebook and SMS records
 *   stores    contacts, messages and the call log over the SIM and the phone's memory
 *   network   the test network 001 01: registration, signal, calls, SMS
 *   persist   localStorage, the web's run folder (reset, sync)
 *   flash     what a start-up finds in the flash (the phonebook file): how long it takes
 *   time      the firmware's clocks (kernel ticks, TDMA frames, paging)
 *
 * farEnd() runs e1200-hle's control commands for the far end and the power supply (flows), and
 * playKey() its play window's letter keys (live play).
 */
import { battery } from './battery';
import { network } from './network';

export { battery } from './battery';
export { sim } from './sim';
export { stores } from './stores';
export { network } from './network';
export * as persist from './persist';
export { flash } from './flash';

/** e1200-hle's commands: call N, answer, hangup, busy on|off, sms N TEXT, signal N, network
 *  [on|off], charger on|off|toggle, battery MV. */
export function farEnd(verb: string, args: string[]) {
  switch (verb) {
    case 'call':
      return network.call(args[0]);
    case 'answer':
      return network.answer();
    case 'hangup':
      return network.hangup();
    case 'busy':
      return network.setBusy(args[0] !== 'off');
    case 'sms':
      return network.sms(args[0], args.slice(1).join(' '));
    case 'smsudh':
      // an SMS with a user data header (e1200-hle's `smsudh HEX NUMBER TEXT`)
      return network.sms(args[1], args.slice(2).join(' '), args[0].toUpperCase());
    case 'signal':
      return network.setSignal(+args[0]);
    case 'network':
      return network.setCoverage(args[0] !== 'off');
    case 'charger':
      return battery.setCharger(args[0] === 'toggle' ? !battery.charger : args[0] === 'on');
    case 'battery':
      return battery.setVoltage(+args[0]);
    case 'report':
      return network.reportCmd(args);
  }
}

/** The play window's letter keys (e1200-hle src/main.cpp); true when the key is one of them. */
export function playKey(code: string): boolean {
  if (code === 'KeyC') farEnd('charger', ['toggle']);
  else if (code === 'KeyI') farEnd('call', ['5550003']);
  else if (code === 'KeyO') farEnd('hangup', []);
  else if (code === 'KeyM') farEnd('sms', ['5550003', 'Test message from the e1200-hle test network.']);
  else if (code === 'KeyS') farEnd('signal', [String(network.signal > 0 ? network.signal - 1 : 5)]);
  else if (code === 'KeyN') farEnd('network', [network.coverage ? 'off' : 'on']);
  else return false;
  return true;
}
