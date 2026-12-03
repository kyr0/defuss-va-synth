// JE8086 (JP-8000) WASM binding
#include "gearmulator_wasm_api.h"
#include "ronaldo/je8086/jeLib/device.h"

#ifdef GMR_BUILD_JE8086

synthLib::Device* gmr_factory_create(GmrSynthType synthType, uint32_t sampleRate,
                                      const uint8_t* romData, size_t romSize)
{
    if (synthType != GMR_SYNTH_JE8086) return nullptr;

    try {
        synthLib::DeviceCreateParams params;
        params.preferredSamplerate = static_cast<float>(sampleRate);
        params.hostSamplerate = static_cast<float>(sampleRate);
        params.romData.assign(romData, romData + romSize);

        auto* device = new jeLib::Device(params);
        return device;
    }
    catch (...) {
        return nullptr;
    }
}

#endif // GMR_BUILD_JE8086
