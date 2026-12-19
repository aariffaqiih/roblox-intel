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

from .util import iso, utcnow

USER_AGENT = "roblox-intel/0.1 (+https://github.com/aariffaqiih/roblox-intel; riset pasar, data publik)"
RETRY_STATUS = {429, 500, 502, 503, 504}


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
    def __init__(self, timeout=30, retries=4, min_interval=0.2, max_parallel=4):
        self.timeout = timeout
        self.retries = retries
        self.min_interval = min_interval
        self._sem = threading.Semaphore(max_parallel)
        self._lock = threading.Lock()
        self._last = 0.0
        self.calls = 0
        self.failures = 0
        self.retried = 0

    def _pace(self):
        with self._lock:
            wait = self._last + self.min_interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()

    def _sleep_backoff(self, attempt, retry_after=None):
        delay = None
        if retry_after:
            try:
                delay = float(retry_after)
            except ValueError:
                delay = None
        if delay is None:
            delay = min(60.0, 2.0 ** attempt) + random.random()
        time.sleep(min(delay, 90.0))

    def get(self, url, headers=None):
        attempt = 0
        while True:
            attempt += 1
            self._pace()
            req_headers = {
                "User-Agent": USER_AGENT,
                "Accept": "application/json, text/html;q=0.9, */*;q=0.5",
                "Accept-Encoding": "gzip",
            }
            if headers:
                req_headers.update(headers)
            req = urllib.request.Request(url, headers=req_headers)
            try:
                with self._sem:
                    self.calls += 1
                    with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                        body = resp.read()
                        status = resp.status
                        resp_headers = {k: v for k, v in resp.headers.items()}
                if resp_headers.get("Content-Encoding", "").lower() == "gzip":
                    body = gzip.decompress(body)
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
                    self._sleep_backoff(attempt, retry_after)
                    continue
                self.failures += 1
                raise HttpError(f"HTTP {status} untuk {url}", status=status, url=url) from exc
            except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException) as exc:
                if attempt <= self.retries:
                    self.retried += 1
                    self._sleep_backoff(attempt)
                    continue
                self.failures += 1
                raise HttpError(f"{type(exc).__name__} untuk {url}: {exc}", url=url) from exc

    def stats(self):
        return {"calls": self.calls, "failures": self.failures, "retries": self.retried}
