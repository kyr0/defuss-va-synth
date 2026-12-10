"""Read the MCS-48 cycle counter from the released Lemus VST3's host-visible snapshot."""

import base64
import re
import struct
from xml.etree import ElementTree


def cycles(plugin):
    xml = ElementTree.fromstring(plugin.raw_state[8:].split(b"\0", 1)[0])
    string = xml.findtext("IComponent")
    size, encoded = string.split(".", 1)
    alphabet = ".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+"
    data = bytearray()
    word = 0
    bits = 0
    for char in encoded:
        word |= alphabet.index(char) << bits
        bits += 6
        if bits >= 8:
            data.append(word & 255)
            word >>= 8
            bits -= 8
    if len(data) < int(size):
        raise ValueError("Incomplete VST component state")
    found = re.search(rb'machine="([A-Za-z0-9+/=]+)"', data)
    if not found:
        raise ValueError("Machine snapshot absent")
    snapshot = base64.b64decode(found[1], validate=True)
    if snapshot[:5] != b"S101\x02":
        raise ValueError("Unsupported board snapshot")
    return struct.unpack_from("<Q", snapshot, 5 + 128)[0]
