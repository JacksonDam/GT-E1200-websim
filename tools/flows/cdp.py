"""A minimal Chrome DevTools Protocol client (standard library only), shared by the flow tools.

    with Chrome(url) as c:
        c.evaluate('return 1+1')
        c.mouse('mousePressed', 10, 20)
        c.screenshot('/tmp/x.png')
"""
import base64, json, os, shutil, signal, socket, struct, subprocess, tempfile, time, urllib.request

CHROME = os.environ.get('CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')


class WS:
    def __init__(self, url):
        _, rest = url.split('://', 1)
        hostport, path = rest.split('/', 1)
        host, port = hostport.split(':')
        self.s = socket.create_connection((host, int(port)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(('GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\n'
                        'Connection: Upgrade\r\nSec-WebSocket-Key: %s\r\n'
                        'Sec-WebSocket-Version: 13\r\n\r\n' % (path, hostport, key)).encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.s.recv(4096)
        self.buf = buf.split(b'\r\n\r\n', 1)[1]
        self.id = 0

    def send(self, method, **params):
        self.id += 1
        payload = json.dumps({'id': self.id, 'method': method, 'params': params}).encode()
        hdr = b'\x81'
        n = len(payload)
        mask = os.urandom(4)
        if n < 126:
            hdr += bytes([0x80 | n])
        elif n < 65536:
            hdr += bytes([0x80 | 126]) + struct.pack('>H', n)
        else:
            hdr += bytes([0x80 | 127]) + struct.pack('>Q', n)
        self.s.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
        return self.id

    def _read(self, n):
        while len(self.buf) < n:
            self.buf += self.s.recv(65536)
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv(self):
        b1, b2 = self._read(2)
        n = b2 & 0x7f
        if n == 126:
            n = struct.unpack('>H', self._read(2))[0]
        elif n == 127:
            n = struct.unpack('>Q', self._read(8))[0]
        return json.loads(self._read(n))

    def call(self, method, **params):
        if getattr(self, 'reader', None):
            return self.reader.call(self, method, **params)
        i = self.send(method, **params)
        while True:
            m = self.recv()
            if m.get('id') == i:
                return m


class Reader:
    """Reads the socket on a thread: replies go to their caller, events to `on_event`."""

    def __init__(self, ws, on_event):
        import threading
        self.ws, self.on_event = ws, on_event
        self.lock = threading.Lock()
        self.send_lock = threading.Lock()
        self.waiting = {}
        self.cond = threading.Condition(self.lock)
        self.t = threading.Thread(target=self.loop, daemon=True)
        self.t.start()

    def loop(self):
        while True:
            try:
                m = self.ws.recv()
            except Exception:
                return
            if 'id' in m:
                with self.cond:
                    self.waiting[m['id']] = m
                    self.cond.notify_all()
            else:
                try:
                    self.on_event(m)
                except Exception:
                    pass

    def call(self, ws, method, **params):
        with self.send_lock:
            i = ws.send(method, **params)
        with self.cond:
            while i not in self.waiting:
                self.cond.wait(30)
            return self.waiting.pop(i)


class Chrome:
    """Headless Chrome on one page, 320x480, driven over CDP."""

    def __init__(self, url, port=None, width=320, height=480):
        # a free debugging port unless one is given: several checkouts drive Chrome at once
        if port is None:
            s = socket.socket()
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
            s.close()
        self.url, self.port, self.width, self.height = url, port, width, height

    def __enter__(self):
        # a throwaway profile, in the checkout's scratch/ unless FLOWS_CHROME_TMP says otherwise
        tmp_root = os.environ.get('FLOWS_CHROME_TMP', os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'scratch', 'tmp'))
        os.makedirs(tmp_root, exist_ok=True)
        self.profile = tempfile.mkdtemp(prefix='flows-chrome-', dir=tmp_root if os.path.isdir(tmp_root) else None)
        self.proc = subprocess.Popen(
            # --enable-unsafe-swiftshader: WebGL on the CPU (SwiftShader) with the GPU off; without it
            # WebGL is unavailable
            [CHROME, '--headless', '--disable-gpu', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio',
             '--remote-debugging-port=%d' % self.port, '--user-data-dir=%s' % self.profile,
             '--window-size=%d,%d' % (self.width, self.height), '--force-device-scale-factor=1',
             self.url],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        ws_url = None
        for _ in range(120):
            try:
                tabs = json.load(urllib.request.urlopen('http://127.0.0.1:%d/json' % self.port))
                page = [t for t in tabs if t['type'] == 'page']
                if page:
                    ws_url = page[0]['webSocketDebuggerUrl']
                    break
            except Exception:
                pass
            time.sleep(0.25)
        if not ws_url:
            self.__exit__(None, None, None)
            raise SystemExit('chrome: no debug target')
        self.ws = WS(ws_url)
        self.frames = None
        self.ws.reader = Reader(self.ws, self._event)
        self.ws.call('Runtime.enable')
        self.ws.call('Page.enable')
        self.ws.call('Emulation.setDeviceMetricsOverride', width=self.width, height=self.height,
                     deviceScaleFactor=1, mobile=False)
        return self

    def __exit__(self, *a):
        try:
            os.killpg(self.proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        self.proc.wait()
        shutil.rmtree(self.profile, ignore_errors=True)

    def evaluate(self, body):
        r = self.ws.call('Runtime.evaluate', expression='(function(){%s})()' % body,
                         returnByValue=True, awaitPromise=True)
        res = r.get('result', {})
        if 'exceptionDetails' in res:
            raise RuntimeError('page: ' + json.dumps(res['exceptionDetails'])[:400])
        return res.get('result', {}).get('value')

    def mouse(self, kind, x, y, buttons=1):
        if kind in ('mousePressed', 'mouseReleased'):
            self.ws.call('Input.dispatchMouseEvent', type=kind, x=x, y=y, button='left',
                         buttons=buttons if kind == 'mousePressed' else 0, clickCount=1)
        else:
            self.ws.call('Input.dispatchMouseEvent', type=kind, x=x, y=y, button='left' if buttons else 'none',
                         buttons=buttons)

    def _event(self, m):
        if m.get('method') == 'Page.screencastFrame' and self.frames is not None:
            p = m['params']
            self.frames.append((time.monotonic(), p['metadata'].get('timestamp'), p['data']))
            with self.ws.reader.send_lock:
                self.ws.send('Page.screencastFrameAck', sessionId=p['sessionId'])

    def frames_start(self):
        """Collect every frame Chrome paints until frames_stop()."""
        self.frames = []
        self.ws.call('Page.startScreencast', format='png', everyNthFrame=1, maxWidth=self.width, maxHeight=self.height)

    def frames_stop(self, out_raw, later=False):
        """Write the frames as raw 320x480 RGB to out_raw, with "<index> <ns since first>" lines in out_raw.txt.
        With `later`, keep them until write_frames(): decoding a second of PNG frames takes long
        enough to put the flow's next shot well behind the phone's."""
        self.ws.call('Page.stopScreencast')
        frames, self.frames = self.frames or [], None
        if later:
            self.pending = getattr(self, 'pending', []) + [(out_raw, frames)]
            return len(frames)
        return self._write_frames(out_raw, frames)

    def write_frames(self):
        for out_raw, frames in getattr(self, 'pending', []):
            self._write_frames(out_raw, frames)
        self.pending = []

    def _write_frames(self, out_raw, frames):
        import io
        from PIL import Image
        if not frames:
            return 0
        t0 = frames[0][0]
        with open(out_raw, 'wb') as f, open(out_raw + '.txt', 'w') as idx:
            for i, (mono, ts, data) in enumerate(frames):
                im = Image.open(io.BytesIO(base64.b64decode(data))).convert('RGB')
                if im.size != (self.width, self.height):
                    im = im.crop((0, 0, self.width, self.height))
                f.write(im.tobytes())
                idx.write('%d %d\n' % (i, int((mono - t0) * 1e9)))
        return len(frames)

    def screenshot(self, path, x=0, y=0, w=320, h=480):
        r = self.ws.call('Page.captureScreenshot', format='png',
                         clip={'x': x, 'y': y, 'width': w, 'height': h, 'scale': 1})
        data = base64.b64decode(r['result']['data'])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(data)
