/* SPDX-License-Identifier: GPL-3.0-only */
#ifdef __cplusplus
extern "C" {
#endif
void ls_boot(int rate);
void ls_tick(void);
void ls_key(int index, int down);
void ls_midi_key(int index, int down);
void ls_release_keys(void);
void ls_switches(int range, int octave, int trigger);
void ls_pedal(int down);
void ls_clock(int high);
void ls_midi_clock(int high);
void ls_tap(int bits);
void ls_held_buttons(int bits);
unsigned char *ls_ram(void);
void ls_latch(int p2, int pitch, int range, int random);
#ifdef __cplusplus
}
#endif
