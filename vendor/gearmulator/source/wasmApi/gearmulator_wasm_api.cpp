// Gearmulator WASM C API — Shared implementation
// Bridges the C API to the appropriate synthLib::Device subclass

#include "gearmulator_wasm_api.h"

#include "synthLib/device.h"
#include "synthLib/midiTypes.h"
#include "synthLib/audioTypes.h"

#include <vector>
#include <cstring>
#include <memory>
#include <algorithm>

// Forward declarations for per-synth factory functions
// Each *_wasm.cpp provides its own implementation
extern synthLib::Device* gmr_factory_create(GmrSynthType synthType, uint32_t sampleRate,
                                             const uint8_t* romData, size_t romSize);

namespace
{
    struct GmrInstanceData
    {
        GmrSynthType synthType;
        uint32_t sampleRate;
        std::unique_ptr<synthLib::Device> device;
        std::vector<synthLib::SMidiEvent> midiInQueue;
        std::vector<synthLib::SMidiEvent> midiOutQueue;
        std::vector<uint8_t> romData;
        bool romLoaded = false;

        // Audio buffers for deinterleaving
        std::vector<float> inLeft, inRight, outLeft, outRight;
        // Extended output channels (some synths have up to 12 outs)
        std::vector<std::vector<float>> extraOuts;
    };
}

extern "C" {

GmrInstance gmr_create(GmrSynthType synthType, uint32_t sampleRate)
{
    auto* inst = new (std::nothrow) GmrInstanceData();
    if (!inst) return nullptr;

    inst->synthType = synthType;
    inst->sampleRate = sampleRate;
    // Device created later when ROM is loaded
    return static_cast<GmrInstance>(inst);
}

int gmr_load_rom(GmrInstance inst, const uint8_t* romData, size_t romSize)
{
    if (!inst || !romData || romSize == 0) return -1;

    auto* data = static_cast<GmrInstanceData*>(inst);

    // Store ROM data
    data->romData.assign(romData, romData + romSize);

    // Create the device with ROM
    try {
        auto* device = gmr_factory_create(data->synthType, data->sampleRate,
                                           data->romData.data(), data->romData.size());
        if (!device) return -2;

        data->device.reset(device);

        if (!data->device->isValid()) {
            data->device.reset();
            return -3;
        }

        data->romLoaded = true;
        return 0;
    }
    catch (...) {
        return -4;
    }
}

void gmr_destroy(GmrInstance inst)
{
    if (!inst) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    delete data;
}

int gmr_process(GmrInstance inst,
                const float* in, float* out, size_t frames,
                const uint8_t* midiIn, size_t midiInSize,
                uint8_t* midiOut, size_t midiOutCap, size_t* midiOutSize)
{
    if (!inst) return -1;
    auto* data = static_cast<GmrInstanceData*>(inst);
    if (!data->device || !data->romLoaded) return -1;

    // MIDI queued via gmr_send_* is followed by the block input. Both are consumed once below.
    if (midiIn && midiInSize > 0) {
        size_t pos = 0;
        while (pos < midiInSize) {
            uint8_t status = midiIn[pos];
            if (status == 0xF0) {
                // Sysex: find end
                size_t start = pos;
                while (pos < midiInSize && midiIn[pos] != 0xF7) pos++;
                if (pos < midiInSize) pos++; // include F7
                synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
                ev.sysex.assign(midiIn + start, midiIn + pos);
                data->midiInQueue.push_back(std::move(ev));
            } else if (status >= 0x80 && status < 0xF0) {
                synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
                ev.a = status;
                ev.b = (pos + 1 < midiInSize) ? midiIn[pos + 1] : 0;
                // Program change and aftertouch are 2 bytes, others are 3
                if ((status & 0xE0) == 0xC0 || (status & 0xE0) == 0xD0) {
                    ev.c = 0;
                    pos += 2;
                } else {
                    ev.c = (pos + 2 < midiInSize) ? midiIn[pos + 2] : 0;
                    pos += 3;
                }
                data->midiInQueue.push_back(std::move(ev));
            } else {
                pos++; // skip unknown
            }
        }
    }

    // Also flush any events queued via gmr_send_* functions
    // (they're already in midiInQueue from those calls)

    data->midiOutQueue.clear();

    // Prepare audio buffers — deinterleave input
    const size_t numFrames = frames;
    data->inLeft.resize(numFrames, 0.0f);
    data->inRight.resize(numFrames, 0.0f);
    data->outLeft.resize(numFrames, 0.0f);
    data->outRight.resize(numFrames, 0.0f);

    if (in) {
        for (size_t i = 0; i < numFrames; i++) {
            data->inLeft[i] = in[i * 2];
            data->inRight[i] = in[i * 2 + 1];
        }
    } else {
        std::fill(data->inLeft.begin(), data->inLeft.end(), 0.0f);
        std::fill(data->inRight.begin(), data->inRight.end(), 0.0f);
    }

    std::fill(data->outLeft.begin(), data->outLeft.end(), 0.0f);
    std::fill(data->outRight.begin(), data->outRight.end(), 0.0f);

    // Set up audio I/O arrays
    // synthLib uses array<const float*, 4> for inputs and array<float*, 12> for outputs
    synthLib::TAudioInputs inputs = {};
    inputs[0] = data->inLeft.data();
    inputs[1] = data->inRight.data();

    synthLib::TAudioOutputs outputs = {};
    outputs[0] = data->outLeft.data();
    outputs[1] = data->outRight.data();

    // Allocate extra output channels if needed (some synths output more than stereo)
    const uint32_t numOutCh = data->device->getChannelCountOut();
    if (numOutCh > 2) {
        data->extraOuts.resize(numOutCh - 2);
        for (uint32_t ch = 2; ch < numOutCh && ch < 12; ch++) {
            data->extraOuts[ch - 2].resize(numFrames, 0.0f);
            outputs[ch] = data->extraOuts[ch - 2].data();
        }
    }

    // Process audio + MIDI
    data->device->process(inputs, outputs, numFrames, data->midiInQueue, data->midiOutQueue);

    // Interleave stereo output
    if (out) {
        for (size_t i = 0; i < numFrames; i++) {
            out[i * 2]     = data->outLeft[i];
            out[i * 2 + 1] = data->outRight[i];
        }
    }

    // Serialize MIDI output
    if (midiOutSize) *midiOutSize = 0;
    if (midiOut && midiOutCap > 0 && !data->midiOutQueue.empty()) {
        size_t written = 0;
        for (const auto& ev : data->midiOutQueue) {
            if (!ev.sysex.empty()) {
                if (written + ev.sysex.size() > midiOutCap) break;
                std::memcpy(midiOut + written, ev.sysex.data(), ev.sysex.size());
                written += ev.sysex.size();
            } else if (ev.a != 0) {
                uint8_t status = ev.a & 0xF0;
                if ((status == 0xC0 || status == 0xD0)) {
                    if (written + 2 > midiOutCap) break;
                    midiOut[written++] = ev.a;
                    midiOut[written++] = ev.b;
                } else {
                    if (written + 3 > midiOutCap) break;
                    midiOut[written++] = ev.a;
                    midiOut[written++] = ev.b;
                    midiOut[written++] = ev.c;
                }
            }
        }
        if (midiOutSize) *midiOutSize = written;
    }

    // Clear queued events
    data->midiInQueue.clear();

    return 0;
}

void gmr_send_note_on(GmrInstance inst, uint8_t channel, uint8_t note, uint8_t velocity)
{
    if (!inst) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
    ev.a = 0x90 | (channel & 0x0F);
    ev.b = note & 0x7F;
    ev.c = velocity & 0x7F;
    data->midiInQueue.push_back(std::move(ev));
}

void gmr_send_note_off(GmrInstance inst, uint8_t channel, uint8_t note)
{
    if (!inst) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
    ev.a = 0x80 | (channel & 0x0F);
    ev.b = note & 0x7F;
    ev.c = 0;
    data->midiInQueue.push_back(std::move(ev));
}

void gmr_send_cc(GmrInstance inst, uint8_t channel, uint8_t cc, uint8_t value)
{
    if (!inst) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
    ev.a = 0xB0 | (channel & 0x0F);
    ev.b = cc & 0x7F;
    ev.c = value & 0x7F;
    data->midiInQueue.push_back(std::move(ev));
}

void gmr_send_program_change(GmrInstance inst, uint8_t channel, uint8_t program)
{
    if (!inst) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
    ev.a = 0xC0 | (channel & 0x0F);
    ev.b = program & 0x7F;
    data->midiInQueue.push_back(std::move(ev));
}

void gmr_send_pitch_bend(GmrInstance inst, uint8_t channel, int16_t value)
{
    if (!inst) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    // Convert signed int16 (-8192..8191) to 14-bit unsigned (0..16383)
    uint16_t unsigned_val = static_cast<uint16_t>(value + 8192);
    synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
    ev.a = 0xE0 | (channel & 0x0F);
    ev.b = unsigned_val & 0x7F;          // LSB
    ev.c = (unsigned_val >> 7) & 0x7F;   // MSB
    data->midiInQueue.push_back(std::move(ev));
}

void gmr_send_sysex(GmrInstance inst, const uint8_t* sysexData, size_t size)
{
    if (!inst || !sysexData || size == 0) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    synthLib::SMidiEvent ev(synthLib::MidiEventSource::Host);
    ev.sysex.assign(sysexData, sysexData + size);
    data->midiInQueue.push_back(std::move(ev));
}

int gmr_get_param_count(GmrInstance inst)
{
    // Parameters are exposed via MIDI CCs — 128 per channel
    // For synths with more parameters, use sysex
    return 128;
}

float gmr_get_param_value(GmrInstance inst, int paramIndex)
{
    // Not directly supported by gearmulator's Device interface
    // Parameters are controlled via MIDI CC
    return 0.0f;
}

void gmr_set_param_value(GmrInstance inst, int paramIndex, float value)
{
    if (!inst || paramIndex < 0 || paramIndex > 127) return;
    // Map parameter index to MIDI CC on channel 0
    gmr_send_cc(inst, 0, static_cast<uint8_t>(paramIndex), static_cast<uint8_t>(value * 127.0f));
}

int gmr_get_preset_count(GmrInstance inst)
{
    // Virus: 128 presets per bank * 8 banks = 1024
    // Others: varies, but 128 is a safe default
    if (!inst) return 0;
    auto* data = static_cast<GmrInstanceData*>(inst);
    if (!data->device || !data->romLoaded) return 0;

    switch (data->synthType) {
        case GMR_SYNTH_OSIRUS:
        case GMR_SYNTH_OSTIRUS:
            return 128 * 8; // 8 banks of 128
        default:
            return 128;
    }
}

void gmr_load_preset(GmrInstance inst, int presetIndex)
{
    if (!inst || presetIndex < 0) return;
    auto* data = static_cast<GmrInstanceData*>(inst);
    if (!data->device || !data->romLoaded) return;

    // Send bank select + program change
    uint8_t bank = static_cast<uint8_t>(presetIndex / 128);
    uint8_t program = static_cast<uint8_t>(presetIndex % 128);

    gmr_send_cc(inst, 0, 0, bank);  // Bank Select MSB
    gmr_send_program_change(inst, 0, program);
}

int gmr_is_valid(GmrInstance inst)
{
    if (!inst) return 0;
    auto* data = static_cast<GmrInstanceData*>(inst);
    return (data->device && data->device->isValid()) ? 1 : 0;
}

float gmr_get_samplerate(GmrInstance inst)
{
    if (!inst) return 0.0f;
    auto* data = static_cast<GmrInstanceData*>(inst);
    if (!data->device) return 0.0f;
    return data->device->getSamplerate();
}

} // extern "C"
