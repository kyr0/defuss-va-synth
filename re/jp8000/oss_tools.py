"""Where the analysis finds the firmware tools it shares (disasm.py, h8s.py, annotate.py, esp.py): the
jp8000-firmware-oss checkout that JP8000_OSS names. That repository owns them; a copy here would drift from the
disassembler that reads symbols.txt and facts.txt.
VERIFIED: with JP8000_OSS set, export-symbols.py and facts.py reproduced that repository's symbols.txt and
facts.txt byte for byte.
"""
import os
import sys
from pathlib import Path


def tools():
    """The checkout's path, or None when JP8000_OSS names none."""
    path = Path(os.environ.get('JP8000_OSS') or '/nonexistent')
    return path if (path / 'disasm.py').is_file() else None


def require():
    """Puts the checkout on sys.path; exits with the fix when JP8000_OSS names none."""
    path = tools()
    if path is None:
        sys.exit('JP8000_OSS must name a jp8000-firmware-oss checkout (the folder with disasm.py); set it in .env')
    sys.path.insert(0, str(path))
    return path
