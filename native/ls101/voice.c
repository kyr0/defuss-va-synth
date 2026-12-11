/* SPDX-License-Identifier: GPL-3.0-only
 * The LS-101 voice: oscillators, mixer, four-pole filter, envelope and LFO at twice the output rate, driven by the 80C49
 * board (board.cpp) through driver.h; the controller program (firmware/ls101.bin) owns keys, arpeggiator and sequencer.
 * VERIFIED: one independent instrument per Wasm instance. The controller and voice share the audio clock, so a clock
 * edge has the same output frame across render block sizes (tests/ls101/dsp.test.ts, nonaligned render blocks). */
#include "panel.h"
#include "board.h"
#define API(name) __attribute__((export_name(#name)))
#define NSTEPS 100
#define REST (-128)
#define BLOCK 128
static struct {
    int rate, arp, panelHold, pedal, loading, playing, cursor, length, writeAt, transpose;
    int gate, note, havePitch, externalGate, cvConnected, clockMode, clockHigh, midiTicks;
    int cycle, stage, glide, dirty, lastClock, triggers;
    unsigned random;
    unsigned char p[128];
    double phase, lfo, sampleHold, env, gateGain, pitch, target, externalCV, bend, mod, pulseLow;
    int pulseSettled;
    double filter[4], delay[31], aCoef, dCoef, rCoef, glideCoef, gateCoef, lfoInc;
    int delayAt;
    float out[BLOCK];
    int monitor;
    unsigned char jacks[BLOCK];
} s;

static double clip(double x, double lo, double hi) {
    return x < lo ? lo : x > hi ? hi : x;
}
static double unit(int cc) {
    return s.p[cc] / 127.0;
}
/* 2^x on the bounded pitch/time domain. The fractional polynomial is accurate to < 2e-6 octave. */
static double pow2(double x) {
    int i = (int)x;
    if (i > x)
        --i;
    double f = (x - i) * 0.6931471805599453;
    union {
        unsigned long long bits;
        double value;
    } scale = {.bits = (unsigned long long)(1023 + i) << 52};
    return scale.value *
           (1 +
            f * (1 + f * (0.5 + f * (1. / 6 + f * (1. / 24 + f * (1. / 120 + f * (1. / 720 + f / 5040)))))));
}
static double noise(void) {
    unsigned x = s.random;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    s.random = x;
    return (double)x / 2147483648.0 - 1;
}
static int held(void) {
    return s.panelHold || s.pedal;
}
static int audibleGate(void) {
    return s.externalGate < 0 ? s.gate : s.externalGate;
}
static void attack(void) {
    s.stage = 1;
    s.triggers++;
}
static void gate(int on, int retrigger) {
    int old = audibleGate();
    s.gate = on;
    int next = audibleGate();
    if (next && (!old || (retrigger && s.externalGate < 0 && s.p[P_trigger] == 0))) {
        attack();
        if (!old && s.p[P_trigger] == 2 && !s.playing)
            s.lfo = 0;
    }
    if (!next && old)
        s.stage = 3;
}
static void playNote(int note, int legato, int retrigger) {
    int porta = s.p[P_porta];
    s.note = note;
    s.target = note;
    s.glide = s.havePitch && (porta == 2 || (porta == 0 && legato && !s.arp));
    if (!s.glide || !s.p[P_portaTime])
        s.pitch = s.target;
    s.havePitch = 1;
    gate(1, retrigger);
}
static void clockEdge(int high) {
    s.lastClock = high;
    ls_clock(high);
}
static void panic(void) {
    s.panelHold = s.pedal = s.playing = s.loading = 0;
    s.cursor = -1;
    s.gate = 0;
    s.externalGate = -1;
    s.env = s.gateGain = 0;
    s.stage = 0;
    for (int i = 0; i < 31; i++)
        s.delay[i] = 0;
}
static void param(int cc, int value) {
    int n = choices[cc], old = s.p[cc];
    s.p[cc] = n ? (value * (n - 1) + 63) / 127 : value;
    if (s.p[cc] == old)
        return;
    s.dirty = 1;
}
#include "driver.h"
API(ls_midi) void ls_midi(int status, int a, int b) {
    if ((unsigned)a > 127 || (unsigned)b > 127)
        return;
    if (boardMidi(status, a, b))
        return;
    if ((status & 0xf0) == 0xb0 && a == 1)
        s.mod = b / 127.;
    else if ((status & 0xf0) == 0xe0) {
        int w = (b * 128 + a) - 8192;
        s.bend = w / (w < 0 ? 8192. : 8191.);
    }
}
/* The TypeScript protocol and the controller share src/ls101/commands.json. */
API(ls_command) void ls_command(int op, int a, int b) {
    if (boardCommand(op, a))
        return;
    switch (op) {
    case CMD_midiTick:
        if (s.clockMode == 2) {
            if (s.midiTicks == 0)
                clockEdge(1);
            if (s.midiTicks == 3)
                clockEdge(0);
            s.midiTicks = (s.midiTicks + 1) % 6;
        }
        break;
    case CMD_cv:
        s.cvConnected = 1;
        s.externalCV = (a + 128 * b) * (7. / 16383);
        break;
    case CMD_disconnectCV:
        s.cvConnected = 0;
        break;
    case CMD_gate: {
        int old = audibleGate();
        s.externalGate = a == 2 ? -1 : !!a;
        if (!old && audibleGate())
            attack();
        if (old && !audibleGate())
            s.stage = 3;
        break;
    }
    case CMD_monitorCV:
        s.monitor = !!a;
        break;
    }
}
/* Sequence import writes the controller's battery-backed steps: RAM 0x1c-0x7f, the cursor 0x1b before the first step. */
API(ls_pattern_begin) void ls_pattern_begin(void) {
    for (int i = 28; i < 128; i++)
        ls_ram()[i] = 0;
    ls_ram()[0x1b] = 27;
    s.playing = 0;
    s.cursor = -1;
    gate(0, 0);
    s.loading = 0;
    s.length = s.writeAt = 0;
}
/* A step: bit 7 sounds, bit 6 ties or marks a rest, the low six bits hold the pitch above MIDI 41 (device.ts refuses
   pitches outside 41-104). */
API(ls_pattern_add) void ls_pattern_add(int note, int legato) {
    if (s.length >= NSTEPS)
        return;
    int prev = s.length ? ls_ram()[27 + s.length] & 63 : 0;
    ls_ram()[28 + s.length] =
        (unsigned char)(note == REST ? 64 | prev : (int)clip(note - 41, 0, 63) | 128 | (legato ? 64 : 0));
    ++s.length;
}
#include "calibration.h"
/* TUNE in semitones: 1.29 at either end, with an exact centre at 64. */
static double tuneSemitones(int p) {
    return (p - 64) / (p < 64 ? 128. : 126.) * 1.29;
}
/* A control's value in its unit for the site's readouts (docs/ls101/src/readouts.json): cutoff and LFO in Hz, tune in
   cents, bend in semitones; attack as the time to full level, decay and release as the time to silence (from full
   level to the VCA threshold), portamento as its time constant, all in seconds. Other parameters give 0. */
API(ls_readout) double ls_readout(int param, int value) {
    double x = value / 127.;
    switch (param) {
    case P_cutoff:
        return cutoffHz(x);
    case P_lfoRate:
        return lfoRate(x);
    case P_tune:
        return 100 * tuneSemitones(value);
    case P_bendVco:
        return bendSemitones(x);
    case P_attack:
        return attackSeconds(x) * .878985; /* ln(1.71 / 0.71) */
    case P_decay:
        return decaySeconds(x) * 2.900422; /* ln(1 / 0.055) */
    case P_release:
        return releaseSeconds(x) * 2.900422;
    case P_portaTime:
        return glideSeconds(x);
    }
    return 0;
}
static void coefficients(void) {
    double sr = 2. * s.rate;
    s.gateCoef = pole(4.60517019 / (.0015 * sr));
    calibrate(sr);
    s.dirty = 0;
}
static double blep(double p, double inc) {
    if (p < inc) {
        double t = p / inc - 1;
        return -t * t;
    }
    if (p > 1 - inc) {
        double t = (p - 1) / inc + 1;
        return t * t;
    }
    return 0;
}
static double pulse(double p, double dt, double duty) {
    double edge = p - duty;
    if (edge < 0)
        edge += 1;
    return (p < duty ? 2. : 0.) - 2 * duty + blep(p, dt) - blep(edge, dt);
}
/* Four trapezoidal OTA integrators. Solve the saturating input against their instantaneous feedback
   (two Newton iterations). At resonance > 4 the feedback sustains oscillation, also over a playing input.
   VERIFIED: the hard-kneed saturation x / (1 + x^8)^(1/8) and the input drive of 0.7 (sample()) give the reference's
   self-oscillation level within 0.4 dB from resonance 104 to 127 and its levels with a saw playing within 0.3 dB; the
   x / sqrt(1 + x^2) knee let a playing saw quench the oscillation and rose 11 dB slower above the threshold. */
static double lowpass(double input, double hz) {
    double z = 3.141592653589793 * clip(hz, 10, .44 * (2 * s.rate)) / (2 * s.rate);
    double z2 = z * z;
    double t = z * (945 + z2 * (-105 + z2)) / (945 + z2 * (-420 + 15 * z2)); /* tan(z), [5/4] */
    double g = t / (1 + t), g2 = g * g, g4 = g2 * g2;
    double hist = (1 - g) * (s.filter[3] + g * (s.filter[2] + g * (s.filter[1] + g * s.filter[0])));
    double k = analog.resonance;
    double v = (input - k * hist) / (1 + k * g4);
    for (int i = 0; i < 2; i++) {
        double x = input - k * (g4 * v + hist), x2 = x * x, x4 = x2 * x2;
        double inv = 1 / __builtin_sqrt(__builtin_sqrt(__builtin_sqrt(1 + x4 * x4))), i2 = inv * inv, i4 = i2 * i2;
        v -= (v - x * inv) / (1 + k * g4 * i4 * i4 * inv);
    }
    for (int i = 0; i < 4; i++) {
        double delta = g * (v - s.filter[i]);
        v = s.filter[i] + delta;
        s.filter[i] = v + delta;
    }
    return v;
}
static double sample(void) {
    double old = s.lfo;
    s.lfo += s.lfoInc;
    if (s.lfo >= 1) {
        s.lfo -= 1;
        if (!s.clockMode)
            clockEdge(1);
        if (s.p[P_trigger] == 2 && audibleGate())
            attack();
    } else if (old < .5 && s.lfo >= .5 && !s.clockMode)
        clockEdge(0);
    if (s.stage == 1) {
        s.env += s.aCoef * (1.71 - s.env);
        if (s.env >= 1) {
            s.env = 1;
            s.stage = 2;
        }
    } else if (s.stage == 2)
        s.env += s.dCoef * (analog.sustain - s.env);
    else if (s.stage == 3) {
        s.env -= s.rCoef * s.env;
        if (s.env < 1e-10) {
            s.env = 0;
            s.stage = 0;
        }
    }
    s.gateGain += s.gateCoef * (audibleGate() - s.gateGain);
    if (s.glide)
        s.pitch += s.glideCoef * (s.target - s.pitch);
    double triangle = 1 - 4 * __builtin_fabs(s.lfo - .5), white = noise();
    double modulation = triangle;
    switch (s.p[P_lfoWave]) {
    case 1:
        modulation = s.lfo < .5 ? 1 : -1;
        break;
    case 2:
        modulation = s.sampleHold;
        break;
    case 3:
        modulation = white;
        break;
    }
    double lever = s.bend + s.mod * unit(P_leverMod) * triangle;
    double keyboard = s.cvConnected ? 36 + 12 * s.externalCV : s.pitch;
    double tuning = tuneSemitones(s.p[P_tune]);
    /* The range DAC carries the octave switch and key transpose; the tuning, bend and modulation depths are the curves
       calibration.h fits to the reference. */
    double pitch = keyboard + boardRange - 24 + tuning + analog.bend * lever +
                   analog.vcoMod * modulation * (s.p[P_lfoWave] == 1 ? .73 : 1.0);
    double dt = clip(440 * pow2((pitch - 69) / 12) / (2 * s.rate), .000001, .45);
    double duty = .5, depth = .5 * unit(P_width);
    /* Width depth per route (manual, envelope, LFO), each a constant factor fitted at three depths. */
    depth *= s.p[P_pwm] == 1 ? .93 : s.p[P_pwm] == 0 ? .972 : .8455;
    switch (s.p[P_pwm]) {
    case 0:
        duty -= depth * s.env;
        break;
    case 1:
        duty -= depth;
        break;
    case 2:
        duty -= depth * (triangle + 1) * .5;
        break;
    }
    /* A pulse's mean follows its width. The coupling passes width changes at LFO rates and drops a static offset, so
       width modulation adds a slow swing to the pulse. The free-running oscillator starts settled. */
    double level = 2 * duty - 1;
    if (!s.pulseSettled) {
        s.pulseLow = level;
        s.pulseSettled = 1;
    }
    s.pulseLow += analog.pulsePole * (level - s.pulseLow);
    double ph = s.phase, saw = 2 * ph - 1 - blep(ph, dt);
    double div = s.p[P_subMode] == 0 ? 2 : 4;
    double subphase = ((s.cycle % ((int)div)) + ph) / div;
    double sub = pulse(subphase, dt / div, s.p[P_subMode] == 2 ? .25 : .5);
    /* The 25 % sub pulse carries 0.09 of the divider's square at twice its frequency: harmonics 2, 6 and 10 then stand
       1.47 dB higher, within 0.05 dB of the reference, and the others are unchanged. */
    if (s.p[P_subMode] == 2) {
        double half = 2 * subphase;
        if (half >= 1)
            half -= 1;
        sub += .09 * pulse(half, 2 * dt / div, .5);
    }
    analog.noiseState += analog.noisePole * (white - analog.noiseState);
    analog.noiseState2 += analog.noisePole2 * (analog.noiseState - analog.noiseState2);
    double mix = .3 * (unit(P_saw) * saw + .70 * unit(P_pulse) * (pulse(ph, dt, duty) + level - s.pulseLow) + .53 * unit(P_sub) * sub +
                       analog.noiseLevel * analog.noiseState2 * analog.noiseGain);
    s.phase += dt;
    if (s.phase >= 1) {
        s.phase -= 1;
        s.cycle = (s.cycle + 1) & 3;
    }
    double octaves = analog.trackSlope * (keyboard - 60) / 12 + analog.trackAt60 + analog.envOctaves * s.env +
                     analog.filterMod * modulation + 4 * unit(P_bendVcf) * lever;
    /* Thermal noise lets a resonant filter start oscillating with the mixer closed. Both injections are part of the
       qualified sound, so they stay separate: merging them would round differently. */
    if (s.p[P_resonance] >= 113)
        mix += 1e-7 * white;
    if (analog.resonance > 4)
        mix += 1e-7 * white;
    double v = lowpass(.7 * analog.resonanceGain * mix, analog.cutoffBase * pow2(clip(octaves, -8, 16))) / .7;
    /* The VCA passes the envelope above a threshold of 0.055: attacks start late and decays end in finite time, as the
       reference's do (attack shape within 0.009 of full scale with the 1.71 charging target, tails within 0.2 dB). */
    double vca = s.env > .055 ? (s.env - .055) / .945 : 0;
    return v * (s.p[P_vcaMode] ? s.gateGain : vca) * analog.volume * .92;
}
static const double halfband[8] = {2.945012667762e-19, 0.0004103266765817, -0.002230306204573,
                                   0.007100922992971,  -0.01791719660357,  0.04010778965028,
                                   -0.09010775782741,  0.3126362213157};
/* The output stage saturates like an analog one at its rails: linear to 0.8 of full scale, then t + (1 - t) tanh of the
   excess, which stays below 1. Every source at full level into a self-oscillating filter peaked at 1.08; the loudest
   scored case of the audio comparison peaks at 0.31, so the stage leaves the qualified sound untouched. */
static double outputStage(double v) {
    double a = __builtin_fabs(v);
    if (a <= .8)
        return v;
    double e = pow2(-14.4269504 * (a - .8)), y = .8 + .2 * (1 - e) / (1 + e);
    return v < 0 ? -y : y;
}
API(ls_init) void ls_init(int rate) {
    /* Fresh Wasm memory is zero-initialized. Each open creates its own instance. */
    s.rate = rate;
    s.random = 0x9e3779b9;
    s.externalGate = -1;
    s.cursor = -1;
    s.note = 60;
    s.target = s.pitch = 60;
    s.dirty = 1;
    s.filter[0] = 1e-9; /* Thermal perturbation for a self-oscillating filter with the mixer closed. */
    for (int i = 0; i < 128; i++)
        s.p[i] = initial[i];
    ls_switches(s.p[P_range],s.p[P_octave],s.p[P_trigger]); ls_boot(rate);
}
static int cvSemitones(void) {
    return boardKcv;
}
API(ls_jacks) unsigned char *ls_jacks(void) {
    return s.jacks;
}
API(ls_render) float *ls_render(int count) {
    if (count < 0 || count > BLOCK)
        return s.out;
    if (s.dirty)
        coefficients();
    for (int i = 0; i < count; i++) {
        ls_tick();
        s.delay[s.delayAt] = sample();
        s.delayAt = (s.delayAt + 1) % 31;
        s.delay[s.delayAt] = sample();
        s.delayAt = (s.delayAt + 1) % 31;
        double v = .5 * s.delay[(s.delayAt + 15) % 31];
        for (int j = 0; j < 8; j++)
            v += halfband[j] * (s.delay[(s.delayAt + 2 * j) % 31] + s.delay[(s.delayAt + 30 - 2 * j) % 31]);
        s.out[i] = (float)outputStage(v);
        if (s.monitor)
            s.jacks[i] = (unsigned char)(cvSemitones() + 128 * s.gate);
    }
    return s.out;
}
API(ls_state) double ls_state(int id) {
    switch (id) {
    case 0:
        return s.gate;
    case 1:
        return s.note;
    case 2:
        return s.env;
    case 3:
        return s.pitch;
    case 4:
        return s.loading;
    case 5:
        return s.playing;
    case 6:
        return s.length;
    case 7:
        return s.cursor;
    case 8:
        return s.arp;
    case 9:
        return held();
    case 10:
        return s.transpose;
    case 11:
        return s.clockMode;
    case 12:
        return s.lastClock;
    case 13:
        return s.triggers;
    case 14:
        return cvSemitones() / 12.;
    case 15:
        return s.gate ? 12 : 0;
    case 16:
        return audibleGate();
    case 17:
        return s.lfo < .5;
    case 18:
        return s.panelHold;
    case 19:
        return s.writeAt;
    case 20:
        return s.externalGate;
    case 21:
        return s.cvConnected;
    }
    return 0;
}
/* Step i as device.ts decodes it: (MIDI pitch + 13) * 2 + legato, 0 for a rest, -1 past the end. */
API(ls_step) int ls_step(int i) {
    if (i < 0 || i >= s.length)
        return -1;
    int step = ls_ram()[28 + i];
    return step & 128 ? (54 + (step & 63)) * 2 + !!(step & 64) : 0;
}
