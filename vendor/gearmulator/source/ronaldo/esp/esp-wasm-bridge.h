#pragma once
#include <emscripten.h>
#include <cstdint>

extern "C" int va_esp_desktop();
extern "C" int va_esp_link(const uint32_t* descriptor, int tick, int oldSlot);
extern "C" void va_esp_unlink(int slot, const uint32_t* counters);

template<typename T> static uint32_t va_address(T* pointer) {
    return static_cast<uint32_t>(reinterpret_cast<uintptr_t>(pointer));
}
