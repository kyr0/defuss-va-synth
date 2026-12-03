#include "audio.h"

namespace dsp56k
{
	void Audio::terminate()
	{
		setCallback([](Audio* ) {  }, 0);

		while(true)
		{
			if(!m_audioOutputs.empty())
				m_audioOutputs.pop_front();
			else if(!m_audioInputs.full())
				m_audioInputs.push_back({});
			else
				break;
		}
	}

	void Audio::readRXimpl(RxFrame& _values)
	{
#ifdef __EMSCRIPTEN__
        // RX can start before the host submits its first block. Supply an
        // unconnected stereo input without consuming an unavailable ring entry.
        if (m_audioInputs.empty()) {
            _values.resize(2);
            _values[0] = {};
            _values[1] = {};
            return;
        }
#endif
        m_audioInputs.waitNotEmpty();
		_values = m_audioInputs.pop_front();
	}

	void Audio::writeTXimpl(const TxFrame& _values)
	{
		m_audioOutputs.waitNotFull();
		m_audioOutputs.push_back(_values);

		if (m_audioOutputs.size() >= (m_callbackSamples << 1))
			m_callback(this);
	}
}
