"""Low-latency Windows WASAPI loopback audio bridge over local USB HTTP stream.

Captures system playback audio on Windows without requiring any virtual audio
driver (via pyaudiowpatch WASAPI loopback) and streams raw 16-bit little-endian
PCM frames to connected local clients (e.g., Redmi 9A native AudioTrack over
USB adb reverse -> Bluetooth A2DP headphones).
"""
from __future__ import annotations

import array
import ctypes
import logging
import queue
import threading
import time
import uuid
from ctypes import POINTER, Structure, WINFUNCTYPE, byref, c_int, c_long, c_ubyte, c_uint32, c_ulong, c_ushort, c_void_p
from typing import Iterator

log = logging.getLogger('desktop_hub.audio')

try:
    import pyaudiowpatch as pyaudio
except Exception:  # pragma: no cover - optional on non-Windows/test envs
    pyaudio = None


class _GUID(Structure):
    _fields_ = [
        ('Data1', c_uint32),
        ('Data2', c_ushort),
        ('Data3', c_ushort),
        ('Data4', c_ubyte * 8),
    ]

    @classmethod
    def from_str(cls, s: str) -> '_GUID':
        return cls.from_buffer_copy(uuid.UUID(s).bytes_le)


_CLSID_MM_DEVICE_ENUMERATOR = _GUID.from_str('BCDE0395-E52F-467C-8E3D-C4579291692E')
_IID_IMM_DEVICE_ENUMERATOR = _GUID.from_str('A95664D2-9614-4F35-A746-DE8DB63617E6')
_IID_IAUDIO_ENDPOINT_VOLUME = _GUID.from_str('5CDF2C82-841E-4546-9722-0CF74078229A')


def _com_call(ptr: c_void_p, vtable_idx: int, restype, argtypes, *args):
    vtable = ctypes.cast(ptr, POINTER(POINTER(c_void_p)))[0]
    fn = WINFUNCTYPE(restype, c_void_p, *argtypes)(vtable[vtable_idx])
    return fn(ptr, *args)


def query_system_muted() -> bool:
    """Return True if the Windows default playback endpoint is muted (🔇)."""
    if not hasattr(ctypes, 'windll'):
        return False
    ole32 = ctypes.windll.ole32
    co_inited = ole32.CoInitializeEx(None, 0) in (0, 1)  # S_OK or S_FALSE
    enum_ptr = c_void_p()
    dev_ptr = c_void_p()
    vol_ptr = c_void_p()
    try:
        hr = ole32.CoCreateInstance(
            byref(_CLSID_MM_DEVICE_ENUMERATOR),
            None,
            23,
            byref(_IID_IMM_DEVICE_ENUMERATOR),
            byref(enum_ptr),
        )
        if hr != 0 or not enum_ptr.value:
            return False
        hr = _com_call(enum_ptr, 4, c_long, [c_int, c_int, POINTER(c_void_p)], 0, 0, byref(dev_ptr))
        if hr != 0 or not dev_ptr.value:
            return False
        hr = _com_call(
            dev_ptr,
            3,
            c_long,
            [POINTER(_GUID), c_uint32, c_void_p, POINTER(c_void_p)],
            byref(_IID_IAUDIO_ENDPOINT_VOLUME),
            23,
            None,
            byref(vol_ptr),
        )
        if hr != 0 or not vol_ptr.value:
            return False
        muted = c_int(0)
        hr = _com_call(vol_ptr, 15, c_long, [POINTER(c_int)], byref(muted))
        return hr == 0 and bool(muted.value)
    except Exception:
        return False
    finally:
        for p in (vol_ptr, dev_ptr, enum_ptr):
            if p and p.value:
                try:
                    _com_call(p, 2, c_ulong, [])
                except Exception:
                    pass
        if co_inited:
            try:
                ole32.CoUninitialize()
            except Exception:
                pass


def _to_stereo_int16(raw: bytes, src_channels: int) -> bytes:
    """Normalize arbitrary WASAPI channel count to 2-channel 16-bit PCM."""
    if src_channels == 2 or not raw:
        return raw
    samples = array.array('h')
    samples.frombytes(raw)
    if src_channels == 1:
        out = array.array('h', [0] * (len(samples) * 2))
        out[0::2] = samples
        out[1::2] = samples
        return out.tobytes()
    # Multi-channel (e.g., 5.1/7.1): keep front-left / front-right pair
    frames = len(samples) // src_channels
    out = array.array('h', [0] * (frames * 2))
    out[0::2] = samples[0 : frames * src_channels : src_channels]
    out[1::2] = samples[1 : frames * src_channels : src_channels]
    return out.tobytes()


class AudioBridge:
    """On-demand shared WASAPI loopback broadcaster for local USB audio clients."""

    def __init__(self, chunk_ms: int = 20):
        self.chunk_ms = max(10, min(50, int(chunk_ms)))
        self._lock = threading.Lock()
        self._clients: set[queue.Queue[bytes]] = set()
        self._pa = None
        self._stream = None
        self._rate = 48000
        self._src_channels = 2
        self._channels = 2
        self._device_name = ''
        self._error = ''
        self._started_at = 0.0
        self._muted = False
        self._muted_checked_at = 0.0

    def is_muted(self, force: bool = False) -> bool:
        now = time.monotonic()
        if force or now - self._muted_checked_at >= 0.25:
            self._muted = query_system_muted()
            self._muted_checked_at = now
        return self._muted

    def is_supported(self) -> bool:
        return pyaudio is not None

    def probe_device(self) -> dict:
        """Inspect default Windows WASAPI loopback device without holding it open."""
        if pyaudio is None:
            return {'supported': False, 'error': '未安装 pyaudiowpatch'}
        pa = None
        try:
            pa = pyaudio.PyAudio()
            dev = pa.get_default_wasapi_loopback()
            return {
                'supported': True,
                'device': str(dev.get('name', '')),
                'rate': int(dev.get('defaultSampleRate', 48000)),
                'channels': min(2, max(1, int(dev.get('maxInputChannels', 2)))),
                'error': '',
            }
        except Exception as exc:
            return {'supported': False, 'device': '', 'rate': 48000, 'channels': 2, 'error': str(exc)}
        finally:
            if pa is not None:
                try:
                    pa.terminate()
                except Exception:
                    pass

    def status(self) -> dict:
        muted = self.is_muted(force=True)
        with self._lock:
            return {
                'supported': self.is_supported(),
                'streaming': self._stream is not None,
                'muted': muted,
                'clients': len(self._clients),
                'device': self._device_name,
                'rate': self._rate,
                'channels': self._channels,
                'error': self._error,
            }

    def _on_audio(self, in_data, frame_count, time_info, status_flags):
        if self.is_muted():
            return (None, pyaudio.paContinue)
        pcm = _to_stereo_int16(in_data, self._src_channels) if self._src_channels != self._channels else in_data
        with self._lock:
            clients = list(self._clients)
        for q in clients:
            if q.full():
                try:
                    q.get_nowait()  # drop oldest chunk to keep latency bounded
                except queue.Empty:
                    pass
            try:
                q.put_nowait(pcm)
            except queue.Full:
                pass
        return (None, pyaudio.paContinue)

    def _ensure_started_locked(self) -> None:
        if self._stream is not None:
            try:
                if self._stream.is_active():
                    return
            except Exception:
                pass
            log.warning('WASAPI loopback stream became inactive, reopening...')
            self._stop_locked()
        if pyaudio is None:
            self._error = '未安装 pyaudiowpatch'
            raise RuntimeError(self._error)

        pa = pyaudio.PyAudio()
        try:
            dev = pa.get_default_wasapi_loopback()
            rate = int(dev.get('defaultSampleRate', 48000))
            src_ch = max(1, int(dev.get('maxInputChannels', 2)))
            out_ch = 2 if src_ch >= 2 else 1
            frames_per_buf = max(240, int(rate * 10 / 1000))  # 10ms low-jitter WASAPI callback period

            self._rate = rate
            self._src_channels = src_ch
            self._channels = out_ch
            self._device_name = str(dev.get('name', 'Windows Audio'))
            self._error = ''

            stream = pa.open(
                format=pyaudio.paInt16,
                channels=src_ch,
                rate=rate,
                input=True,
                input_device_index=int(dev['index']),
                frames_per_buffer=frames_per_buf,
                stream_callback=self._on_audio,
            )
            stream.start_stream()
            self._pa = pa
            self._stream = stream
            self._started_at = time.monotonic()
            log.info(
                'WASAPI loopback started: %s (%d Hz, %d->%d ch, %d frames)',
                self._device_name,
                rate,
                src_ch,
                out_ch,
                frames_per_buf,
            )
        except Exception as exc:
            self._error = str(exc)
            try:
                pa.terminate()
            except Exception:
                pass
            raise

    def _stop_locked(self) -> None:
        stream = self._stream
        pa = self._pa
        self._stream = None
        self._pa = None
        if stream is not None:
            try:
                stream.stop_stream()
            except Exception:
                pass
            try:
                stream.close()
            except Exception:
                pass
        if pa is not None:
            try:
                pa.terminate()
            except Exception:
                pass
        if stream is not None:
            log.info('WASAPI loopback stopped (no active clients)')

    def subscribe(self) -> tuple[queue.Queue[bytes], dict]:
        """Register a new streaming client and start WASAPI capture if needed."""
        q: queue.Queue[bytes] = queue.Queue(maxsize=10)
        with self._lock:
            self._clients.add(q)
            try:
                self._ensure_started_locked()
            except Exception:
                self._clients.discard(q)
                raise
            meta = {
                'rate': self._rate,
                'channels': self._channels,
                'bits': 16,
                'device': self._device_name,
            }
        return q, meta

    def unsubscribe(self, q: queue.Queue[bytes]) -> None:
        with self._lock:
            self._clients.discard(q)
            if not self._clients:
                self._stop_locked()

    def iter_pcm(self, q: queue.Queue[bytes], rate: int, channels: int) -> Iterator[bytes]:
        """Yield raw 16-bit PCM chunks with silent keepalives during Windows silence."""
        silence = bytes(max(256, int(rate * self.chunk_ms / 1000)) * channels * 2)
        try:
            while True:
                try:
                    chunk = q.get(timeout=0.06)
                    if chunk:
                        yield chunk
                except queue.Empty:
                    # WASAPI loopback pauses callbacks when Windows plays silence;
                    # feed quiet frames to keep TCP & Android AudioTrack warm.
                    yield silence
        finally:
            self.unsubscribe(q)

    def shutdown(self) -> None:
        with self._lock:
            self._clients.clear()
            self._stop_locked()


bridge = AudioBridge()
