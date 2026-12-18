import { QP } from '../system/qp';
import { Emitter } from './events';
import { changed, keep } from './persist';

/**
 * The SIM card: the same card as e1200-hle's virtual SIM (its src/devices/sim.cpp, GSM 11.11),
 * kept as the files' contents rather than bytes. `?sim=0` (e1200-hle `--no-sim`): no card.
 * `?pin=1234` (`--sim-pin 1234`): PIN1 enabled with that value and its counters reset, also on a
 * saved card.
 *
 * Files and their sizes (the card's, so the phone's own capacities follow from them):
 *   IMSI 6F07      001 01 0000000001 (the GSM test network 001 01)
 *   ICCID 2FE2     8900101000000000001
 *   ADN 6F3A       250 records: name up to 14 characters (14 bytes of GSM 7-bit alpha; a name
 *                  that needs UCS2 fits 6), number up to 20 digits (10 BCD bytes; EXT1 not used)
 *   FDN 6F3B       10 records, the same layout (PIN2 protected)
 *   SMS 6F3C       30 records of 176 bytes: status + 175 bytes of TPDU (one SMS of up to 160
 *                  GSM 7-bit characters or 70 UCS2 ones)
 *   MSISDN 6F40    2 records (Contacts > Own numbers: "1 Empty, 2 Empty")
 *   SMSP 6F42      the service centre, 0010100 (Messages > Settings > Sending options)
 *   LND 6F44       10 last numbers dialled, cyclic
 *   Secret codes   PIN1 0000 disabled, PUK1 12345678; PIN2 0000, PUK2 87654321; 3 tries for a
 *                  PIN, 10 for a PUK. Three wrong PINs block the PIN ("PIN blocked", then
 *                  "Enter PUK"); a PUK unblocks it and sets a new PIN.
 */
export const SIM_ADN = 250, SIM_FDN = 10, SIM_SMS = 30, SIM_MSISDN = 2, SIM_LND = 10;
export const SIM_NAME_MAX = 14, SIM_NUMBER_MAX = 20;
export const IMSI = '001010000000001';
export const ICCID = '8900101000000000001';
export const SMSC = '0010100';

/** A phonebook record (ADN, FDN, MSISDN, LND): null when the record is free. */
export interface SimEntry {
  name: string;
  number: string;
}

/** An SMS record (EF SMS): the status byte's meaning and the message. */
export interface SimSms {
  status: 'unread' | 'read' | 'sent' | 'unsent';
  /** the other party: the sender of a received message, the recipient of a sent one */
  number: string;
  text: string;
  /** the time stamp as the phone's local time, ms since 1970 (SCTS for a received message, the
   *  moment it was stored for one the phone wrote) */
  time: number;
  /** a long (concatenated) message's records past the first: the record of its first part
   *  (wave 3C; the first part's record carries the whole text) */
  cont?: number;
  /** a status report (wave 3C): its TP-ST (0 delivered) for the message to `number`; `time` is
   *  when the network sent it */
  report?: number;
  /** the user data header's elements in hex, when the message had one (3C's SOS messages) */
  udh?: string;
}

interface Chv {
  pin: string;
  tries: number;
  puk: string;
  pukTries: number;
  enabled: boolean;
}

export type PinResult = 'ok' | 'wrong' | 'blocked';

type SimEvents = {
  /** a phonebook record changed: which file and record (0-based) */
  adn: [number];
  /** an SMS record changed (0-based) */
  sms: [number];
  /** PIN1 changed state (verified, blocked, unblocked, enabled, disabled) */
  pin: [];
};

class Sim extends Emitter<SimEvents> {
  /** a card is in the phone */
  present = QP.get('sim') !== '0';
  imsi = IMSI;
  iccid = ICCID;
  smsc = SMSC;
  adn: Array<SimEntry | null> = new Array(SIM_ADN).fill(null);
  fdn: Array<SimEntry | null> = new Array(SIM_FDN).fill(null);
  msisdn: Array<SimEntry | null> = new Array(SIM_MSISDN).fill(null);
  lnd: Array<SimEntry | null> = new Array(SIM_LND).fill(null);
  sms: Array<SimSms | null> = new Array(SIM_SMS).fill(null);
  chv1: Chv = { pin: '0000', tries: 3, puk: '12345678', pukTries: 10, enabled: false };
  chv2: Chv = { pin: '0000', tries: 3, puk: '87654321', pukTries: 10, enabled: true };
  /** PIN1 has been presented since the card was last reset (a power-on resets it) */
  verified = false;

  constructor() {
    super();
    keep('sim', 'card', (v) => Object.assign(this, v as object), () => ({
      adn: this.adn, fdn: this.fdn, msisdn: this.msisdn, lnd: this.lnd, sms: this.sms,
      chv1: this.chv1, chv2: this.chv2,
    }));
    const pin = QP.get('pin');
    if (pin) this.chv1 = { ...this.chv1, pin, tries: 3, pukTries: 10, enabled: true };
    // `&adn=name:number,...`: contacts already on the card from record 1 (flows that need a
    // phonebook: tools/flows/simcard.py writes the same records into e1200-hle's sim.txt)
    const adn = QP.get('adn');
    if (adn)
      adn.split(',').forEach((e, i) => {
        const [name, number] = e.split(':').map(decodeURIComponent);
        this.adn[i] = { name: name.slice(0, SIM_NAME_MAX), number: number.slice(0, SIM_NUMBER_MAX) };
      });
  }

  /** The card is reset (power-on): it forgets the presented PIN, as a real card does. */
  reset() {
    this.verified = false;
  }

  /** The phone must ask for PIN1 (enabled and not yet presented), or the PUK (blocked). */
  needsPin(): 'pin' | 'puk' | null {
    if (!this.present || !this.chv1.enabled || this.verified) return null;
    return this.chv1.tries === 0 ? 'puk' : 'pin';
  }

  /** VERIFY CHV1 */
  verifyPin(pin: string): PinResult {
    const c = this.chv1;
    if (c.tries === 0) return 'blocked';
    if (pin === c.pin) {
      c.tries = 3;
      this.verified = true;
      this.pinChanged();
      return 'ok';
    }
    c.tries--;
    this.pinChanged();
    return c.tries === 0 ? 'blocked' : 'wrong';
  }

  /** UNBLOCK CHV1 with the PUK, setting a new PIN */
  unblockPin(puk: string, newPin: string): PinResult {
    const c = this.chv1;
    if (c.pukTries === 0) return 'blocked';
    if (puk !== c.puk) {
      c.pukTries--;
      this.pinChanged();
      return c.pukTries === 0 ? 'blocked' : 'wrong';
    }
    c.pin = newPin;
    c.tries = 3;
    c.pukTries = 10;
    c.enabled = true;
    this.verified = true;
    this.pinChanged();
    return 'ok';
  }

  /** CHANGE CHV1 */
  changePin(old: string, pin: string): PinResult {
    const r = this.verifyPin(old);
    if (r === 'ok') {
      this.chv1.pin = pin;
      this.pinChanged();
    }
    return r;
  }

  /** ENABLE / DISABLE CHV1 (Settings > Security > PIN lock), with the PIN */
  setPinEnabled(on: boolean, pin: string): PinResult {
    const r = this.verifyPin(pin);
    if (r === 'ok') {
      this.chv1.enabled = on;
      this.pinChanged();
    }
    return r;
  }

  // ---- records

  /** the first free ADN record, or -1 */
  freeAdn(): number {
    return this.adn.indexOf(null);
  }

  writeAdn(i: number, e: SimEntry | null) {
    this.adn[i] = e ? { name: e.name.slice(0, SIM_NAME_MAX), number: e.number.slice(0, SIM_NUMBER_MAX) } : null;
    this.saved();
    this.emit('adn', i);
  }

  /** the first free SMS record, or -1 */
  freeSms(): number {
    return this.sms.indexOf(null);
  }

  writeSms(i: number, m: SimSms | null) {
    this.sms[i] = m;
    this.saved();
    this.emit('sms', i);
  }

  usedSms(): number {
    return this.sms.filter(Boolean).length;
  }

  usedAdn(): number {
    return this.adn.filter(Boolean).length;
  }

  /** a number dialled: into LND, the newest first (the cyclic file's record 1) */
  dialled(number: string) {
    this.lnd = [{ name: '', number }, ...this.lnd.slice(0, SIM_LND - 1)];
    this.saved();
  }

  private saved() {
    changed();
  }

  private pinChanged() {
    changed();
    this.emit('pin');
  }
}

export const sim = new Sim();
