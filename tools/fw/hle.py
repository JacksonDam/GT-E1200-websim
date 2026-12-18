"""Shared access to the reference emulator, e1200-hle, for the firmware and flow tools.

    from hle import HLE, FW, Phone
    with Phone(run_dir, rtc='2012-06-15 10:08:00') as ph:   # headless, --fast, lockstep, --fresh
        ph.cmd('sleep 20000'); ph.cmd('shot /x.png 1 raw')

Every run is wrapped in a watchdog (wall-clock time and resident memory), because a runaway
allocation once pushed the machine's swap to 27 GB.

E1200_HLE is the e1200-hle checkout (default: beside this one, ../e1200-hle); E1200_TMP the
folder for run folders and captures (default: scratch/tmp/e1200-web in this checkout).
"""
import os, shutil, socket, subprocess, threading, time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HLE = os.environ.get('E1200_HLE', os.path.join(os.path.dirname(REPO), 'e1200-hle'))
FW = os.path.join(HLE, 'fw')
BIN = os.path.join(HLE, 'build', 'main', 'e1200')
CLA = os.path.join(FW, 'E1200XPLD1.cla')
TFI = os.path.join(FW, 'E1200XPLD1.tfi')
TMP = os.environ.get('E1200_TMP', os.path.join(REPO, 'scratch', 'tmp', 'e1200-web'))

# The flows' fixed moment: Friday 15 June 2012, 10:08:00 (the firmware was built in April 2012;
# E1200XPLD1 is a Polish-market build of that spring).
RTC = '2012-06-15 10:08:00'


def cla():
    return open(CLA, 'rb').read()


def tfi():
    return open(TFI, 'rb').read()


class Watchdog:
    """Kill a process that runs longer than `secs` or grows past `max_mb` resident."""

    def __init__(self, proc, secs=300, max_mb=2000):
        self.proc, self.secs, self.max_mb = proc, secs, max_mb
        self.reason = None
        self.t = threading.Thread(target=self.loop, daemon=True)
        self.t.start()

    def loop(self):
        t0 = time.time()
        while self.proc.poll() is None:
            if time.time() - t0 > self.secs:
                self.reason = 'timeout %d s' % self.secs
            else:
                try:
                    rss = int(subprocess.check_output(['ps', '-o', 'rss=', '-p', str(self.proc.pid)]).strip() or 0)
                except Exception:
                    rss = 0
                if rss > self.max_mb * 1024:
                    self.reason = 'rss %d MB > %d MB' % (rss // 1024, self.max_mb)
            if self.reason:
                self.proc.kill()
                return
            time.sleep(0.2)


class Phone:
    """e1200-hle headless and unpaced on a control socket: emulated time moves only while a
    command runs, so every capture is the same instruction for instruction."""

    def __init__(self, run_dir, rtc=RTC, fresh=True, extra=(), secs=300, log=None):
        self.run_dir, self.rtc, self.fresh, self.extra, self.secs = run_dir, rtc, fresh, list(extra), secs
        self.log = log or os.path.join(os.path.dirname(run_dir.rstrip('/')), os.path.basename(run_dir.rstrip('/')) + '.log')
        self.sock = os.path.join(TMP, 'sock', 'p%d-%d.sock' % (os.getpid(), id(self) % 100000))

    def __enter__(self):
        if not os.path.exists(BIN):
            raise SystemExit('e1200-hle is not built: %s (cmake -S . -B build/main -G Ninja && ninja -C build/main e1200)' % BIN)
        os.makedirs(os.path.dirname(self.sock), exist_ok=True)
        if self.fresh and os.path.exists(self.run_dir):
            shutil.rmtree(self.run_dir)
        os.makedirs(self.run_dir, exist_ok=True)
        args = [BIN, '--fw', FW, '--headless', '--fast', '--run', self.run_dir, '--control', self.sock]
        if self.fresh:
            args.append('--fresh')
        if self.rtc:
            args += ['--rtc', self.rtc]
        args += self.extra
        self.proc = subprocess.Popen(args, cwd=HLE, stdout=open(self.log, 'wb'), stderr=subprocess.STDOUT)
        self.wd = Watchdog(self.proc, self.secs)
        for _ in range(300):
            if os.path.exists(self.sock):
                try:
                    self.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                    self.s.connect(self.sock)
                    break
                except OSError:
                    pass
            if self.proc.poll() is not None:
                raise SystemExit('e1200-hle exited (%s); see %s' % (self.wd.reason or self.proc.returncode, self.log))
            time.sleep(0.02)
        else:
            raise SystemExit('e1200-hle did not open its socket; see ' + self.log)
        self.f = self.s.makefile('rw')
        return self

    def cmd(self, line):
        self.f.write(line + '\n')
        self.f.flush()
        r = self.f.readline().strip()
        if not r.startswith('ok'):
            if self.wd.reason:
                raise RuntimeError('e1200-hle killed by the watchdog (%s) at: %s' % (self.wd.reason, line))
            raise RuntimeError('e1200-hle: %s -> %s' % (line, r or '(no answer)'))
        return r[3:] if r.startswith('ok ') else ''

    def __exit__(self, *a):
        try:
            self.cmd('quit')
        except Exception:
            pass
        try:
            self.proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        try:
            os.unlink(self.sock)
        except OSError:
            pass
