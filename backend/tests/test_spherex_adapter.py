"""Unit tests for SPHEREx adapter helpers (no live network required)."""

from __future__ import annotations

import numpy as np
from types import SimpleNamespace
import pytest
import threading
from concurrent.futures import ThreadPoolExecutor
from app.adapters import spherex

from app.adapters.spherex import (
    FLAG_BITS,
    PIXEL_SCALE_ARCSEC,
    build_cutout_url,
    summarize_flags,
    _detector_from_bandpass,
    SpherexAdapter,
    SpherexObservation,
)


def test_pixel_scale_matches_verified_docs():
    assert PIXEL_SCALE_ARCSEC == 6.15


def test_build_cutout_url():
    url = build_cutout_url(
        "https://irsa.ipac.caltech.edu/ibe/data/spherex/dr1/level2/x.fits",
        133.79512917,
        -7.24514722,
        0.05,
    )
    assert url.startswith("https://irsa.ipac.caltech.edu/ibe/data/spherex/dr1/level2/x.fits?")
    assert "center=133.79512917%2C-7.24514722d" in url or "center=133.79512917,-7.24514722d" in url
    assert "size=0.05" in url


def test_detector_from_bandpass():
    assert _detector_from_bandpass("SPHEREx-D1") == 1
    assert _detector_from_bandpass("SPHEREx-D6") == 6


def test_summarize_flags_counts_bits():
    flags = np.zeros((4, 4), dtype=np.uint32)
    flags[0, 0] = 1 << FLAG_BITS["TRANSIENT"]
    flags[1, 1] = (1 << FLAG_BITS["OVERFLOW"]) | (1 << FLAG_BITS["HALO"])
    summary = summarize_flags(flags)
    assert summary["TRANSIENT"] == 1
    assert summary["OVERFLOW"] == 1
    assert summary["HALO"] == 1
    assert summary["total_pixels"] == 16
    assert summary["any_flagged"] == 2


def test_full_detector_download_has_longer_timeout(tmp_path, monkeypatch):
    adapter = SpherexAdapter(cache_dir=tmp_path, timeout=30)
    observation = SpherexObservation(
        obs_id="test", bandpass="SPHEREx-D1", detector=1, mjd=60000,
        access_url="https://irsa.ipac.caltech.edu/ibe/data/spherex/test.fits",
        cutout_url="", collection="spherex_dr1",
    )
    calls = []
    monkeypatch.setattr(adapter, "_download", lambda url, path, **kw: calls.append(kw))
    monkeypatch.setattr(adapter, "parse_cutout_fits", lambda *args, **kw: "detector")
    assert adapter.fetch_full_frame(observation) == "detector"
    assert calls == [{"timeout": 600.0}]


def test_timed_out_download_resumes_partial_file(tmp_path, monkeypatch):
    destination = tmp_path / "detector.fits"
    commands = []

    def fake_curl(args, **kwargs):
        commands.append(args)
        part = destination.with_suffix(".fits.part")
        if len(commands) == 1:
            part.write_bytes(b"x" * 2048)
            return SimpleNamespace(returncode=28, stderr=b"timed out")
        with part.open("ab") as stream:
            stream.write(b"y" * 2048)
        return SimpleNamespace(returncode=0, stderr=b"")

    monkeypatch.setattr(spherex.subprocess, "run", fake_curl)
    with pytest.raises(spherex.SpherexAdapterError):
        spherex._curl_download("https://example.org/detector.fits", destination)
    assert destination.with_suffix(".fits.part").stat().st_size == 2048
    spherex._curl_download("https://example.org/detector.fits", destination)
    assert commands[1][-5:-3] == ["-C", "-"]
    assert destination.stat().st_size == 4096


def test_sia_queries_overlap_and_keep_chronological_order(tmp_path, monkeypatch):
    adapter = SpherexAdapter(
        cache_dir=tmp_path, collections=("spherex_dr1", "spherex_qr3")
    )
    # Both requests must begin before either finishes.
    barrier = threading.Barrier(2, timeout=2)
    from app import cache
    monkeypatch.setattr(cache, "cache_root", lambda: tmp_path)

    def fake_sia(url, **kwargs):
        barrier.wait()
        collection = "spherex_dr1" if "spherex_dr1" in url else "spherex_qr3"
        mjd = 60002 if collection == "spherex_dr1" else 60001
        return (
            "energy_bandpassname,access_url,t_min,obs_id\n"
            f"SPHEREx-D1,https://irsa.ipac.caltech.edu/ibe/data/{collection}.fits,{mjd},{collection}\n"
        ).encode()

    monkeypatch.setattr(spherex, "_curl_get_bytes", fake_sia)
    observations = adapter.find_observations(12, 30, bandpasses=("SPHEREx-D1",))
    assert [o.mjd for o in observations] == [60001, 60002]


def test_concurrent_full_frame_requests_share_one_download(tmp_path, monkeypatch):
    adapter = SpherexAdapter(cache_dir=tmp_path)
    observation = SpherexObservation(
        obs_id="shared", bandpass="SPHEREx-D1", detector=1, mjd=60000,
        access_url="https://irsa.ipac.caltech.edu/ibe/data/spherex/shared.fits",
        cutout_url="", collection="spherex_dr1",
    )
    started = threading.Event()
    release = threading.Event()
    calls = []

    def fake_download(url, path, **kwargs):
        calls.append(url)
        started.set()
        assert release.wait(timeout=5)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"test")

    monkeypatch.setattr(adapter, "_download", fake_download)
    monkeypatch.setattr(adapter, "parse_cutout_fits", lambda *a, **k: "ready")
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(adapter.fetch_full_frame, observation)
        assert started.wait(timeout=5)
        second = pool.submit(adapter.fetch_full_frame, observation)
        release.set()
        assert first.result(timeout=5) == second.result(timeout=5) == "ready"
    assert len(calls) == 1
