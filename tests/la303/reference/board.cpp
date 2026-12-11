// SPDX-License-Identifier: GPL-3.0-only
// A black-box test host: every musical signal and every RAM write comes from Machine::tick.
#include "machine.h"
#include "tempoclock.h"
#include <cstring>
#include <fstream>
#include <iostream>
#include <iterator>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

using Machine = tb303::Machine;

int main(int argc, char **argv) {
    if (argc != 2 && argc != 3) return 2;
    const int rate = argc == 3 ? std::stoi(argv[2]) : 48000;
    if (rate < 48000 || rate > 1000000) return 2;
    std::ifstream file(argv[1], std::ios::binary);
    std::vector<uint8_t> rom{std::istreambuf_iterator<char>(file), {}};
    Machine board;
    if (!board.setRom(rom.data(), rom.size())) return 2;
    board.clearPatterns();
    tb303::TempoClock clock;
    int frame = 0, bpm = 120;
    bool external = false, capturing = false, clockLevel = false;
    auto advance = [&](int frames) {
        while (frames-- > 0) {
            const auto before = board.lines();
            const auto strobes = board.strobes();
            const bool level = external ? clockLevel : clock.advance(1.0 / rate, bpm, board.running());
            board.setClock(level);
            board.tick(rate);
            ++frame;
            if (!capturing) continue;
            const auto now = board.lines();
            if (board.strobes() != strobes)
                std::cout << "strobe " << frame << " " << board.dacCode() << " " << now.accent << "\n";
            if (before.gate != now.gate) std::cout << "gate " << frame << " " << now.gate << "\n";
            if (before.slide != now.slide) std::cout << "slide " << frame << " " << now.slide << "\n";
        }
    };
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream input(line);
        std::string op;
        input >> op;
        if (op.empty()) continue;
        int a = 0, b = 0, c = 0;
        if (op == "reset") board.powerOn();
        else if (op == "mark") {
            unsigned leds = 0;
            for (int l = 0; l < int(Machine::Led::Count); ++l)
                if (board.led(Machine::Led(l)) >= 0.3f) leds |= 1U << l;
            auto p = board.lines();
            std::cout << "mark " << frame << " " << board.dacCode() << " " << p.accent << " "
                      << p.slide << " " << p.gate << " " << leds << " ";
            // The upstream save format exposes RAM following its little-endian magic and XRAM.
            const auto snapshot = board.saveState();
            ucom43::Cpu::State cpu{};
            std::memcpy(&cpu, snapshot.data() + sizeof(uint32_t) + Machine::kRamNibbles, sizeof(cpu));
            for (auto v : cpu.ram) std::cout << "0123456789abcdef"[v & 15];
            std::cout << ' ';
            for (auto v : board.patternRam()) std::cout << "0123456789abcdef"[v & 15];
            std::cout << "\n";
        } else if (op == "pattern") {
            // Steps encode key, four flags, time value. This only seeds RAM for playback scenarios.
            int triplet;
            input >> a >> b >> c >> triplet;
            if (a < 0 || a > 3 || b < 0 || b > 1 || c < 0 || c > 7) return 2;
            std::vector<Machine::Step> steps;
            int k, f, t;
            while (input >> k >> f >> t) {
                Machine::Step s;
                s.key = uint8_t(k); s.down = f & 1; s.up = f & 2; s.accent = f & 4; s.slide = f & 8;
                s.time = Machine::Step::Time(t);
                steps.push_back(s);
            }
            board.writePattern(a, b, c, steps, triplet != 0);
        } else {
            if (!(input >> a)) return 2;
            if (op == "ticks") advance(a);
            else if (op == "mode") board.setMode(Machine::Mode(a));
            else if (op == "track") board.setTrack(a);
            else if (op == "key") {
                if (!(input >> b) || a < 0 || a >= int(Machine::Key::Count)) return 2;
                board.setKey(Machine::Key(a), b != 0);
            } else if (op == "run") board.setRun(a != 0);
            else if (op == "capture") capturing = a != 0;
            else if (op == "external") external = a != 0;
            else if (op == "clock") clockLevel = a != 0;
            else if (op == "bpm") bpm = a;
            else if (op == "ram") {
                if (!(input >> b) || a < 0 || a >= Machine::kRamNibbles) return 2;
                auto bytes = board.patternRam();
                bytes[size_t(a)] = uint8_t(b & 15);
                board.setPatternRam(bytes.data(), bytes.size());
            } else throw std::runtime_error("unknown stimulus " + op);
        }
    }
}
