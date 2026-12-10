"""Insert address-indexed behavioral notes into a locally supplied SH101.asm."""

import argparse
import hashlib
import json
from pathlib import Path
import re


def annotate(source):
    notes = json.loads(Path(__file__).with_name("annotations.json").read_text())
    pc = 0
    seen = set()
    out = []
    for line in source.splitlines():
        code = re.sub(r"^\s*[A-Za-z_][\w]*:", "", line.split(";", 1)[0]).strip().lower()
        if code:
            words = code.split(None, 1)
            op = words[0]
            arg = words[1] if len(words) > 1 else ""
            if op == "org":
                pc = int(arg.rstrip("h"), 16)
            elif op not in ("end", "db", "ds"):
                addr = f"{pc:03x}"
                if addr in notes:
                    out.append(f"; LS-101 behavioral note [{addr}]  " + notes[addr])
                    seen.add(addr)
                pc += (
                    2
                    if op.startswith("j") or op in ("djnz", "call") or "#" in arg
                    else 1
                )
        out.append(line)
    if pc != 0x489:
        raise ValueError(
            f"Unexpected extent: {pc:03x}. Use pinned Joe Britt SH101.asm."
        )
    out.append("; LS-101 behavioral note [489]  " + notes["489"])
    seen.add("489")
    if set(notes) != seen:
        raise ValueError(f"Unresolved annotations: {sorted(set(notes) - seen)}")
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("destination", type=Path)
    a = p.parse_args()
    if a.source.resolve() == a.destination.resolve():
        p.error("Choose a separate output file")
    raw = a.source.read_bytes()
    blob = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    if blob != "02303bdfe458ea7cfcebb16d200e559b17217db8":
        p.error(
            "Expected SH101.asm from Joe Britt commit 708cde01906312de7801204989628aa4610a4e45"
        )
    a.destination.parent.mkdir(parents=True, exist_ok=True)
    a.destination.write_text(annotate(raw.decode()))
