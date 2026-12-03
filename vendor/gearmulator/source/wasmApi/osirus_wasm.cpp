// Osirus (Virus A/B/C) WASM binding
#include "gearmulator_wasm_api.h"
#include "virusLib/device.h"
#include "virusLib/romfile.h"
#include "virusLib/deviceModel.h"

#ifdef GMR_BUILD_OSIRUS

synthLib::Device* gmr_factory_create(GmrSynthType synthType, uint32_t sampleRate,
                                      const uint8_t* romData, size_t romSize)
{
    if (synthType != GMR_SYNTH_OSIRUS) return nullptr;

    try {
        synthLib::DeviceCreateParams params;
        params.customData = static_cast<uint32_t>(virusLib::DeviceModel::B);
        params.preferredSamplerate = static_cast<float>(sampleRate);
        params.hostSamplerate = static_cast<float>(sampleRate);
        params.romData.assign(romData, romData + romSize);

        auto* device = new virusLib::Device(params);
        return device;
    }
    catch (...) {
        return nullptr;
    }
}

#endif // GMR_BUILD_OSIRUS
