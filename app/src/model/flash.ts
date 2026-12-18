import { changed, hasSaved, keep } from './persist';

/**
 * What a start-up finds in the phone's flash, which decides how long it takes (e1200-hle DESIGN
 * 13.9).
 *
 * The phonebook process SMPB shares RTOS task 0x0D with the MMI. At every start its scan looks
 * for `/a/sbdata/smpb.dat`. A fresh phone has none (nor its /sysv NV groups, which the same first
 * start formats from 2.1 s): SMPB creates the file, 201 empty records of 355 bytes written through
 * FMM from 3.125 to 3.684 s and FMM's flush until 3.848 s, and the MMI, waiting on the same task,
 * draws the logo only after it, although the SIM was ready at 3.499 s. A flash that has the file
 * is read in 9 ms and the logo follows the SIM's ready message instead (mmi/power.ts COLD against
 * WARM and SAVED). Before e1200-hle's flash controller fix the 159th record failed, the file was
 * deleted and every start created it again; now the first start keeps it.
 *
 * `phonebook` is kept in the web's run folder (`e1200.nor`) like the flash itself. A saved phone
 * from before this part was kept had started at least once, so it has the file.
 */
class Flash {
  /** /a/sbdata/smpb.dat exists */
  phonebook = hasSaved('nor');

  /** the first start has written the file */
  created() {
    if (this.phonebook) return;
    this.phonebook = true;
    changed();
  }
}

export const flash = new Flash();

keep(
  'nor',
  'flash',
  (v) => {
    flash.phonebook = !!(v as { phonebook?: boolean } | null)?.phonebook;
  },
  () => ({ phonebook: flash.phonebook }),
);
