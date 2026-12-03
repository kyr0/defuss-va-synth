// Stub implementations for JIT classes when building without JIT support (e.g. Emscripten/WASM)
#ifdef __EMSCRIPTEN__

#include "jitprofilingsupport.h"
#include "jitasmjithelpers.h"
#include "jitblockchain.h"
#include "jit.h"
#include "dsp.h"

namespace dsp56k
{
    // Jit stubs
    Jit::Jit(DSP& _dsp) : m_dsp(_dsp), m_rt(nullptr) {}
    Jit::~Jit() = default;
    void Jit::notifyProgramMemWrite(const TWord) {}
    void Jit::resetHW() {}
    void Jit::run(TWord) noexcept {}
    void Jit::runCheckPMemWrite(TWord) noexcept {}
    void Jit::runCheckPMemWriteAndModeChange(TWord) noexcept {}
    void Jit::runCheckModeChange(TWord) noexcept {}
    Jit* Jit::toJitPtr(DspRegs*) { return nullptr; }
    void Jit::create(TWord, bool) {}
    void Jit::recreate(TWord) {}
    void Jit::addLoop(const JitBlockInfo&) {}
    JitConfig Jit::getConfig(TWord) const { return m_config; }
    TJitFunc Jit::updateRunFunc(const JitCacheEntry&) { return nullptr; }

    // JitProfilingSupport stub
    JitProfilingSupport::~JitProfilingSupport() = default;

    // JitBlockChain stubs
    JitBlockChain::~JitBlockChain() = default;
    DspRegs& JitBlockChain::getDspRegs() const
    {
        return m_jit.dsp().regs();
    }
}

#endif // __EMSCRIPTEN__
