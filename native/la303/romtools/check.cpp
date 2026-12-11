/* SPDX-License-Identifier: GPL-3.0-only
 * Compare the compiler's input instruction stream with the linked ROM. Advance
 * panel inputs on TIT polling boundaries so ROM layout cannot change stimuli.
 * The native Lemus CPU executes the data-path instructions on both sides.
 */
#include "ucom43.h"

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <vector>

namespace {
uint32_t mix(uint32_t x) {
    x ^= x >> 16;
    x *= 0x7feb352d;
    x ^= x >> 15;
    x *= 0x846ca68b;
    return x ^ (x >> 16);
}

struct Bus final : ucom43::Bus {
    explicit Bus(unsigned seed) : seed(seed) {
        for (unsigned i = 0; i < ram.size(); i++)
            ram[i] = mix(seed + i) & 15;
    }
    const unsigned seed;
    unsigned poll = 0;
    std::array<uint8_t, 16> pins{};
    std::array<uint8_t, 3072> ram{};
    unsigned address = 0;
    std::vector<uint16_t> io;

    uint8_t read(int port) override {
        const unsigned column = pins[ucom43::H] ^ 15u;
        uint8_t value = 0;
        if (port == ucom43::A && column == 0) {
            value = (poll / 89 % 4 != 0) | ((poll / 7 % 13 < 2) << 1) | ((poll / 3 % 2) << 3);
        } else if (port == ucom43::A || port == ucom43::B) {
            // Held contacts last for several scan rounds. Exercise every mode and dial position.
            const uint32_t buttons = mix(seed + 47 * (poll / 11) + 71 * column);
            value = (buttons % 7 < 2) ? uint8_t(1u << (buttons >> 8 & 3)) : 0;
            if (port == ucom43::A && column == 1) value = (value & 12) | (poll / 117 % 4);
            if (port == ucom43::A && column == 2) value = (poll / 109 + seed) % 7;
        } else if (port == ucom43::C && pins[ucom43::E] >= 4 && !(pins[ucom43::I] & 1)) {
            value = ram[address];
        }
        io.push_back(uint16_t(0x100 | port << 4 | value));
        return value;
    }
    void write(int port, uint8_t value) override {
        pins[port] = value;
        io.push_back(uint16_t(port << 4 | value));
        if (pins[ucom43::E] >= 4) {
            if (pins[ucom43::I] & 1) ram[address] = pins[ucom43::C];
            else address = (pins[ucom43::E] - 4) * 256u + pins[ucom43::F] * 16u + pins[ucom43::D];
        }
    }
};

struct SourceOp {
    int opcode;
    int argument;
    int target; // virtual instruction index, or -1 for a native data-path op
};

struct FlatProgram {
    FlatProgram(Bus &bus, const std::vector<SourceOp> &ops) : cpu(bus), ops(ops), covered(ops.size()) {
        cpu.setRom(tile.data(), int(tile.size()));
    }
    ucom43::Cpu cpu;
    const std::vector<SourceOp> &ops;
    std::array<uint8_t, 2> tile{};
    std::vector<bool> covered;
    size_t pc = 0;
    std::vector<size_t> stack;
    int opcode() const { return ops.at(pc).opcode; }

    void step() {
        const auto &op = ops.at(pc);
        covered[pc] = true;
        ucom43::Cpu::State state{};
        cpu.save(state);
        const bool skipped = state.skip;
        // Put this virtual instruction at physical zero for a native single step.
        // Our separate return stack counts instructions independent of byte addresses.
        state.pc = 0;
        cpu.load(state);
        tile[0] = uint8_t(op.opcode);
        tile[1] = uint8_t(op.argument);
        cpu.run(1);
        ++pc;
        if (skipped) return;
        if (op.target >= 0) {
            if (op.opcode == 0xa8) stack.push_back(pc);
            pc = size_t(op.target);
        } else if (op.opcode == 0x48 || op.opcode == 0x49) {
            if (stack.empty()) throw std::runtime_error("unbalanced source return");
            pc = stack.back();
            stack.pop_back();
        }
    }
};

struct LinkedProgram {
    LinkedProgram(Bus &bus, const std::vector<uint8_t> &rom) : cpu(bus), rom(rom) {
        cpu.setRom(rom.data(), int(rom.size()));
    }
    ucom43::Cpu cpu;
    const std::vector<uint8_t> &rom;
    int opcode() const { return rom.at(cpu.pc()); }
    void step() { cpu.run(1); }
};

template <typename Program> void reachPoll(Program &program) {
    for (unsigned i = 0; i < 100000; ++i) {
        if (program.opcode() == 0x03) {
            ucom43::Cpu::State state{};
            program.cpu.save(state);
            if (!state.skip) return;
        }
        program.step();
    }
    throw std::runtime_error("did not return to input polling");
}

template <typename Program> void seedCpu(Program &program, unsigned seed) {
    ucom43::Cpu::State state{};
    for (unsigned i = 0; i < sizeof(state.ram); ++i) state.ram[i] = mix(5 * seed + i) & 15;
    program.cpu.load(state);
}

template <typename Program> void fire(Program &program) {
    program.cpu.setInt(true);
    program.cpu.setInt(false);
    program.step();
}
} // namespace

int main(int argc, char **argv) {
    if (argc != 3) {
        std::cerr << "usage: check instruction-stream.txt firmware.bin\n";
        return 2;
    }
    std::ifstream source(argv[1]);
    std::vector<SourceOp> ops;
    SourceOp op{};
    while (source >> op.opcode >> op.argument >> op.target) ops.push_back(op);
    std::ifstream file(argv[2], std::ios::binary);
    std::vector<uint8_t> image{std::istreambuf_iterator<char>(file), {}};
    if (ops.empty() || image.size() != 2048) return 2;
    std::vector<bool> all(ops.size());
    size_t events = 0;
    for (unsigned seed = 0; seed < 16; ++seed) {
        Bus a(seed), b(seed);
        FlatProgram flat(a, ops);
        LinkedProgram packed(b, image);
        seedCpu(flat, seed);
        seedCpu(packed, seed);
        for (unsigned poll = 0; poll < 4096; ++poll) {
            a.poll = b.poll = poll;
            reachPoll(flat);
            reachPoll(packed);
            if (a.io != b.io || a.ram != b.ram || std::memcmp(flat.cpu.ram(), packed.cpu.ram(), 128)) {
                std::cerr << "semantic mismatch, seed " << seed << " poll " << poll
                          << " source instructions " << flat.pc << " physical PC " << packed.cpu.pc()
                          << " I/O counts " << a.io.size() << '/' << b.io.size() << '\n';
                return 1;
            }
            events += a.io.size();
            a.io.clear(); b.io.clear();
            fire(flat); fire(packed);
        }
        for (size_t i = 0; i < all.size(); ++i) all[i] = all[i] || flat.covered[i];
    }
    std::cout << "65536 matched polling intervals, " << events
              << " identical port transactions, "
              << std::count(all.begin(), all.end(), true) << '/' << all.size()
              << " original instruction entries exercised\n";
}
