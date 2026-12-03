#include "esp-wasm-bridge.h"

EM_JS_DEPS(va_esp_table, "$wasmTable,$wasmMemory");

EM_JS(int, va_esp_link_impl, (const uint32_t* desc, int tick, int oldSlot), {
    const compile = Module['defussEspCompile'];
    if (!compile) return 0;
    const fn = compile(wasmMemory, desc, wasmTable.get(tick));
    if (!fn) return 0;
    let free = Module['defussFreeEspSlots'];
    if (!free) Module['defussFreeEspSlots'] = free = [];
    const slot = oldSlot || free.pop() || wasmTable.grow(1);
    wasmTable.set(slot, fn);
    return slot;
});
EM_JS(void, va_esp_unlink_impl, (int slot, const uint32_t* counters), {
    if (Module['defussEspRelease']) Module['defussEspRelease'](wasmMemory, counters);
    if (slot) {
        wasmTable.set(slot, null);
        Module['defussFreeEspSlots'].push(slot);
    }
});

extern "C" int va_esp_link(const uint32_t* descriptor, int tick, int oldSlot) {
    return va_esp_link_impl(descriptor, tick, oldSlot);
}
extern "C" void va_esp_unlink(int slot, const uint32_t* counters) {
    va_esp_unlink_impl(slot, counters);
}

EM_JS(int, va_esp_desktop_impl, (), { return Module['defussEspDesktop'] ? 1 : 0; });
extern "C" int va_esp_desktop() { return va_esp_desktop_impl(); }
