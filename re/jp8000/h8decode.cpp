// Decode every even address of an LT-8000 flash image with the vendored H8S disassembler (Gearmulator's
// H8S<false,true>, the decoder the emulator itself runs) and print one record per address:
//   <addr hex> <length> <text>
// Length 0 marks an encoding the decoder rejects. re/jp8000/h8map.ts builds the control-flow listing from this table.
// Usage: h8decode ROM > table.tsv
// VERIFIED: reusing the emulator's decoder (not GNU objdump) lists exactly the instructions the emulation runs, and
// decoding every even address lets the flow pass pick instruction starts; a linear objdump sweep desyncs in data.
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

// The decoder prints each instruction with printf/vprintf. Collect that text instead of writing it.
static std::string g_text;
static int capture_vprintf(const char* format, va_list args) {
  char buffer[256];
  const int n = std::vsnprintf(buffer, sizeof buffer, format, args);
  g_text += buffer;
  return n;
}
static int capture_printf(const char* format, ...) {
  va_list args; va_start(args, format);
  const int n = capture_vprintf(format, args);
  va_end(args);
  return n;
}
#define printf capture_printf
#define vprintf capture_vprintf
#include "h8s/h8s.hpp"
#undef printf
#undef vprintf

namespace {
struct Decoder : H8SDisassembler {
  // handle_instr is public; the disassembler never executes, so registers and devices stay untouched.
  int decode(int address) { return pcoff(handle_instr(makepc(address))) - address; }
};
}

int main(int argc, char** argv) {
  if (argc != 2) { std::fprintf(stderr, "usage: h8decode ROM\n"); return 2; }
  FILE* f = std::fopen(argv[1], "rb");
  if (!f) { std::perror(argv[1]); return 1; }
  std::vector<uint8_t> rom(1 << 20);
  const size_t size = std::fread(rom.data(), 1, rom.size(), f);
  std::fclose(f);
  if (size != 524288) { std::fprintf(stderr, "expected a 524288-byte image, got %zu\n", size); return 1; }
  auto decoder = std::make_unique<Decoder>();
  decoder->loadmem(rom.data(), static_cast<uint32_t>(size), 0);

  for (int address = 0; address < static_cast<int>(size); address += 2) {
    g_text.clear();
    const int length = decoder->decode(address);
    // A record is "addr:\tOP\tparams\n"; keep the mnemonic and operands, one line.
    const size_t body = g_text.find('\t');
    const bool valid = body != std::string::npos && g_text.find("INVALID") == std::string::npos && length > 0 && length <= 10;
    std::string line = valid ? g_text.substr(body + 1) : std::string();
    while (!line.empty() && (line.back() == '\n' || line.back() == ' ')) line.pop_back();
    for (char& c : line) if (c == '\n' || c == '\t') c = ' ';
    std::printf("%06x\t%d\t%s\n", address, valid ? length : 0, line.c_str());
  }
  return 0;
}
