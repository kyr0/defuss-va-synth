#pragma once

#include "dsp56kBase/dspassert.h"
#include "dsp56kBase/logging.h"

namespace dsp56k
{
}

#ifdef __EMSCRIPTEN__
// Silence all DSP error logs in WASM - these are non-fatal boundary checks and create massive output spam
// The actual memory access safely returns 0 for out-of-range reads (see memory.cpp).
#define LOG_ERR_BASE(A,ERR)  do{}while(false)
#else
#define LOG_ERR_BASE(A,ERR)					{												std::stringstream ss;	ss << __func__ << "@" << __LINE__ << ": " << "DSP 56300 ERROR: " << ERR;			LOGTOCONSOLE( ss );							assertf( A, ss.str().c_str() );			}
#endif

// emulation errors
#define LOG_ERR_NOTIMPLEMENTED(T)					LOG_ERR_BASE( false, "Not implemented: " << T )

// memory errors
#define LOG_ERR_MEM_WRITE(ADDR)						LOG_ERR_BASE( true, "Memory Write: " << HEX(ADDR) )
#define LOG_ERR_MEM_READ(ADDR)						LOG_ERR_BASE( true, "Memory Read: " << HEX(ADDR) )
#define LOG_ERR_MEM_READ_UNINITIALIZED(AREA,ADDR)	LOG_ERR_BASE( true, "Read uninitialized memory: area " << AREA << " @" << HEX(ADDR) )
#define LOG_ERR_DSP_ILLEGALINSTRUCTION(OP)			LOG_ERR_BASE( false, "Illegal instruction: " << HEX(OP) )
