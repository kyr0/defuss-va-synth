// Native reference renderer. Trace rows contain frame, status, data1, data2 in decimal.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <iterator>
#include <limits>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

#ifdef ORACLE_JP
#include "jeLib/device.h"
using Device = jeLib::Device;
static constexpr unsigned sampleRate = 88200;
#else
#include "virusLib/device.h"
using Device = virusLib::Device;
static constexpr unsigned sampleRate = 46875;
#endif

struct Event {
    uint32_t frame, status, data1, data2;
};

static std::vector<Event> loadScore(const char* filename, uint32_t length) {
    std::ifstream input(filename);
    if (!input) throw std::runtime_error("MIDI trace unavailable");
    std::vector<Event> events;
    std::string line;
    while (std::getline(input, line)) {
        std::istringstream row(line);
        Event event{};
        std::string extra;
        if (!(row >> event.frame >> event.status >> event.data1 >> event.data2) || row >> extra ||
            (!events.empty() && event.frame < events.back().frame) || event.frame >= length ||
            event.status < 128 || event.status > 239 || event.data1 > 127 || event.data2 > 127)
            throw std::runtime_error("Invalid MIDI trace row");
        events.push_back(event);
    }
    if (input.bad()) throw std::runtime_error("MIDI trace read failed");
    return events;
}

int main(int argc, char** argv) {
    try {
        if (argc != 5)
            throw std::runtime_error("Usage: oracle-jp|oracle-virus firmware.bin events.tsv frame-count output.f32le");
        std::size_t consumed = 0;
        const std::string count = argv[3];
        const auto requestedFrames = std::stoull(count, &consumed);
        if (consumed != count.size() || requestedFrames == 0 || requestedFrames > UINT32_MAX)
            throw std::runtime_error("Invalid frame count");
        const auto length = static_cast<uint32_t>(requestedFrames);
        const auto events = loadScore(argv[2], length);

        std::ifstream firmware(argv[1], std::ios::binary);
        if (!firmware) throw std::runtime_error("Firmware unavailable");
        synthLib::DeviceCreateParams params;
        params.romData.assign(std::istreambuf_iterator<char>(firmware), {});
        if (params.romData.size() != 524288) throw std::runtime_error("Expected a 512 KiB flash image");
        params.romName = "firmware.bin";
#ifndef ORACLE_JP
        params.customData = static_cast<unsigned>(virusLib::DeviceModel::B);
#endif
        params.hostSamplerate = params.preferredSamplerate = sampleRate;
        Device device(params);
        if (!device.isValid() || device.getSamplerate() != sampleRate)
            throw std::runtime_error("Native device failed initialization");

        constexpr unsigned blockSize = 128;
        synthLib::TAudioInputs inputs{};
        synthLib::TAudioOutputs outputs{};
        std::array<float, blockSize> zero{};
        std::vector<std::array<float, blockSize>> channels(outputs.size());
        for (auto& input : inputs) input = zero.data();
        for (size_t i = 0; i < outputs.size(); ++i) outputs[i] = channels[i].data();
        std::ofstream out(argv[4], std::ios::binary);
        if (!out) throw std::runtime_error("Output unavailable");

        // x86_64 is the qualified oracle architecture and uses little-endian binary32.
        static_assert(sizeof(float) == 4 && std::numeric_limits<float>::is_iec559);
        const uint16_t endianMarker = 1;
        if (*reinterpret_cast<const unsigned char*>(&endianMarker) != 1)
            throw std::runtime_error("Little-endian host required");
        std::array<float, blockSize * 2> stereo;
        std::vector<synthLib::SMidiEvent> inMidi, outMidi;
        size_t cursor = 0;
        for (uint32_t frame = 0; frame < length;) {
            inMidi.clear();
            outMidi.clear();
            while (cursor < events.size() && events[cursor].frame == frame) {
                const auto& event = events[cursor++];
                inMidi.emplace_back(synthLib::MidiEventSource::Host, event.status, event.data1, event.data2, 0);
            }
            const auto next = cursor < events.size() ? events[cursor].frame : length;
            const auto count = std::min<uint32_t>(blockSize, next - frame);
            device.process(inputs, outputs, count, inMidi, outMidi);
            for (size_t i = 0; i < count; ++i) {
                for (size_t channel = 0; channel < 2; ++channel) {
                    const auto value = channels[channel][i];
                    if (!std::isfinite(value)) throw std::runtime_error("Non-finite PCM");
                    stereo[2 * i + channel] = value;
                }
            }
            out.write(reinterpret_cast<const char*>(stereo.data()), count * 2 * sizeof(float));
            frame += count;
        }
        out.close();
        if (!out) throw std::runtime_error("PCM write failed");
        std::cout << "Rendered " << length << " frames at " << sampleRate << " Hz\n";
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
