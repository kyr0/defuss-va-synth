# The free LT-8000 firmware

`jp8000-free.bin` is a complete 512 KiB flash image for the original vendor LT-8000 board that this package emulates. It is the C of [jp8000-firmware-oss](https://github.com/kyr0/jp8000-firmware-oss), linked without the original image, with that project's own presets, demo songs, LCD texts, tables and DSP microcode.

VERIFIED: comparing every 16-byte window with the v1.05 ROM (at least 8 bytes not 00 or ff, at least 4 distinct values) at any address finds 12,208 such bytes in 618 shared runs; the image before the clean-room kernel had 13,431 in 652. The report jp8000-firmware-oss wrote with this build (`free/shared.py`, by the same windows) attributes each of the 12,345 shared bytes it counts: compiled C that recurs, such as register saves and calls (6,557), other compiled C of its port (869), data computed from formulas or spelled out (3,057), declared fact tables (1,607), the kernel rewritten in its clean room from a specification (168), and the vectors and jump slots (87). It reports no hand-written assembly outside the clean room and no undeclared data.

| | |
|---|---|
| Source | jp8000-firmware-oss at commit [`c817f4791c73`](https://github.com/kyr0/jp8000-firmware-oss/commit/c817f4791c7379287af56e2a37f10995033c98ab), built with `make free` on 2026-12-07 |
| SHA-256 | `2bdf65492e88b00cc9b60158ca965946b8e341369d743b9753eb0b41a5ca5d97` |
| License | GPL-3.0-or-later; the source is the repository above at that commit |

`src/device.ts` lists this hash, so the image boots as the LT-8000 like the original vendor release (`describeFirmware()` reports the variant `OSS LT-8000 free`). `tests/firmware.test.ts` checks the hash and renders a note with it.

To update it, build `make free` in jp8000-firmware-oss, copy `build/free/lt8000-free.bin` here as `jp8000-free.bin`, update the hash in this page, in `src/device.ts` and in the README's firmware table, and run `make best-of`, which measures the demo's best-of takes on the new image.
