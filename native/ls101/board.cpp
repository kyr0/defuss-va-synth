/* SPDX-License-Identifier: GPL-3.0-only
 * Board-facing WASM glue. Inputs change at the P2 matrix latch; T0/T1 are
 * asynchronous. The ROM is generated from controller.c by the build, then made
 * read-only.
 */
#include "board.h"
#include "ls101-image.h"
#include "mcs48.h"

namespace {
struct Matrix {
  uint8_t keys[4]{}, switches{}, buttons{};
};
class Board final : public mcs48::Bus {
public:
  Matrix pending, live;
  uint8_t dac[3]{}, bus = 255, manual = 0, pulse = 0, fifo[128]{}, head = 0,
                    tail = 0;
  int clock = 0, pedal = 0, sampleRate = 48000, budget = 0, pulsePhase = 0,
      modifierFrames = 0;
  int minimumClock = 0, clockWanted = 0;
  uint8_t recentModifiers = 0, minimumContact[32]{};
  uint8_t lastP2 = 255;
  unsigned frames = 0;
  uint8_t portIn(int port) override {
    if (port != 1)
      return 255;
    uint8_t closed = 0;
    for (int i = 0; i < 4; i++)
      if (!(bus & (1 << i)))
        closed |= live.keys[i];
    if (!(bus & 16))
      closed |= live.switches;
    if (!(bus & 32))
      closed |= live.buttons;
    return uint8_t(~closed);
  }
  void busOut(uint8_t value) override {
    bus = value;
    if ((value >> 6) < 3)
      dac[value >> 6] = ~value & 63;
  }
  void portOut(int port, uint8_t value) override {
    if (port != 2)
      return;
    ++frames;
    lastP2 = value;
    ls_latch(value, dac[0], dac[1], dac[2]);
    if (!pulsePhase && head != tail) {
      pulse = fifo[head++ & 127];
      pulsePhase = 2;
    }
    live = pending;
    for (int i = 0; i < 32; ++i)
      if (minimumContact[i]) {
        live.keys[i >> 3] |= uint8_t(1u << (i & 7));
        --minimumContact[i];
      }
    live.buttons = manual | (modifierFrames ? recentModifiers : 0) |
                   (pulsePhase == 2 ? pulse : 0);
    if (modifierFrames)
      --modifierFrames;
    if (minimumClock && --minimumClock == 0)
      clock = clockWanted;
    if (pulsePhase)
      --pulsePhase;
  }
  int testIn(int pin) override { return pin ? !clock : !pedal; }
};
Board &board() {
  static Board instance;
  return instance;
}
mcs48::Cpu &cpu() {
  static mcs48::Cpu instance(board());
  return instance;
}
} // namespace
void operator delete(void *) noexcept { __builtin_trap(); }
extern "C" void *memset(void *p, int v, __SIZE_TYPE__ n) {
  auto dst = static_cast<uint8_t *>(p);
  while (n--)
    *dst++ = uint8_t(v);
  return p;
}
extern "C" void *memcpy(void *p, const void *q, __SIZE_TYPE__ n) {
  auto dst = static_cast<uint8_t *>(p);
  auto src = static_cast<const uint8_t *>(q);
  while (n--)
    *dst++ = *src++;
  return p;
}
void ls_boot(int rate) {
  auto &b = board();
  b.sampleRate = rate;
  cpu().setRom(ls101Image, sizeof(ls101Image));
  cpu().reset();
  // Complete ordinary power-up before accepting events at musical frame zero.
  cpu().run(4000);
}
void ls_tick(void) {
  auto &b = board();
  b.budget += 400000;
  int cycles = b.budget / b.sampleRate;
  if (cycles > 0)
    b.budget -= cpu().run(cycles) * b.sampleRate;
}
void ls_key(int index, int down) {
  if (index < 0 || index > 31)
    return;
  auto &bank = board().pending.keys[index >> 3];
  uint8_t bit = uint8_t(1u << (index & 7));
  if (down) {
    bank |= bit;
    board().recentModifiers = board().manual;
    board().modifierFrames = 2;
  } else
    bank &= ~bit;
}
void ls_midi_key(int index, int down) {
  if (down)
    board().minimumContact[index] = 2;
  ls_key(index, down);
}
void ls_release_keys(void) {
  for (auto &v : board().pending.keys)
    v = 0;
  for (auto &v : board().minimumContact)
    v = 0;
}
void ls_switches(int range, int octave, int trigger) {
  board().pending.switches = uint8_t((3 - range) |
                                     (octave == 0   ? 64
                                      : octave == 1 ? 96
                                                    : 32) |
                                     (trigger == 0   ? 16
                                      : trigger == 2 ? 8
                                                     : 0));
}
void ls_pedal(int down) { board().pedal = down; }
void ls_clock(int high) {
  auto &b = board();
  b.minimumClock = 0;
  b.clock = b.clockWanted = high;
}
void ls_midi_clock(int high) {
  auto &b = board();
  b.clockWanted = high;
  if (high) {
    b.minimumClock = 2;
    b.clock = 1;
  } else if (!b.minimumClock)
    b.clock = 0;
}
void ls_tap(int bits) {
  auto &b = board();
  // Space for 128 consecutive panel taps, including intervening releases.
  if (uint8_t(b.tail - b.head) >= 128)
    return;
  b.fifo[b.tail++ & 127] = uint8_t(bits);
}
void ls_held_buttons(int bits) { board().manual = uint8_t(bits); }
unsigned char *ls_ram(void) { return cpu().ram(); }

// Raw physical-board interface for diagnostics and external patch hosts. These
// calls use the same CPU and pins as the audio renderer. An exported function
// never advances time implicitly.
#define EX(name) extern "C" __attribute__((export_name(#name)))
EX(ls_pins) unsigned ls_pins(void) {
  auto &b = board();
  return b.dac[0] | (b.dac[1] << 6) | (b.dac[2] << 12) | (b.lastP2 << 18);
}
EX(ls_ram_address) unsigned char *ls_ram_address(void) { return cpu().ram(); }
EX(ls_rom_address) const unsigned char *ls_rom_address(void) {
  return ls101Image;
}
EX(ls_matrix) void ls_matrix(unsigned row, unsigned value) {
  auto &b = board();
  if (row < 4)
    b.pending.keys[row] = uint8_t(value);
  else if (row == 4)
    b.pending.switches = uint8_t(value);
  else if (row == 5)
    b.manual = uint8_t(value);
  else if (row == 6)
    b.pedal = value != 0;
  else if (row == 7)
    b.clock = value != 0;
}
EX(ls_reset_cpu) void ls_reset_cpu(void) {
  auto &b = board();
  b.bus = 255;
  b.live = b.pending;
  b.live.buttons = b.manual;
  b.budget = 0;
  b.head = b.tail = b.pulsePhase = b.modifierFrames = 0;
  for (auto &x : b.minimumContact)
    x = 0;
  for (auto &x : b.dac)
    x = 0;
  cpu().setRom(ls101Image, sizeof(ls101Image));
  cpu().reset();
}
EX(ls_run_cycles) int ls_run_cycles(int cycles) {
  return cycles > 0 ? cpu().run(cycles) : 0;
}
EX(ls_next_latch) int ls_next_latch(void) {
  auto &b = board();
  unsigned start = b.frames;
  int elapsed = 0;
  while (b.frames == start && elapsed < 8000)
    elapsed += cpu().run(1);
  return b.frames == start ? -1 : elapsed;
}
