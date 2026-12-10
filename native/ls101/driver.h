/* SPDX-License-Identifier: GPL-3.0-only
 * The DAW adapter extends the physical keyboard over MIDI. P2 gates and DAC
 * values coming from the running 80C49 drive the voice in every render block.
 */
static int boardRange = 24, boardKcv = 5, lastP2 = 255, boardQuiet = 0,
           physicalModifiers = 0;
static int midiDown[128], keyBias[32], activeNotes = 0;
static int mappedKey(int n) {
  while (n < 53)
    n += 12;
  while (n > 84)
    n -= 12;
  return n - 53;
}
static void panelNote(int n, int down) {
  int k = mappedKey(n);
  if (!!midiDown[n] == down)
    return;
  midiDown[n] = down;
  activeNotes += down ? 1 : -1;
  if (down) {
    keyBias[k] = n - (k + 53);
    boardQuiet = 0;
    ls_midi_key(k, 1);
  } else {
    for (int i = 0; i < 128; i++)
      if (midiDown[i] && mappedKey(i) == k) {
        keyBias[k] = i - (k + 53);
        return;
      }
    ls_midi_key(k, 0);
  }
}
static void panelAllUp(void) {
  for (int i = 0; i < 128; i++)
    midiDown[i] = 0;
  activeNotes = 0;
  ls_release_keys();
}
void ls_latch(int p2, int kcv, int range, int random) {
  if (!s.rate)
    return;
  unsigned char *ram = ls_ram();
  int mode = ram[0x15], cursor = ram[0x1b] & 127;
  int offset = keyBias[ram[0x0e] & 31], gateOn = !(p2 & 128) && !boardQuiet;
  s.loading = !!(mode & 1);
  s.playing = !!(mode & 2);
  s.arp = (mode & 16) ? 1 : (mode & 4) ? 2 : (mode & 8) ? 3 : 0;
  s.panelHold = !(p2 & 32);
  s.transpose = (signed char)ram[0x16];
  s.cursor = s.playing && cursor >= 28 ? cursor - 28 : -1;
  s.writeAt = s.loading && cursor >= 27 ? cursor - 27 : 0;
  s.length = 0;
  while (s.length < 100 && ram[28 + s.length])
    ++s.length;
  s.sampleHold = random / 31.5 - 1.;
  if (s.playing || s.loading || s.arp)
    offset = 0;
  int note = 36 + kcv + offset;
  if (gateOn && (!s.gate || note != s.note)) {
    int connected = s.gate && !(p2 & 8);
    playNote(note, connected, note != s.note);
  } else if (!gateOn) {
    gate(0, 0);
    if (note != s.note) {
      s.note = note;
      s.target = note;
      if (!s.glide)
        s.pitch = note;
    }
  }
  if ((lastP2 & 16) && !(p2 & 16) && !s.clockMode) {
    s.lfo = 0;
    ls_clock(1);
  }
  lastP2 = p2;
  boardKcv = kcv;
  boardRange = range;
}
static int boardMidi(int status, int a, int b) {
  int type = status & 0xf0;
  if (type == 0x80 || type == 0x90) {
    panelNote(a, type == 0x90 && b > 0);
    return 1;
  }
  if (type != 0xb0)
    return 0;
  if (a == 64) {
    ls_pedal(b >= 64);
    s.pedal = b >= 64;
    return 1;
  }
  if (a == 120 || a == 123) {
    panelAllUp();
    if (a == 120) {
      boardQuiet = 1;
      panic();
    }
    return 1;
  }
  if (a != 1) {
    param(a, b);
    ls_switches(s.p[P_range], s.p[P_octave], s.p[P_trigger]);
    return 1;
  }
  return 0;
}
static int boardCommand(int cmd, int value) {
  unsigned char *ram = ls_ram();
  switch (cmd) {
  case CMD_clockSource:
    s.clockMode = value;
    s.clockHigh = 0;
    s.midiTicks = 0;
    ls_clock(0);
    return 1;
  case CMD_clockEdge:
    if (s.clockMode == 1 && !!value != s.clockHigh) {
      s.clockHigh = !!value;
      s.lastClock = s.clockHigh;
      ls_midi_clock(s.clockHigh);
    }
    return 1;
  case CMD_load:
    boardQuiet = 0;
    /* Ending entry: an empty tap first gives the controller one scan still loading with the panel as it is now. Legato
       is the HOLD contact held down, and the program clears HOLD only while loading, so a Legato released together
       with this LOAD would otherwise leave HOLD engaged. VERIFIED: tests/ls101/driver.test.ts; without the empty tap,
       HOLD came out engaged. */
    if (ram[0x15] & 1)
      ls_tap(0);
    ls_tap(1);
    return 1;
  case CMD_play:
    boardQuiet = 0;
    ls_tap(2);
    return 1;
  case CMD_hold:
    if (!!s.panelHold != !!value)
      ls_tap(32);
    return 1;
  case CMD_arp: {
    static const int bits[] = {0, 16, 4, 8};
    if (value < 0 || value > 3)
      return 1;
    boardQuiet = 0;
    if (value != s.arp)
      ls_tap(bits[value ? value : s.arp]);
    return 1;
  }
  case CMD_legato:
  case CMD_transposeKey: {
    int bit = cmd == CMD_legato ? 32 : 128;
    physicalModifiers =
        value ? (physicalModifiers | bit) : (physicalModifiers & ~bit);
    ls_held_buttons(physicalModifiers);
    return 1;
  }
  case CMD_rest:
    if (s.loading)
      ls_tap(128);
    return 1;
  case CMD_tie: {
    int at = ram[0x1b] & 127;
    if (s.loading && at >= 28 && at < 127) {
      ram[at + 1] = (ram[at] & 63) | 192;
      ram[0x1b] = (unsigned char)(at + 1);
    }
    return 1;
  }
  case CMD_start:
  case CMD_continue:
    if (s.clockMode == 2) {
      boardQuiet = 0;
      if (!s.playing)
        ls_tap(2);
      else if (cmd == CMD_start)
        ram[0x1b] = 27;
    }
    return 1;
  case CMD_stop:
    if (s.clockMode == 2 && s.playing)
      ls_tap(2);
    return 1;
  case CMD_releaseAll:
  case CMD_panic:
    panelAllUp();
    physicalModifiers = 0;
    ls_held_buttons(0);
    ls_pedal(0);
    boardQuiet = 1;
    if (s.playing)
      ls_tap(2);
    if (cmd == CMD_panic)
      panic();
    else {
      s.externalGate = -1;
      gate(0, 0);
    }
    return 1;
  default:
    return 0;
  }
}
