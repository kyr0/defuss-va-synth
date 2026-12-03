// Fixed-point detection for guest polling loops. Only a register/memory-only
// trace may be replayed. Each complete skip ends before the peripheral deadline.
// No PC, memory address or data from a particular firmware is embedded.
void dsp56k::DSP::checkWasmPollLoop(TWord opcode) {
    auto& loop = m_wasmPoll;
    // Bcc short has a nine-bit displacement; bit 9 encodes its sign.
    const bool shortBackward = (opcode & 0xff0e20) == 0x050600;
    if (shortBackward) {
        const auto target = perif[0]->getTargetClock();
        if (loop.pc == pcCurrentInstruction && loop.active && loop.deadline == target
            && target > m_instructions + 1 && m_interruptFunc == m_execPeripheralsFunc
            && !sr_test_noCache(SR_LF) && m_instructions > loop.start && !m_wasmRegionWrote
            && std::memcmp(loop.regs.data(), &reg, sizeof(reg)) == 0
            && ccrCache.dirty == loop.dirty && ccrCache.alu.var == loop.alu
            && ccrCache.ab == loop.ab) {
            bool equal = true;
            for (unsigned i = 0; i < loop.words; ++i) {
                const auto& word = loop.memory[i];
                if (mem.get(word.area, word.address) != word.value) { equal = false; break; }
            }
            if (equal) {
                const auto period = m_instructions - loop.start;
                const auto advance = (target - m_instructions - 1) / period * period;
                m_instructions += advance;
                idleInstructions += advance;
            }
        }
        // Only arm a repeating backedge. Single-use branches do no copying.
        const bool repeat = loop.pc == pcCurrentInstruction;
        loop.pc = pcCurrentInstruction;
        loop.active = repeat && target > m_instructions + 1
            && m_interruptFunc == m_execPeripheralsFunc && !sr_test_noCache(SR_LF);
        if (loop.active) {
            loop.start = m_instructions;
            loop.deadline = target;
            loop.words = 0;
            std::memcpy(loop.regs.data(), &reg, sizeof(reg));
            loop.dirty = ccrCache.dirty;
            loop.alu = ccrCache.alu.var;
            loop.ab = ccrCache.ab;
            m_wasmRegionWrote = 0;
        }
        return;
    }
    if (!loop.active) return;
    // Explicitly side-effect-free opcode classes: NOP, RTS, short JMP/JSR,
    // absolute JMP, Tcc S,D, parallel ALU + register/immediate move.
    if (!opcode || opcode == 0x0c || (opcode & 0xfff000) == 0x0c0000
        || (opcode & 0xfff000) == 0x0d0000 || opcode == 0x0af080
        || (opcode & 0xff0880) == 0x020000 || (opcode & 0xe00000) == 0x200000)
        return;
    // X/Y absolute or immediate MOVEs with an ordinary data register.
    const auto regId = ((opcode >> 17) & 0x18) | ((opcode >> 16) & 7);
    if ((opcode & 0xc07b00) == 0x407000 && regId >= 4) {
        const bool literal = (opcode & 0x400) != 0;
        const bool read = (opcode & 0x8000) != 0;
        if (literal && read) return;
        if (!literal && m_opWordB < mem.sizeP()) {
            if (read) return;
            const auto area = (opcode & 0x080000) ? MemArea_Y : MemArea_X;
            for (unsigned i = 0; i < loop.words; ++i)
                if (loop.memory[i].area == area && loop.memory[i].address == m_opWordB) return;
            if (loop.words < loop.memory.size()) {
                loop.memory[loop.words++] = {area, m_opWordB, mem.get(area, m_opWordB)};
                return;
            }
        }
    }
    loop.active = false;
}
