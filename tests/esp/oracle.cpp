// Build only for tests. This uses the exact patched upstream chip and its original interpreter.
#include <array>
#include <algorithm>
#include <cstring>
#include <cmath>
#include <cstdint>
#include <emscripten.h>
#define protected public
#include "esp.hpp"
#undef protected

using Chip = ESP<17>;
extern "C" {
EMSCRIPTEN_KEEPALIVE Chip* chip_open() { return new Chip; }
EMSCRIPTEN_KEEPALIVE void chip_close(Chip* c) { delete c; }
EMSCRIPTEN_KEEPALIVE void chip_program(Chip* c, unsigned core, unsigned at, unsigned word) {
    c->writePMem32(core*1024+at,word);
}
EMSCRIPTEN_KEEPALIVE void chip_byte(Chip* c, unsigned at, unsigned value) { c->writePMem(at,value); }
EMSCRIPTEN_KEEPALIVE void chip_uc(Chip* c, unsigned at, unsigned value) { c->writeuC(at,value); }
EMSCRIPTEN_KEEPALIVE void chip_reset(Chip* c) { c->reset(); }
// Forces an ERAM transaction state that no compiled schedule predicts.
EMSCRIPTEN_KEEPALIVE void chip_eram(Chip* c, unsigned pcCommit, unsigned mode, unsigned address) {
    auto& e = c->shared.eram;
    e.eramActiveCurrent = true; e.eramPCCommit = pcCommit; e.eramModeCurrent = mode; e.eramEffectiveAddr = address;
}
// IRAM and GRAM only ever hold 24-bit values on the device: every writer clamps, sign-extends or masks to 24 bits
// (ESPCore::step, the board transfers), and the compiler relies on it. Seeds are reachable states.
static int32_t se24(int32_t v) { return static_cast<int32_t>(static_cast<uint32_t>(v) << 8) >> 8; }
EMSCRIPTEN_KEEPALIVE void chip_set(Chip* c, unsigned index, int32_t value) {
    c->writeIRAM0(se24(value),index);c->writeIRAM1(se24(~value),index);c->writeGRAM(se24(value ^ 0x321056),index);
}
EMSCRIPTEN_KEEPALIVE void chip_frame(Chip* c, bool compiled) {
    if(compiled)c->runWasmFrame();else for(unsigned n=0;n<384;n++)c->step_cores();
    c->sync_cores();
}
// sync_cores has decremented the ring cursor by one when this function is called.
EMSCRIPTEN_KEEPALIVE int32_t chip_result(Chip* c) { return c->readGRAM(0x21); }
EMSCRIPTEN_KEEPALIVE uint32_t chip_hash(Chip* chip) {
    uint32_t hash=2166136261;
    auto mix=[&](const auto& data){
        auto bytes=reinterpret_cast<const uint8_t*>(&data);
        for(size_t i=0;i<sizeof(data);i++){hash^=bytes[i];hash*=16777619;}
    };
    for(auto* c : {&chip->core0,&chip->core1}){
        mix(c->iram);mix(c->skipfield);mix(c->lastMul30);mix(c->last_mulInputA_24);mix(c->last_mulInputB_24);
        mix(c->pc);mix(c->pcjumpat);mix(c->pcjumpto);mix(c->iramPos);mix(c->accA);mix(c->accB);
    }
    mix(chip->shared);
    return hash;
}
}
