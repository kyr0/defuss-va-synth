// SPDX-License-Identifier: GPL-3.0-only
// Reference renderer links the pinned upstream circuit. No LA board or adapter code is linked.
#include "voice.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

static tb303::Calibration referenceCalibration() {
    // Reconstruct the plug-in's factory TM3 and logarithmic FULL CUTOFF calibration from
    // upstream fullCutOffHz(). This deliberately does not read the WASM adapter's constants.
    tb303::Calibration c = tb303::unitCalibration(2);
    c.vcfRingHz = 500;
    std::vector<double> mids{c.taperAMid};
    for (double x = .6; x > .003; x *= .94)
        if (std::abs(x / c.taperAMid - 1) > .01) mids.push_back(x);
    std::sort(mids.rbegin(), mids.rend());
    std::vector<std::pair<double,double>> law;
    for (double x : mids) {
        c.cutoffTaperMid = x;
        law.emplace_back(std::log(tb303::fullCutOffHz(c)),std::log(x));
    }
    const double target = std::log(2300.);
    for (size_t i = 1; i < law.size(); ++i) {
        if (target > law[i].first) continue;
        const double mix = (target - law[i-1].first)/(law[i].first-law[i-1].first);
        c.cutoffTaperMid = std::exp(law[i-1].second + mix*(law[i].second-law[i-1].second));
        return c;
    }
    throw std::runtime_error("factory cutoff calibration out of range");
}

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    const auto calibration = referenceCalibration();
    int rate, nEvents;
    std::string id;
    while (std::cin >> id >> rate >> nEvents) {
        tb303::Voice v;
        tb303::Controls c;
        tb303::MidiDriver midi;
        tb303::CpuLines pins;
        unsigned strobes = 0;
        v.setCalibration(calibration);
        v.setControls(c);
        v.prepare(rate);
        std::array<double*,7> pots{&c.tuning,&c.cutoff,&c.resonance,&c.envMod,&c.decay,&c.accent,&c.volume};
        std::ofstream out(std::string(argv[1])+"/"+id+".f32",std::ios::binary);
        if (!out) return 2;
        for (int i=0;i<nEvents;++i) {
            int op,a,b;
            if (!(std::cin>>op>>a>>b)) return 2;
            if (op==0) {
                if (a==7) c.square=b!=0;
                else if (a==0) c.tuning=b<=64 ? b/128.f : .5f+(b-64)/126.f;
                else if (a>=1 && a<=6) *pots[size_t(a)]=b/127.f;
                else return 2;
                v.setControls(c);
            } else if (op==1) midi.noteOn(a,b);
            else if (op==2) midi.noteOff(a);
            else if (op==3) midi.setSustain(b>=64);
            else if (op==4) midi.allNotesOff();
            else if (op==6) {
                pins.note=a; pins.gate=b&1; pins.accent=b&2; pins.slide=b&4;
                if (b&8) ++strobes;
                v.setLines(pins, strobes);
            } else if (op==5 || op==7) {
                if (op==5) v.setLines(midi.lines(),midi.triggers());
                while (a>0) {
                    const int n=std::min(a,128);
                    float sample[128];
                    v.render(sample,n);
                    out.write(reinterpret_cast<const char*>(sample),n*sizeof(float));
                    a-=n;
                }
            } else return 2;
        }
    }
}
