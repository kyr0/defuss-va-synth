# The free JL8000 firmware

`jp8000-free.bin` is a complete 512 KiB flash image for the original vendor JL8000 board that this package emulates. It is the C of [jp8000-firmware-oss](https://github.com/kyr0/jp8000-firmware-oss), linked without the original image, with that project's own presets, demo songs, LCD texts, tables and DSP microcode.

VERIFIED: this image differs from the previous bundled one (`2bdf6549…`, commit `c817f479`) only in its two LCD name fields, 10 bytes where `LT-8000` became `JL8000 `. The sound is the same: `make best-of` gave all 47 takes (45 patterns, 2 songs) the same events and gains on both images. A comparison of 16-byte windows with the v1.05 ROM at any address also gives both images the same result. On the previous image, comparing every 16-byte window with the v1.05 ROM (at least 8 bytes not 00 or ff, at least 4 distinct values) at any address found 12,208 such bytes in 618 shared runs; the image before the clean-room kernel had 13,431 in 652. The report jp8000-firmware-oss gives for this build (`free/shared.py`, by the same windows, in its README at the commit below) attributes each of the 12,345 shared bytes it counts: compiled C that recurs, such as register saves and calls (6,557), other compiled C of its port (869), data computed from formulas or spelled out (3,057), declared fact tables (1,607), the kernel rewritten in its clean room from a specification (168), and the vectors and jump slots (87). It reports no hand-written assembly outside the clean room and no undeclared data.

| | |
|---|---|
| Source | jp8000-firmware-oss at commit [`6798215978d8`](https://github.com/kyr0/jp8000-firmware-oss/commit/6798215978d88dcf24c340d92b1ceb97d2c12852), built with `make free` on 2026-12-09 |
| SHA-256 | `b24e3e3c7e38c814ce9a2114e2f5564233fe838e6963791b5a8b9697ad3b7a26` |
| License | GPL-3.0-or-later; the source is the repository above at that commit |

`src/device.ts` lists this hash, so the image boots as the JL8000 like the original vendor release (`describeFirmware()` reports the variant `OSS JL8000 free`). `tests/firmware.test.ts` checks the hash and renders a note with it.

To update it, build `make free` in jp8000-firmware-oss, copy `build/free/jl8000-free.bin` here as `jp8000-free.bin`, update the hash in this page, in `src/device.ts` and in the README's firmware table, and run `make best-of`, which measures the demo's best-of takes on the new image.
