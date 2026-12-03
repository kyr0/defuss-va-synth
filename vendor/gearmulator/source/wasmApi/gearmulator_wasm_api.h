#pragma once

#include <cstdint>
#include <cstddef>

#ifdef __cplusplus
extern "C" {
#endif

// Synth type identifiers
typedef enum {
    GMR_SYNTH_OSIRUS = 0,      // Virus A/B/C
    GMR_SYNTH_OSTIRUS = 1,     // Virus TI
    GMR_SYNTH_VAVRA = 2,       // microQ
    GMR_SYNTH_XENIA = 3,       // MW II/XT
    GMR_SYNTH_JE8086 = 4,      // JP-8000
    GMR_SYNTH_NODALRED2X = 5   // Nord Lead 2x
} GmrSynthType;

// Opaque instance handle
typedef void* GmrInstance;

// ---- Lifecycle ----

// Create a synth instance. Returns NULL on failure.
GmrInstance gmr_create(GmrSynthType synthType, uint32_t sampleRate);

// Load ROM data. Returns 0 on success, non-zero on error.
int gmr_load_rom(GmrInstance inst, const uint8_t* romData, size_t romSize);

// Destroy instance and free resources.
void gmr_destroy(GmrInstance inst);

// ---- Audio Processing ----

// Process one block of audio. Input/output are interleaved stereo float32.
// midiIn: raw MIDI byte stream for this block
// midiOut: buffer for MIDI output, midiOutSize returns bytes written
// Returns 0 on success.
int gmr_process(GmrInstance inst,
                const float* in, float* out, size_t frames,
                const uint8_t* midiIn, size_t midiInSize,
                uint8_t* midiOut, size_t midiOutCap, size_t* midiOutSize);

// ---- MIDI ----

void gmr_send_note_on(GmrInstance inst, uint8_t channel, uint8_t note, uint8_t velocity);
void gmr_send_note_off(GmrInstance inst, uint8_t channel, uint8_t note);
void gmr_send_cc(GmrInstance inst, uint8_t channel, uint8_t cc, uint8_t value);
void gmr_send_program_change(GmrInstance inst, uint8_t channel, uint8_t program);
void gmr_send_pitch_bend(GmrInstance inst, uint8_t channel, int16_t value);
void gmr_send_sysex(GmrInstance inst, const uint8_t* data, size_t size);

// ---- Parameters ----

int   gmr_get_param_count(GmrInstance inst);
float gmr_get_param_value(GmrInstance inst, int paramIndex);
void  gmr_set_param_value(GmrInstance inst, int paramIndex, float value);

// ---- Presets ----

int  gmr_get_preset_count(GmrInstance inst);
void gmr_load_preset(GmrInstance inst, int presetIndex);

// ---- Info ----

int gmr_is_valid(GmrInstance inst);
float gmr_get_samplerate(GmrInstance inst);

#ifdef __cplusplus
}
#endif
