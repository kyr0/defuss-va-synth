# SPDX-License-Identifier: GPL-3.0-only
"""Read the original controller from a locally supplied 2 KiB binary or MAME ZIP."""
import hashlib
from pathlib import Path
import sys

from source import PROJECT

sys.path.insert(0, str(PROJECT))
from native.la303.analysis.disassemble import read_image


def read_original(path: Path) -> bytes:
    image = read_image(Path(path).expanduser())
    if hashlib.sha256(image).hexdigest() != '13287a395f529c1a722d36e96b1bfa01cadce5f787747066a609e6309bdf6794':
        raise ValueError(f'{path}: expected the original D650C-133 controller')
    return image
