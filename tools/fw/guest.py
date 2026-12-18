"""Run the firmware's own functions off-line under unicorn, on top of a RAM snapshot
(tools/fw/ramsnap.py). Used to decode the firmware's resources with the firmware's own code, so
what comes out is exactly what the phone draws.

    g = Guest()
    buf = g.alloc(n)            # scratch memory outside the guest's own map (0xC0000000 up)
    g.call(0xce24, src, dst)    # ARM or Thumb (odd address) function, r0-r3, returns r0
"""
import os, struct
from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_MEM_UNMAPPED, UC_PROT_ALL
from unicorn.arm_const import *
import hle

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SNAP = os.path.join(REPO, 'scratch', 'fw')
RET = 0xFFFF0000          # return address: an unmapped-by-the-guest page we stop at
SCRATCH = 0xC0000000      # our buffers
STACK = 0xD0000000


class Guest:
    def __init__(self):
        ram_path = os.path.join(SNAP, 'ram.bin')
        if not os.path.exists(ram_path):
            raise SystemExit('no RAM snapshot: run python3 tools/fw/ramsnap.py first')
        self.uc = uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
        flash = bytearray(b'\xff' * 0x800000)
        cla, tfi = hle.cla(), hle.tfi()
        flash[:len(cla)] = cla
        flash[0x320000:0x320000 + len(tfi)] = tfi
        uc.mem_map(0, 0x800000, UC_PROT_ALL)
        uc.mem_write(0, bytes(flash))
        ram = open(ram_path, 'rb').read()
        # one RAM behind two addresses, as on the phone: keep them in step by mapping the same
        # host buffer twice
        import ctypes
        self._ram = ctypes.create_string_buffer(ram, len(ram))
        uc.mem_map_ptr(0xA0000000, len(ram), UC_PROT_ALL, ctypes.addressof(self._ram))
        uc.mem_map_ptr(0xA8000000, len(ram), UC_PROT_ALL, ctypes.addressof(self._ram))
        dtcm = open(os.path.join(SNAP, 'dtcm.bin'), 'rb').read()
        uc.mem_map(0x1F000000, 0x10000, UC_PROT_ALL)
        uc.mem_write(0x1F000000, dtcm)
        uc.mem_map(RET, 0x1000, UC_PROT_ALL)
        uc.mem_map(SCRATCH, 0x04000000, UC_PROT_ALL)
        uc.mem_map(STACK - 0x100000, 0x100000, UC_PROT_ALL)
        self.next = SCRATCH
        self.faults = []

        def unmapped(uc, access, addr, size, value, data):
            self.faults.append((access, addr, size, uc.reg_read(UC_ARM_REG_PC)))
            return False
        uc.hook_add(UC_HOOK_MEM_UNMAPPED, unmapped)

    def alloc(self, n, fill=0):
        a = self.next
        self.next = (a + n + 0xFFF) & ~0xFFF
        self.uc.mem_write(a, bytes([fill]) * n)
        return a

    def reset_heap(self):
        self.next = SCRATCH

    def write(self, a, b):
        self.uc.mem_write(a, bytes(b))

    def read(self, a, n):
        return bytes(self.uc.mem_read(a, n))

    def u32(self, a):
        return struct.unpack('<I', self.read(a, 4))[0]

    def call(self, fn, *args, limit=200_000_000):
        uc = self.uc
        # System mode, IRQs masked, ARM state (the Thumb bit comes from the address). Set the mode
        # FIRST: SP and LR are banked, and writing them before the switch sets the old mode's copy
        uc.reg_write(UC_ARM_REG_CPSR, 0x1F | 0xC0)
        for i, v in enumerate(args[:4]):
            uc.reg_write(UC_ARM_REG_R0 + i, v & 0xFFFFFFFF)
        sp = STACK - 0x100
        extra = args[4:]
        sp -= 4 * len(extra)
        for i, v in enumerate(extra):
            uc.mem_write(sp + 4 * i, struct.pack('<I', v & 0xFFFFFFFF))
        uc.reg_write(UC_ARM_REG_SP, sp)
        uc.reg_write(UC_ARM_REG_LR, RET)
        self.faults = []
        try:
            uc.emu_start(fn, RET, count=limit)
        except UcError as e:
            raise RuntimeError('guest %08x: %s at pc %08x %s' % (fn, e, uc.reg_read(UC_ARM_REG_PC), self.faults[-3:]))
        pc = uc.reg_read(UC_ARM_REG_PC)
        if pc != RET:
            raise RuntimeError('guest %08x stopped at %08x (instruction limit?)' % (fn, pc))
        return uc.reg_read(UC_ARM_REG_R0)
