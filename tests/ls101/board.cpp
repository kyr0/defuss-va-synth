// Drive a real 2 KiB ROM through Lemus' unmodified MCS-48 CPU and its model of the original
// instrument's board wiring.
#include "sh101/core/machine.h"
#include <algorithm>
#include <array>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <sstream>
#include <string>
#include <vector>

int main(int argc, char **argv) {
  if (argc != 2)
    return 2;
  std::ifstream file(argv[1], std::ios::binary);
  std::vector<uint8_t> image((std::istreambuf_iterator<char>(file)), {});
  sh101::Machine board;
  if (!board.setRom(image.data(), image.size()))
    return 2;
  std::string line;
  while (std::getline(std::cin, line)) {
    std::istringstream in(line);
    std::string op;
    int a = 0, b = 0;
    in >> op >> a >> b;
    if (op == "new") {
      std::array<uint8_t, 128> ram{};
      board.setRam(ram.data(), ram.size());
      for (int i = 0; i < 32; ++i)
        board.setKey(i, false);
      for (int i = 0; i < 7; ++i)
        board.setButton(sh101::Machine::Button(i), false);
      board.setRange(sh101::Range::Ft8);
      board.setTranspose(sh101::Transpose::Mid);
      board.setTrigger(sh101::Trigger::GateTrig);
      board.setClock(false);
      board.setHoldPedal(false);
    } else if (op == "boot")
      board.powerOn();
    else if (op == "key")
      board.setKey(a, b != 0);
    else if (op == "button")
      board.setButton(sh101::Machine::Button(a), b != 0);
    else if (op == "range")
      board.setRange(sh101::Range(a));
    else if (op == "trigger")
      board.setTrigger(sh101::Trigger(a));
    else if (op == "register")
      board.setTranspose(sh101::Transpose(a));
    else if (op == "pedal")
      board.setHoldPedal(a != 0);
    else if (op == "clock")
      board.setClock(a != 0);
    else if (op == "ms")
      board.run(a / 1000.);
    else if (op == "write") {
      auto ram = board.ram();
      ram.at(a) = static_cast<uint8_t>(b);
      board.setRam(ram.data(), ram.size());
    } else if (op == "boundary") {
      auto frame = board.loops();
      for (int us = 0; us < 20000 && board.loops() == frame; ++us)
        board.run(.000001);
      if (board.loops() == frame)
        return 3;
    } else if (op == "time") {
      std::cout << board.cycles() << ' ' << int(board.p2()) << ' '
                << board.lines().kcv << '\n';
    } else if (op == "snap") {
      auto x = board.lines();
      auto ram = board.ram();
      int leds = 0;
      for (int i = 0; i < 7; ++i)
        leds |= int(board.ledOn(sh101::Machine::Led(i))) << i;
      std::cout << x.kcv << ' ' << x.range << ' ' << x.random << ' ' << x.gate
                << ' ' << x.portaOff << ' ' << x.clkRst << ' ' << leds << ' ';
      for (uint8_t v : ram)
        std::cout << std::hex << std::setw(2) << std::setfill('0') << int(v);
      std::cout << std::dec << '\n';
    } else {
      std::cerr << "Unknown action " << op << '\n';
      return 2;
    }
  }
}
