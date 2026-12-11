# Original controller observations

The LA-303 controller targets the NEC µPD650C board interface. The supplied 2,048-byte dump has SHA-1 `7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c`. The open analysis tools accept a locally supplied binary or ZIP. The project includes the decoder, original behavioral notes and tests. Generate a full annotated listing locally with Python 3.10+.

```sh
make la303-disasm LA303_ORIGINAL_ROM=/path/to/d650c-133.ic8
```

It writes `output/la303/original.asm` (gitignored: the listing contains ROM bytes) and runs the board checks below. Called directly, `tmp/venv/bin/python native/la303/analysis/disassemble.py tb303.zip output/la303/original.asm` also reads the image from a ZIP.

The left columns give physical address and encoded bytes. The mnemonic shows the effective operand, including ignored upper operand bits. An asterisk marks a structurally possible instruction entry from reset or INT. The decoder follows exact instruction widths including skips, targets relative to the **post-fetch** PC for JCP/JPA, and wraps the low eight PC bits during instruction and operand fetch. A skipped two-byte opcode still consumes both bytes. Both call-site continuations are conservatively admitted because RTS skips an instruction in the caller. Consecutive LI opcodes execute only the first immediate load, a convention used repeatedly for branch-selected constants.

For the identified image, the listing contains 1,743 instructions accounting for all 2,048 bytes, with no overlapping operands. Of these, 1,679 are possible entries under the documented dispatch tables. Highest reachable address is `7CF`. The chip's specified user program space is 2,000 bytes. The dump's remaining 48 bytes at `7D0–7FF` include I/O, nested calls and returns. The scan table assumes ordinary reset/interrupt firmware state and the pitch display table admits all 13 keys. For any other image the disassembler has no dispatch annotations and admits all 16 JPA targets.

## Hardware-facing behavior

Hexadecimal addresses in the table are CPU program counter values. Each external RAM address identifies a single four-bit nibble. 3,072 such addresses occupy 1,536 bytes of physical storage.

| Interface | Observed behavior |
| --- | --- |
| Reset `000`, INT `03C` | INT first deselects all H columns. PA0 is RUN, PA1 TAP/WRITE NEXT and PA3 the 24 ppqn clock. Rising TAP and clock set F1 and F0. The board model uses the service adjustment of 1.8 ms per interrupt. |
| Matrix `04F–099` | Column rotation after reset is H0, H3, H2, H1, repeated. One active-low H bit selects a column while PG drives its LED row. |
| Memory `00C`, `010`, `400` | PC carries nibble data. A read releases PC to zero. PD and PF carry low and middle address bits, PE selects the high bits and RAM chip. PI0 high commits a write. |
| Voice `600–62A` | On rising PI1, latch PD[3:0] and PF[1:0] as a six-bit pitch code, and PE0 as accent. PI1 also drives slide. PI2 is gate. DAC code is base 11/23/35 plus semitone plus active transpose, modulo 64. DOWN takes priority over UP. |
| Phase `287–2D8`, `32B`, `381` | A normal unslid note is high on observed clock edges 1–3 of 6. A triplet is high on edges 1–5 of 8. The next rising clock starts the next step. A slide into another note holds the gate across the boundary. An incoming rest releases it. |
| Indicators `404`, `04F` | The idle value for PC resides in `02`. Four additional LEDs use the held/averaged PC bits. H0, H1, H2 and H3 row shadows are `0E,0F,0D,0C`. RUN is driven by the run latch. |

### Internal memory

The 96 implemented nibbles occupy `00–4F` and `70–7F`. The hardware model exposes a 128-cell diagnostic view. The following fields are useful checkpoints for stable panel and clock inputs.

| IRAM | Meaning |
| --- | --- |
| `00,01,09,03` | PB scans for H0, H1, H2, H3 respectively. |
| `06,05,04` | PA scans on H0 (MODE bits 0–1, C# and D#), H1 (track dial), H2 (CLEAR, FUNCTION, PITCH, TIME). |
| `06` bits 0–1 | Pattern Play 0, Pattern Write 1, Track Play 2, Track Write 3. |
| `0A,0B` | Working pitch and flags. `4CB` prefetches them ahead of the next audible event. |
| `10,11,12` | One-based decimal measure, hundreds, tens, units. |
| `13,14` | Zero-based binary measure, high nibble then low. |
| `15,25` | At all 845 original-ROM checkpoints, `15 = min(6, RAM[05] + (RAM[13] >> 2))` selects the effective storage row, and `25 = RAM[05]` holds the selected physical track. |
| `18` | Zero-based in-step clock phase. |
| `1B,1C` | Last PA status sample, next scan selector. Stored scan selectors are F (H0), 4 (H3), 7 (H2), B (H1). |
| `1D,1E,1F` | Requested start pattern with section bit, chain span, transpose. For D+F in section A this is `1,2,0`. |
| `2C–2F` | Active step, pattern with section bit, remaining chain span, transpose. Between note onsets these fields can already describe the next note. |
| `3C–3F` | Previous set of those four fields, saved before advance. |
| `33,34` | Saved D.C. measure high and low. |
| `35,36` | Separate modulo-8 and modulo-6 counters for panel/tap timing. |

### Battery-backed RAM

All indices below are zero-based. Pattern groups I–IV are `g=0..3`, sections A/B are `s=0/1`, patterns are `p=0..7`, and the local step is `k=0..15`.

| Address (nibbles) | Contents |
| --- | --- |
| `0x400 + 0x200*g + 0x100*s + 0x10*p + k` | Semitone 0–12. F is rest. E after the last used step ends a shortened pattern. D in slot 15 selects triplets. |
| Same address `+0x80` | Bit 0 octave down, bit 1 octave up, bit 2 accent, bit 3 slide into the next note. A time-mode tie repeats the preceding pitch with slide-out on the preceding step. |
| `0x100*((b >> 4) & 3) + 0x10*min(6, t + (b >> 6)) + (b & 15)` | Track event for selected track `t=0..6` and measure `b=0..255`. Low three bits select a pattern within a group. Bit 3 selects section B. The group is taken from the physical track dial (`t >> 1`). |
| Same track event address `+0x80` | Transpose in semitones, entered by holding PITCH with a pitch key. |
| `0x370+t, 0x3F0+t` | Low and high nibbles of the D.C. measure. |
| `0x378+t, 0x3F8+t` | Low and high nibbles of the segno measure. |

Rows span 64 measures. Tracks 1–4 can address 256 distinct measures from their starting row. The count is 192/128/64 for tracks 5/6/7. Writing beyond that capacity repeats row 6 (the seventh physical track) every 64 measures until the eight-bit bar counter wraps. The test varies written values between 64-bar blocks to expose this aliasing.

## Transpose, LEDs and timing

In Pattern Play, holding PITCH + G queues +7 semitones. A two-note C–C# pattern still produces DAC 23, 24 for the current pass, then 30, 31 on the next. DOWN + G selects pattern 5 and resets the queued transpose. In Pattern Write pitch entry the same DOWN + G combination enters a low-octave G. In Track Play the stored measure assignment supplies transpose.

The normal display shows the requested span on its four lower or upper white keys, the requested section on H2 and the FUNCTION indicator via PC3. When bit 1 of divider `35` is clear, the active key in that span is dark. The other keys in the span remain lit. Divider `35` increments every six clock pulses even with RUN off. The complete blink period is one quarter note. In pitch display, all 13 pitch keys have individual indicators, with PITCH MODE driven by PC2. The test samples the modeled LED hold filters after 300 ms.

## TIME review and real-time entry

```mermaid
stateDiagram-v2
  [*] --> Stopped: Pattern Write, RUN off
  Stopped --> Review: press and release TIME
  Review --> Shown: hold TAP
  Shown --> Review: release TAP, advance one slot
  Shown --> Stopped: release TAP at the last slot
  [*] --> Playing: Pattern Write, RUN on
  Playing --> Armed: CLEAR
  Armed --> Armed: measure boundary without a TAP
  Armed --> Taking: TAP
  Taking --> Playing: end of the measure that holds the first TAP
```

In stopped Pattern Write, press and release TIME. Hold TAP to show the current step on the NOTE, TIE or REST indicator. TAP release clears the indicator and advances one slot. Releasing it at the last slot returns to NORMAL. Review produces no pitch strobes or gate. With scored pitches `0,0,F,4,7,9,E` and flags `8,0,0,8,2,4`, the six held-TAP row values are `1,2,4,1,1,1`. The octave-changing slide from pitch 4 to 7 counts as a new note. At the end, the original applies its staged pitch data to the reviewed timing, so a score externally changed after staging can be rewritten.

During Pattern Write playback, CLEAR arms real-time entry. The metronome and clearing continue across measure boundaries until there is a TAP. The first measure containing a TAP finishes the take at its end. At 48 kHz and 120 BPM the probe starts with pitches `0,2,4,5,7,9,B,C,E`, holds CLEAR over the first input clock, and starts a tap after seven more. A short tap writes `F0FFFFFFE`. Holding TAP for 18 clocks gives `F000FFFFE`, with flag 8 on the first two repeated notes. Holding a white key while releasing TAP sustains the previous pitch. The probe's 26-clock hold yields `F00000FFE` and four slide-out flags. With no tap, the pitch slots become `FFFFFFFFE` and the metronome stays armed.

The audition follows the external clock. In 28 trials covering two cells at each clock division, holding TAP for 200 ms and releasing it for another 200 ms with the clock stopped caused zero gate, slide or DAC-latch transitions. Resuming the clock with TAP held produced the staged pitch in every trial. The scan at `38E–3B7` services a latched TAP after the step-phase increment, excluding new phase values 1 and 2. With TAP released it checks both white-key groups before silencing the live note. A fresh edge first drops the gate, reads the staged pitch and flags, then latches the new pitch and raises the gate.

## Reproduce the board and decoder checks

The reference is the standalone Lemus TB-303 board and uCOM-43 core at commit `295a68f5f30896d67d532f4cdf606d0aaae00189`. The probes build the pinned C++17 sources in `vendor/lemus-tb303` by default. The decoder-only run has no dependency on the original firmware.

```sh
tmp/venv/bin/python native/la303/analysis/verify.py
tmp/venv/bin/python native/la303/analysis/verify.py --rom ~/tb303.zip --timing
```

An external Lemus checkout can be selected with `--lemus /path/to/lemus`. The optional board suite can also inspect a replacement image. It checks all 64 pattern addresses, all 13 pitches with each of 16 flag nibbles, slide/tie/rest/length at both divisions, a contiguous three-pattern chain and cross-half key priority. For track writes it compares the entire 1,024-nibble song region after each of 256 measures on all seven tracks. It tests selector, transpose, D.C., segno and extended physical rows. The synthetic CPU suite executes 13,824 single-instruction cases, including all 256 opcodes at page boundaries, skipped instructions, branch destinations and cycles. These checks cover controller behavior visible in this board model. A full emulator snapshot also embeds the original machine PC, stack and internal scratch. Cross-firmware resumption at arbitrary instructions would require a state migration.

Hardware and reference sources are the [Roland TB-303 Service Notes, February 1982](https://archive.org/details/synthmanual-roland-tb-303-service-notes), the [Roland TB-303 Owner's Manual, April 1982](https://archive.org/details/synthmanual-roland-tb-303-owners-manual) and the [pinned Lemus board and CPU](https://github.com/lemus-dev/lemus/tree/295a68f5f30896d67d532f4cdf606d0aaae00189/machines/tb303/core).
