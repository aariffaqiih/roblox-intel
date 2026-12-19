"""Klien HTTP kecil berbasis pustaka standar: timeout, retry, jeda antarpermintaan."""

import gzip
import hashlib
import http.client
import json
import random
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

from .config import DEFAULT_PACE_S, PACE
from .util import iso, utcnow

USER_AGENT = "roblox-intel/0.1 (+https://github.com/aariffaqiih/roblox-intel; riset pasar, data publik)"
RETRY_STATUS = {429, 500, 502, 503, 504}


GZIP_MAGIC = b"\x1f\x8b"


def decode_body(raw, content_encoding=""):
    """Buka kompresi gzip. Nama header bisa huruf kecil (mis. dari proxy Envoy),
    jadi selain membaca header, cek juga 2 byte awal khas gzip."""
    if "gzip" in (content_encoding or "").lower() or raw[:2] == GZIP_MAGIC:
        return gzip.decompress(raw)
    return raw


class HttpError(Exception):
    def __init__(self, message, status=None, url=None):
        super().__init__(message)
        self.status = status
        self.url = url


@dataclass
class Response:
    url: str
    status: int
    body: bytes
    fetched_at: str
    sha256: str
    headers: dict = field(default_factory=dict)

    def text(self):
        return self.body.decode("utf-8", errors="replace")

    def json(self):
        return json.loads(self.body.decode("utf-8"))


class Client:
    def __init__(self, timeout=30, retries=5, min_interval=DEFAULT_PACE_S, max_parallel=4, pace=None):
        self.timeout = timeout
        self.retries = retries
        self.min_interval = min_interval
        self.pace = PACE if pace is None else pace
        self._sem = threading.Semaphore(max_parallel)
        self._lock = threading.Lock()
        self._locks = {}
        self._lasts = {}
        self.calls = 0
        self.failures = 0
        self.retried = 0
        self.throttled = 0

    def _pace_key(self, url):
        for prefix, interval in self.pace:
            if url.startswith(prefix):
                return prefix, interval
        return "*", self.min_interval

    def _pace(self, url):
        """Jeda minimal per awalan URL, supaya host yang ketat tidak membalas 429."""
        key, interval = self._pace_key(url)
        with self._lock:
            lock = self._locks.setdefault(key, threading.Lock())
        with lock:
            wait = self._lasts.get(key, 0.0) + interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self._lasts[key] = time.monotonic()

    def _hold(self, url, seconds):
        """Setelah 429, tunda semua permintaan berikutnya ke host yang sama."""
        key, _ = self._pace_key(url)
        with self._lock:
            self._lasts[key] = max(self._lasts.get(key, 0.0), time.monotonic() + seconds)

    def _backoff_delay(self, attempt, retry_after=None):
        delay = None
        if retry_after:
            try:
                delay = float(retry_after)
            except ValueError:
                delay = None
        if delay is None:
            delay = min(60.0, 3.0 * 2.0 ** (attempt - 1)) + random.random()
        return min(delay, 90.0)

    def get(self, url, headers=None):
        attempt = 0
        while True:
            attempt += 1
            self._pace(url)
            req_headers = {
                "User-Agent": USER_AGENT,
                "Accept": "application/json, text/html;q=0.9, */*;q=0.5",
                "Accept-Encoding": "gzip",
                "Accept-Language": "en-US,en;q=0.9",
            }
            if headers:
                req_headers.update(headers)
            req = urllib.request.Request(url, headers=req_headers)
            try:
                with self._sem:
                    self.calls += 1
                    with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                        raw = resp.read()
                        status = resp.status
                        encoding = resp.headers.get("Content-Encoding") or ""
                        resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                body = decode_body(raw, encoding)
                return Response(
                    url=url,
                    status=status,
                    body=body,
                    fetched_at=iso(utcnow()),
                    sha256=hashlib.sha256(body).hexdigest(),
                    headers=resp_headers,
                )
            except urllib.error.HTTPError as exc:
                status = exc.code
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                if status in RETRY_STATUS and attempt <= self.retries:
                    self.retried += 1
                    delay = self._backoff_delay(attempt, retry_after)
                    if status == 429:
                        self.throttled += 1
                        self._hold(url, delay)
                    time.sleep(delay)
                    continue
                self.failures += 1
                raise HttpError(f"HTTP {status} untuk {url}", status=status, url=url) from exc
            except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException) as exc:
                if attempt <= self.retries:
                    self.retried += 1
                    time.sleep(self._backoff_delay(attempt))
                    continue
                self.failures += 1
                raise HttpError(f"{type(exc).__name__} untuk {url}: {exc}", url=url) from exc

    def stats(self):
        return {"calls": self.calls, "failures": self.failures, "retries": self.retried, "throttled_429": self.throttled}
