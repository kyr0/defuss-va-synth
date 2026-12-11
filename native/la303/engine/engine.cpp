// SPDX-License-Identifier: AGPL-3.0-only
// One WebAssembly instance is one instrument. Its CPU runs continuously between audio events.
#include "la303-image.h"
#include "machine.h"
#include "tempoclock.h"
#include "voice.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <optional>

namespace {
using tb303::Machine;
constexpr int kBlock = 128;
constexpr int kRomSize = 2048;
constexpr float kPowerThreshold = .005f;

tb303::Calibration factoryCalibration() {
    auto calibration = tb303::unitCalibration(2);
    calibration.vcfRingHz = 500;
    // PluginProcessor::potMidForTop(2300, 2), with TM3 at its 2 ms service setting.
    // The pinned circuit returns 2300.019 Hz at this taper's full cutoff.
    calibration.cutoffTaperMid = .16344601262759142;
    return calibration;
}

struct Instrument {
    explicit Instrument(int sampleRate) : rate(sampleRate) {
        machine.setRom(la303Image, sizeof(la303Image));
        machine.clearPatterns();
        machine.powerOn();
        voice.setCalibration(factoryCalibration());
        voice.setControls(controls);
        voice.prepare(rate);
    }

    int rate;
    double bpm = 120;
    bool external = false;
    bool externalClock = false;
    int midiClockHigh = 0;
    int samplesSinceClock = 0;
    bool midiPriority = false;
    bool linesChanged = true;
    bool powered = true;
    bool muted = false;
    Machine machine;
    tb303::Voice voice;
    tb303::MidiDriver midi;
    tb303::TempoClock clock;
    tb303::Controls controls;
    std::array<float,kBlock> samples{};
    std::array<uint8_t,Machine::kRamNibbles> ramStage{};
    std::array<uint8_t,kRomSize> romStage{};
    ucom43::Cpu::State debugState{};

    const tb303::CpuLines &activeLines() const {
        return midiPriority ? midi.lines() : machine.lines();
    }

    void panic() {
        machine.setRun(false);
        midi.allNotesOff();
        midiPriority = true;
        linesChanged = true;
        muted = true;
        voice.setLines(midi.lines(), midi.triggers());
    }

    void setControl(int index, int value) {
        value = std::clamp(value, 0, 127);
        const double rotation = float(value) / 127.f;
        switch (index) {
        case 0:
            // MIDI centre detent is exactly concert pitch, with both physical endpoints reachable.
            controls.tuning = value <= 64 ? value / 128.f : .5f + (value - 64) / 126.f;
            break;
        case 1: controls.cutoff = rotation; break;
        case 2: controls.resonance = rotation; break;
        case 3: controls.envMod = rotation; break;
        case 4: controls.decay = rotation; break;
        case 5: controls.accent = rotation; break;
        case 6: {
            controls.volume = rotation;
            bool nextPower = rotation >= kPowerThreshold;
            if (nextPower != powered) {
                if (nextPower) {
                    machine.powerOn();
                    linesChanged = true;
                    muted = false;
                } else {
                    panic();
                }
                powered = nextPower;
            }
            break;
        }
        case 7: controls.square = value != 0; break;
        default: return;
        }
        voice.setControls(controls);
    }

    void run(bool start) {
        machine.setRun(start && powered);
        if (start && powered)
            muted = false;
    }

    void midiEvent(int status, int a, int b) {
        if (status >= 0xf0) {
            if (!external || !powered)
                return;
            if (status == 0xf8) {
                // A DIN clock has two edges; a MIDI timing clock message only carries its rise.
                // Use the last observed period to restore the duty cycle between successive F8s.
                const int period = samplesSinceClock > 0 && samplesSinceClock < rate ?
                    samplesSinceClock : int(rate * 60 / (bpm * 24));
                samplesSinceClock = 0;
                midiClockHigh = std::max(1, period / 2);
            } else if (status == 0xfa || status == 0xfb) {
                run(true);
            } else if (status == 0xfc) {
                run(false);
            }
            return;
        }
        a &= 127;
        b &= 127;
        switch (status & 0xf0) {
        case 0x80:
        case 0x90:
            if (!powered)
                return;
            if ((status & 0xf0) == 0x90 && b) {
                midi.noteOn(a, b);
                muted = false;
            } else {
                midi.noteOff(a);
            }
            linesChanged = true;
            break;
        case 0xb0:
            switch (a) {
            case 104: setControl(0, b); break;
            case 74: setControl(1, b); break;
            case 71: setControl(2, b); break;
            case 12: setControl(3, b); break;
            case 13:
            case 75: setControl(4, b); break;
            case 16: setControl(5, b); break;
            case 7:
            case 11: setControl(6, b); break;
            case 64: midi.setSustain(b >= 64); linesChanged = true; break;
            case 120: panic(); break;
            case 123: midi.allNotesOff(); linesChanged = true; break;
            }
            break;
        }
    }

    float *render(int n) {
        if (n < 0 || n > kBlock)
            return nullptr;
        if (!powered) {
            std::fill_n(samples.data(), n, 0.f);
            return samples.data();
        }
        int first = 0;
        for (int i = 0; i < n; ++i) {
            const bool internal = clock.advance(1.0 / rate, bpm, machine.running());
            machine.setClock(external ? externalClock || midiClockHigh > 0 : internal);
            if (midiClockHigh > 0)
                --midiClockHigh;
            if (samplesSinceClock < rate)
                ++samplesSinceClock;
            if (machine.tick(rate) || linesChanged) {
                // Render all frames preceding the physical latch edge with the old inputs.
                if (i > first)
                    voice.render(samples.data() + first, i - first);
                first = i;
                if (midi.lines().gate)
                    midiPriority = true;
                else if (machine.lines().gate)
                    midiPriority = false;
                voice.setLines(activeLines(), midiPriority ? midi.triggers() : machine.strobes());
                linesChanged = false;
            }
        }
        if (first < n)
            voice.render(samples.data() + first, n - first);
        if (muted)
            std::fill_n(samples.data(), n, 0.f);
        return samples.data();
    }

    void inspectCpu() {
        // Use the upstream snapshot API rather than editing the core to expose a CPU back door.
        const auto snapshot = machine.saveState();
        std::memcpy(&debugState, snapshot.data() + sizeof(uint32_t) + Machine::kRamNibbles,
                    sizeof(debugState));
    }
};

std::optional<Instrument> instrument;
}

extern "C" {

int la_init(int rate) {
    if (rate < 8000 || rate > 192000)
        return 0;
    instrument.emplace(rate);
    return 1;
}

float *la_render(int n) { return instrument ? instrument->render(n) : nullptr; }

void la_control(int index, int value) {
    if (instrument)
        instrument->setControl(index, value);
}

void la_tempo(double bpm) {
    if (instrument && std::isfinite(bpm))
        instrument->bpm = std::clamp(bpm, 40., 300.);
}

void la_mode(int position) {
    if (instrument && position >= 0 && position < 4)
        instrument->machine.setMode(Machine::Mode(position));
}

void la_track(int position) {
    if (instrument && position >= 0 && position < 7)
        instrument->machine.setTrack(position);
}

void la_key(int key, int down) {
    if (instrument && key >= 0 && key < int(Machine::Key::Count)) {
        instrument->machine.setKey(Machine::Key(key), down != 0);
        if (down && instrument->powered)
            instrument->muted = false;
    }
}

void la_run(int start) {
    if (instrument)
        instrument->run(start != 0);
}

void la_clock(int high) {
    if (instrument) {
        instrument->externalClock = high != 0;
        instrument->midiClockHigh = 0;
    }
}

void la_sync(int external) {
    if (instrument) {
        instrument->external = external != 0;
        instrument->externalClock = false;
        instrument->midiClockHigh = 0;
        instrument->samplesSinceClock = 0;
    }
}

void la_midi(int status, int a, int b) {
    if (instrument)
        instrument->midiEvent(status, a, b);
}

void la_panic() {
    if (instrument)
        instrument->panic();
}

uint8_t *la_ram() {
    if (!instrument)
        return nullptr;
    instrument->ramStage = instrument->machine.patternRam();
    return instrument->ramStage.data();
}

int la_set_ram(const uint8_t *data, int n) {
    if (!instrument || data != instrument->ramStage.data() || n != Machine::kRamNibbles)
        return 0;
    for (uint8_t value : instrument->ramStage)
        if (value > 15)
            return 0;
    instrument->machine.setPatternRam(data, n);
    return 1;
}

uint8_t *la_rom_buffer() { return instrument ? instrument->romStage.data() : nullptr; }

int la_load_rom() {
    if (!instrument)
        return 0;
    auto &s = *instrument;
    s.panic();
    if (!s.machine.setRom(s.romStage.data(), kRomSize))
        return 0;
    s.machine.powerOn();
    s.linesChanged = true;
    s.muted = false;
    s.midiPriority = false;
    return 1;
}

int la_state(int index) {
    if (!instrument)
        return 0;
    auto &s = *instrument;
    const auto &m = s.machine;
    const auto &lines = s.activeLines();
    switch (index) {
    case 0: return m.running();
    case 1: return m.dacCode();
    case 2: return s.powered && !s.muted && lines.gate;
    case 3: return lines.accent;
    case 4: return lines.slide;
    case 5: {
        int leds = 0;
        if (s.powered)
            for (int i = 0; i < int(Machine::Led::Count); ++i)
                if (m.led(Machine::Led(i)) >= .2f)
                    leds |= 1 << i;
        return leds;
    }
    case 6: return int(m.mode());
    case 7: return m.track();
    case 8: return lines.note;
    case 9: return int(m.strobes());
    case 10: return m.lines().gate;
    case 11: return m.lines().accent;
    case 12: return m.lines().slide;
    case 13: s.inspectCpu(); return s.debugState.pc;
    case 14: return int(m.ledMatrix());
    default: return 0;
    }
}

const uint8_t *la_cpu_ram() {
    if (!instrument)
        return nullptr;
    instrument->inspectCpu();
    return instrument->debugState.ram;
}

}
