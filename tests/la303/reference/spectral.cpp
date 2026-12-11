// SPDX-License-Identifier: GPL-3.0-only
// Descriptive PCM metrics for takes that differ sample for sample. Nothing is aligned
// or normalized per recording. All errors are L2 ratios against the native reference.
#include <algorithm>
#include <cmath>
#include <complex>
#include <cstdio>
#include <fstream>
#include <string>
#include <vector>

using Samples = std::vector<float>;
using Bins = std::vector<std::complex<double>>;
constexpr double tau = 6.2831853071795864769;

static Samples read_pcm(const char *path) {
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in) return {};
    const auto length = size_t(in.tellg());
    if (length % sizeof(float)) return {};
    Samples pcm(length / sizeof(float));
    in.seekg(0);
    in.read(reinterpret_cast<char*>(pcm.data()), length);
    return in ? pcm : Samples{};
}

static void fft(Bins &v) {
    const size_t n = v.size();
    for (size_t i = 1, j = 0; i < n; ++i) {
        size_t bit = n >> 1;
        for (; (j & bit); bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) std::swap(v[i], v[j]);
    }
    for (size_t len = 2; len <= n; len *= 2) {
        const auto rotation = std::polar(1., -tau / len);
        for (size_t start = 0; start < n; start += len) {
            std::complex<double> phase(1, 0);
            for (size_t j = 0; j < len/2; ++j) {
                const auto even = v[start+j];
                const auto odd = v[start+len/2+j] * phase;
                v[start+j] = even + odd;
                v[start+len/2+j] = even - odd;
                phase *= rotation;
            }
        }
    }
}

int main(int argc, char **argv) {
    if (argc != 4) return 2;
    const auto a = read_pcm(argv[1]);
    const auto b = read_pcm(argv[2]);
    const int rate = std::stoi(argv[3]);
    if (a.size() != b.size() || a.empty() || rate <= 0) return 2;
    double envErr=0, envRef=0;
    for (size_t pos=0, hop=std::max(1, rate/100); pos<a.size(); pos+=hop) {
        const auto end = std::min(pos+hop, a.size());
        double x=0, y=0;
        for (size_t i=pos; i<end; ++i) {
            x+=double(a[i])*a[i];
            y+=double(b[i])*b[i];
        }
        envErr += std::pow(std::sqrt(y)-std::sqrt(x), 2);
        envRef += x;
    }
    size_t win=1;
    while (win < .032*rate) win*=2;
    std::vector<double> hann(win), powerA(win/2+1), powerB(win/2+1);
    for (size_t i=0; i<win; ++i) hann[i] = .5 - .5*std::cos(tau*i/win);
    Bins fa(win), fb(win);
    double stftErr=0, stftRef=0;
    for (size_t pos=0; pos<a.size(); pos+=win/4) {
        for (size_t i=0; i<win; ++i) {
            fa[i] = pos+i<a.size() ? a[pos+i]*hann[i] : 0.;
            fb[i] = pos+i<b.size() ? b[pos+i]*hann[i] : 0.;
        }
        fft(fa); fft(fb);
        for (size_t k=0; k<=win/2; ++k) {
            const double x=std::abs(fa[k]), y=std::abs(fb[k]);
            powerA[k]+=x*x; powerB[k]+=y*y;
            stftRef+=x*x;
            stftErr+=(y-x)*(y-x);
        }
    }
    double averageErr=0;
    for (size_t k=0; k<powerA.size(); ++k)
        averageErr+=std::pow(std::sqrt(powerB[k])-std::sqrt(powerA[k]), 2);
    if (!envRef || !stftRef) return 2;
    std::printf("%.12g %.12g %.12g\n", 100*std::sqrt(envErr/envRef),
                100*std::sqrt(stftErr/stftRef), 100*std::sqrt(averageErr/stftRef));
}
