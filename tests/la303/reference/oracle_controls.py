# SPDX-License-Identifier: GPL-3.0-only
"""Reproduce the LA-303 original and zero-ROM controls on the stock native board.

From the checkout root, with Python and a C++17 compiler installed:
    python3 tests/la303/reference/oracle_controls.py --original ~/Downloads/tb303.zip
"""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from local_mask import read_original
from source import HERE, PROJECT


FIXTURES = ("controller-fixture.json", "time-workflows-fixture.json", "primary-pins-fixture.json")


def fixture_hashes():
    return {name: hashlib.sha256((HERE / name).read_bytes()).hexdigest() for name in FIXTURES}


def observe(work, name, image, description):
    chip = work / f"{name}.bin"
    receipt = work / f"{name}.json"
    chip.write_bytes(image)
    # Passing only --candidate makes the stock runner use the measured fixtures for both controls.
    subprocess.run([sys.executable, HERE / "controller.py", "--candidate", chip, "--report", receipt],
                   check=True, stdout=subprocess.DEVNULL)
    result = json.loads(receipt.read_bytes())
    digest = hashlib.sha256(image).hexdigest()
    if result["golden"] != "captured original" or result["candidateSha256"] != digest:
        raise ValueError(f"{name} control used an unexpected reference or image")
    fast = result["highRate"]
    time = result["timeWorkflows"]
    recording = time["recordingPins384k"]
    primary = result["primaryPins384k"]
    return {
        "input": description,
        "programSha256": digest,
        "scenarios": result["totals"]["scenarios"],
        "strictPass": result["totals"]["pass"],
        "highRateCases": fast["scenarios"],
        "highRateValueMatches": fast["matchedEventValues"],
        "highRateTimingMatches": fast["matchedEventTiming"],
        "highRatePulseWidthMatches": fast["matchedPulseWidths"],
        "timeWorkflowPass": time["passed"],
        "timeWorkflowCases": time["scenarios"],
        "recording384kCases": recording["scenarios"],
        "recording384kValueMatches": recording["matchedEventValues"],
        "recording384kTimingMatches": recording["matchedEventTiming"],
        "primaryPins384kCases": primary["scenarios"],
        "primaryPins384kValueMatches": primary["matchedEventValues"],
        "primaryPins384kTimingMatches": primary["matchedEventTiming"],
        "primaryPins384kActiveReferenceCases": primary["activeReferenceCases"],
        "primaryPins384kActiveValueMatches": primary["activeValueMatchedCases"],
    }


def reproduce(original):
    hashes = fixture_hashes()
    with tempfile.TemporaryDirectory() as scratch:
        work = Path(scratch)
        positive = observe(work, "positive", original,
                           "Original D650C-133 running against its captured external and internal observations")
        negative = observe(work, "negative", bytes(len(original)),
                           f"{len(original)} zero bytes executing on the unmodified board")
    if hashes != fixture_hashes():
        raise ValueError("Reference fixtures changed during the two control runs")
    return {
        "schema": 1,
        "fixtureSha256": hashes["controller-fixture.json"],
        "positive": positive,
        "negative": negative,
        "timeFixtureSha256": hashes["time-workflows-fixture.json"],
        "primaryPinsFixtureSha256": hashes["primary-pins-fixture.json"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--original", required=True, type=Path, help="Local D650C-133 raw ROM or ZIP")
    parser.add_argument("--report", type=Path, default=PROJECT / "evidence/la303-oracle-controls.json")
    args = parser.parse_args()
    destination = args.report
    inputs = [args.original, *(HERE / name for name in FIXTURES)]
    if destination.resolve() in (p.resolve() for p in inputs):
        parser.error("Choose a report path separate from the ROM and fixtures")
    try:
        report = reproduce(read_original(args.original))
        payload = (json.dumps(report, indent=2) + "\n").encode("utf-8")
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=destination.parent) as staging:
            output = Path(staging) / "report.json"
            output.write_bytes(payload)
            output.replace(destination)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")
    print(f"{hashlib.sha256(payload).hexdigest()}  {destination}")


if __name__ == "__main__":
    main()
