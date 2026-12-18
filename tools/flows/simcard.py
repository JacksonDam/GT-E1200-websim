"""A SIM card with contacts already on it, for flows that need a phonebook (Contacts, wave 2E).

e1200-hle keeps its virtual card in the run folder's `sim.txt` (one line per elementary file, its
bytes in hex). A fresh card's file is made once by e1200-hle itself (a fresh run that quits at
once saves it), then the ADN records (EF 6F3A, 28 bytes each: 14 bytes of name in the GSM 7-bit
default alphabet padded with FF, then the BCD number: length, TON/NPI 81, 10 bytes of swapped
nibbles padded with F, CCP FF, EXT1 FF; GSM 11.11 10.5.1) are written over it. A flow that sets
`'adn': [(name, number), ...]` then starts e1200-hle on that card without `--fresh` (the NOR still
starts from the shipped image: the run folder holds no nor.bin), and the web with `&adn=...`
(model/sim.ts).

Test contacts are plainly fictional (555 numbers).

Polish (flow.py --pl): the card's language preferences list Polish first, EF_ELP (2F05) "pl", "en"
(ISO 639) and EF_LP (6F05) 0x0E, 0x01 (GSM 03.38 CB language codes: Polish, English); e1200-hle's
fresh card lists English first. The phone's Settings > Phone > Language is Automatic on a fresh
flash, which takes the SIM's first language, so the phone starts in Polish with nothing else
changed (the shipped flash, the same start-up): the web's `&lang=pl` (Automatic, Polish in force).
"""
import os, subprocess

GSM = ('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§'
       '¿abcdefghijklmnopqrstuvwxyzäöñüà')
NAME, REC = 14, 28


def adn_record(name, number):
    alpha = bytes(GSM.index(c) for c in name)[:NAME]
    alpha += b'\xff' * (NAME - len(alpha))
    ton = 0x91 if number.startswith('+') else 0x81
    digits = number.lstrip('+')
    nib = ['0123456789*#'.index(c) if c in '0123456789' else {'*': 10, '#': 11, 'p': 12, 'P': 12}[c] for c in digits]
    if len(nib) % 2:
        nib.append(15)
    bcd = bytes(nib[i] | (nib[i + 1] << 4) for i in range(0, len(nib), 2))
    tail = bytes([len(bcd) + 1, ton]) + bcd + b'\xff' * (10 - len(bcd)) + b'\xff\xff'
    return alpha + tail


def fresh_card(hle_mod):
    """sim.txt of a fresh card, made by e1200-hle once and kept in TMP"""
    path = os.path.join(hle_mod.TMP, 'fresh-sim.txt')
    if os.path.exists(path):
        return open(path).read()
    run = os.path.join(hle_mod.TMP, 'runs', '_fresh_sim')
    with hle_mod.Phone(run) as ph:
        ph.cmd('sleep 10')
    text = open(os.path.join(run, 'sim.txt')).read()
    with open(path, 'w') as f:
        f.write(text)
    return text


LANG_EFS = {'pl': {'ef 2f05 ': '706c656e', 'ef 6f05 ': '0e01ffff'}}


def write_card(hle_mod, run_dir, adn, lang=None):
    """a run folder holding only a sim.txt: a fresh card with these ADN records from record 1;
    `lang` 'pl': its language preferences list Polish first"""
    lines = fresh_card(hle_mod).splitlines()
    for i, l in enumerate(lines):
        for head, hx in LANG_EFS.get(lang, {}).items():
            if l.startswith(head):
                kind, fid, inv, old = l.split()
                assert len(old) == len(hx), l
                lines[i] = ' '.join([kind, fid, inv, hx])
        if l.startswith('ef 6f3a '):
            kind, fid, inv, hx = l.split()
            data = bytearray.fromhex(hx)
            for k, (name, number) in enumerate(adn):
                data[k * REC:(k + 1) * REC] = adn_record(name, number)
            lines[i] = ' '.join([kind, fid, inv, data.hex()])
    subprocess.run(['rm', '-rf', run_dir])
    os.makedirs(run_dir)
    with open(os.path.join(run_dir, 'sim.txt'), 'w') as f:
        f.write('\n'.join(lines) + '\n')


def web_param(adn):
    """the web's URL parameter: &adn=name:number,name:number, each part URI-encoded twice (the URL
    decodes once, model/sim.ts the second time, so a name may hold ':' or ',')"""
    from urllib.parse import quote
    q = lambda s: quote(quote(s, safe=''), safe='')
    return '&adn=' + ','.join(q(n) + ':' + q(m) for n, m in adn)
