/* SPDX-License-Identifier: GPL-3.0-only
 * Feed panel actions to an external, unmodified Lemus board and observe its bus outputs
 * and CPU memory. The native diagnostic APIs are used only by the analysis tools.
 */
#include "machine.h"

#include <cstdint>
#include <cstring>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
int readInt(int lo, int hi) {
    int value;
    if (!(std::cin >> value) || value < lo || value > hi)
        throw std::runtime_error("missing or out-of-range stimulus argument");
    return value;
}

template <typename Range>
void printNibbles(const Range &data) {
    for (uint8_t v : data)
        std::cout << "0123456789abcdef"[v & 15];
}

void snapshot(const tb303::Machine &board, const std::string &name, uint64_t frame) {
    const auto state = board.saveState();
    constexpr size_t cpuOffset = sizeof(uint32_t) + tb303::Machine::kRamNibbles;
    uint32_t version = 0;
    ucom43::Cpu::State cpu{};
    if (state.size() < cpuOffset + sizeof(cpu))
        throw std::runtime_error("short Lemus board snapshot");
    std::memcpy(&version, state.data(), sizeof(version));
    if (version != 0x33303301)
        throw std::runtime_error("unsupported Lemus board snapshot version");
    std::memcpy(&cpu, state.data() + cpuOffset, sizeof(cpu));

    const auto &lines = board.lines();
    std::cout << name << ' ' << frame << ' ' << cpu.pc << ' ' << board.dacCode()
              << ' ' << lines.gate << ' ' << lines.accent << ' ' << lines.slide << ' ';
    printNibbles(cpu.ram);
    std::cout << ' ';
    printNibbles(board.patternRam());
    std::cout << '\n';
}
} // namespace

int main(int argc, char **argv) {
    if (argc != 2) {
        std::cerr << "usage: observe firmware.bin < stimuli\n";
        return 2;
    }
    std::ifstream input(argv[1], std::ios::binary);
    std::vector<uint8_t> image{std::istreambuf_iterator<char>(input), {}};
    tb303::Machine board;
    if (!board.setRom(image.data(), image.size())) {
        std::cerr << "expected a readable 2048-byte firmware image\n";
        return 2;
    }
    board.powerOn();
    uint64_t frame = 0;
    bool trace = false;
    try {
        for (std::string op; std::cin >> op;) {
            if (op == "snap") {
                std::string name;
                if (!(std::cin >> name))
                    throw std::runtime_error("missing snapshot name");
                snapshot(board, name, frame);
            } else if (op == "trace") {
                trace = readInt(0, 1);
            } else if (op == "leds") {
                std::string name;
                if (!(std::cin >> name))
                    throw std::runtime_error("missing LED snapshot name");
                std::cout << name << ' ' << frame << ' ' << board.ledMatrix();
                for (int led = 0; led < int(tb303::Machine::Led::Count); ++led)
                    std::cout << ' ' << board.led(tb303::Machine::Led(led));
                std::cout << '\n';
            } else if (op == "boot") {
                board.powerOn();
            } else if (op == "key") {
                auto k = tb303::Machine::Key(readInt(0, int(tb303::Machine::Key::Count) - 1));
                board.setKey(k, readInt(0, 1));
            } else if (op == "mode") {
                board.setMode(tb303::Machine::Mode(readInt(0, 3)));
            } else if (op == "track") {
                board.setTrack(readInt(0, 6));
            } else if (op == "run") {
                board.setRun(readInt(0, 1));
            } else if (op == "clock") {
                board.setClock(readInt(0, 1));
            } else if (op == "set") {
                const auto address = size_t(readInt(0, tb303::Machine::kRamNibbles - 1));
                auto ram = board.patternRam();
                ram[address] = uint8_t(readInt(0, 15));
                board.setPatternRam(ram.data(), ram.size());
            } else if (op == "frames") {
                const int frames = readInt(0, 0x7fffffff);
                for (int i = 0; i < frames; ++i) {
                    const bool changed = board.tick(48000);
                    ++frame;
                    if (trace && changed) {
                        auto &lines = board.lines();
                        std::cout << "event " << frame << ' ' << board.strobes()
                                  << ' ' << board.dacCode() << ' ' << lines.gate
                                  << ' ' << lines.accent << ' ' << lines.slide << '\n';
                    }
                }
            } else {
                throw std::runtime_error("unknown stimulus " + op);
            }
        }
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 2;
    }
}
