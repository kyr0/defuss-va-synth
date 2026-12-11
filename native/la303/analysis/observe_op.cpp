/* SPDX-License-Identifier: GPL-3.0-only
 * Single-step synthetic instructions on the independent uCOM-43 core for
 * comparison against the offline decoder. No musical program is needed.
 */
#include "ucom43.h"

#include <array>
#include <cstdint>
#include <iostream>

class IdleBus final : public ucom43::Bus {
    uint8_t read(int) override { return 0; }
    void write(int, uint8_t) override {}
};

int main() {
    IdleBus bus;
    ucom43::Cpu cpu(bus);
    std::array<uint8_t, 0x800> rom{};
    cpu.setRom(rom.data(), int(rom.size()));
    int pc, op, immediate, acc, skip;
    while (std::cin >> pc >> op >> immediate >> acc >> skip) {
        if (pc < 0 || pc >= int(rom.size()) || op < 0 || op > 255 ||
            immediate < 0 || immediate > 255 || acc < 0 || acc > 15 ||
            (skip != 0 && skip != 1))
            return 2;
        rom[pc] = uint8_t(op);
        // Distinguish a flat-PC operand fetch from wrapping within each 256-byte block.
        rom[(pc + 1) & 0x7ff] = uint8_t(~immediate);
        rom[(pc & 0x700) | ((pc + 1) & 0xff)] = uint8_t(immediate);
        ucom43::Cpu::State state{};
        state.pc = uint16_t(pc);
        state.acc = uint8_t(acc);
        state.skip = uint8_t(skip);
        state.stack[0] = 0x36c;
        cpu.load(state);
        const int cycles = cpu.run(1);
        cpu.save(state);
        std::cout << state.pc << ' ' << cycles << ' ' << int(state.skip)
                  << ' ' << int(state.acc) << ' ' << state.stack[0]
                  << ' ' << int(state.dpl) << ' ' << int(state.dph)
                  << ' ' << state.timerLeft << '\n';
    }
    return std::cin.eof() ? 0 : 2;
}
