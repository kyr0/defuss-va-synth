"""Small MCS-48 backend for the unsigned-byte C translation unit used by the defuss LS-101.
Register bindings, I/O intrinsics and the page-3 lookup are the target ABI. Unsupported C is rejected.
"""

import argparse, json, re, subprocess
from pathlib import Path
from pycparser import c_parser, c_ast as C

ROOT = Path(__file__).resolve().parent
REG = {
    "contact": 2,
    "selected": 3,
    "scratch": 4,
    "count": 5,
    "work": 6,
    "accum": 1,
    "mask": 7,
}
ALU = {
    "&": (0x53, 0x58, 0x50),
    "|": (0x43, 0x48, 0x40),
    "^": (0xD3, 0xD8, 0xD0),
    "+": (0x03, 0x68, 0x60),
}
INV = {
    0x96: 0xC6,
    0xC6: 0x96,
    0xE6: 0xF6,
    0xF6: 0xE6,
    0x26: 0x36,
    0x36: 0x26,
    0x46: 0x56,
    0x56: 0x46,
}


class Compiler:
    def __init__(self):
        self.code = []
        self.seq = 0
        self.func = ""
        self.loop = []
        self.inline = {}

    def new(self):
        self.seq += 1
        return f".{self.seq}"

    def label(self, n):
        self.code.append(("label", n))

    def emit(self, *op):
        self.code.append(("raw", *op))

    def jump(self, d):
        self.code.append(("jmp", d))

    def branch(self, op, d):
        self.code.append(("br", op, d))

    def addr(self, v):
        if isinstance(v, C.Constant):
            self.emit(0xB8, int(v.value, 0) & 255)
        elif isinstance(v, C.ID) and v.name == "ptr":
            pass
        else:
            self.expr(v)
            self.emit(0xA8)

    def expr(self, n):
        if isinstance(n, C.Constant):
            v = int(n.value, 0) & 255
            if v:
                self.emit(0x23, v)
            else:
                self.emit(0x27)
        elif isinstance(n, C.ID):
            if n.name == "flags":
                self.emit(0x42)
            elif n.name == "ptr":
                self.emit(0xF8)
            else:
                self.emit(0xF8 + REG[n.name])
        elif isinstance(n, C.ArrayRef):
            self.addr(n.subscript)
            self.emit(0xF0)
        elif isinstance(n, C.UnaryOp):
            self.expr(n.expr)
            if n.op == "~":
                self.emit(0x37)
            elif n.op == "-":
                self.emit(0x37, 0x17)
            else:
                raise ValueError(n.op)
        elif isinstance(n, C.FuncCall):
            name = n.name.name
            args = n.args.exprs if n.args else []
            if name == "pins":
                self.emit(0x09)
            elif name == "table":
                self.expr(args[0])
                self.emit(0xE3)
            elif name in ("rol", "ror", "swap"):
                self.expr(args[0])
                self.emit({"rol": 0xE7, "ror": 0x77, "swap": 0x47}[name])
            else:
                raise ValueError(n)
        elif isinstance(n, C.BinaryOp):
            op = n.op
            l = n.left
            r = n.right
            if op in ("<<", ">>") and isinstance(r, C.Constant):
                bits = int(r.value, 0)
                self.expr(l)
                direction = 0xE7 if op == "<<" else 0x77
                if bits == 4:
                    self.emit(0x47)
                else:
                    for _ in range(bits):
                        self.emit(direction)
                self.emit(0x53, (255 << bits) & 255 if op == "<<" else 255 >> bits)
            elif op == "-" and isinstance(r, C.Constant):
                self.expr(l)
                self.emit(0x03, (-int(r.value, 0)) & 255)
            elif op in ALU:
                imm, reg, ind = ALU[op]
                if isinstance(r, C.Constant):
                    self.expr(l)
                    self.emit(imm, int(r.value, 0) & 255)
                elif isinstance(r, C.ID) and r.name in REG:
                    self.expr(l)
                    self.emit(reg + REG[r.name])
                elif isinstance(r, C.ArrayRef) and isinstance(r.subscript, C.Constant):
                    self.expr(l)
                    self.addr(r.subscript)
                    self.emit(ind)
                elif isinstance(l, (C.Constant, C.ID)) or (
                    isinstance(l, C.ArrayRef) and isinstance(l.subscript, C.Constant)
                ):
                    self.expr(C.BinaryOp(op, r, l)) if not (
                        isinstance(l, C.ID) and l.name not in REG
                    ) else self.tmp_expr(l, r, reg)
                else:
                    self.tmp_expr(l, r, reg)
            else:
                raise ValueError(f"Unsupported expression {n.op} at {n.coord}")
        else:
            raise ValueError(f"Unsupported expression {type(n)} {n.coord}")

    def tmp_expr(self, l, r, op):
        # R1 holds a single computed operand. R0 remains available for C array addressing.
        self.expr(r)
        self.emit(0xA9)
        pos = len(self.code)
        self.expr(l)
        if any(i[0] == "raw" and 0xA9 in i[1:] for i in self.code[pos:]):
            raise ValueError("Nested spill: introduce a byte temporary")
        self.emit(op + 1)

    def cond(self, n, want, d):
        if isinstance(n, C.UnaryOp) and n.op == "!":
            return self.cond(n.expr, not want, d)
        if isinstance(n, C.BinaryOp):
            op = n.op
            l = n.left
            r = n.right
            if op in ("&&", "||"):
                if (op == "&&") == want:
                    skip = self.new()
                    self.cond(l, not want, skip)
                    self.cond(r, want, d)
                    self.label(skip)
                else:
                    self.cond(l, want, d)
                    self.cond(r, want, d)
                return
            if op in ("==", "!="):
                if isinstance(r, C.Constant) and int(r.value, 0) == 0:
                    self.expr(l)
                else:
                    self.expr(C.BinaryOp("^", l, r))
                self.branch(0xC6 if (op == "==") == want else 0x96, d)
                return
            if op in ("<", ">=", ">", "<="):
                if op in (">", "<="):
                    l, r = r, l
                # ~left + right carries exactly when left < right, in unsigned byte arithmetic.
                self.expr(C.BinaryOp("+", C.UnaryOp("~", l), r))
                self.branch(0xF6 if (op in ("<", ">")) == want else 0xE6, d)
                return
        if isinstance(n, C.FuncCall) and n.name.name in ("t0", "t1"):
            yes = 0x36 if n.name.name == "t0" else 0x56
            self.branch(yes if want else INV[yes], d)
            return
        self.expr(n)
        self.branch(0x96 if want else 0xC6, d)

    def store(self, l, r):
        if isinstance(l, C.ArrayRef):
            if not isinstance(l.subscript, (C.ID, C.Constant)):
                raise ValueError("Compute address into a named register")
            constant = isinstance(l.subscript, C.Constant)
            if isinstance(r, C.Constant):
                self.addr(l.subscript)
                self.emit(0xB0, int(r.value, 0) & 255)
            elif constant:
                self.expr(r)
                self.addr(l.subscript)
                self.emit(0xA0)
            else:
                self.expr(r)
                if l.subscript.name != "ptr":
                    self.emit(0xAE + 1)
                    self.addr(l.subscript)
                    self.emit(0xFF)
                self.emit(0xA0)
        elif l.name == "flags":
            self.expr(r)
            self.emit(0x62)
        else:
            reg = 0 if l.name == "ptr" else REG[l.name]
            if isinstance(r, C.Constant):
                self.emit(0xB8 + reg, int(r.value, 0) & 255)
            else:
                self.expr(r)
                self.emit(0xA8 + reg)

    def stmt(self, n):
        if n is None:
            return
        if isinstance(n, C.Compound):
            for x in n.block_items or []:
                self.stmt(x)
        elif isinstance(n, C.Assignment):
            right = (
                n.rvalue if n.op == "=" else C.BinaryOp(n.op[:-1], n.lvalue, n.rvalue)
            )
            self.store(n.lvalue, right)
        elif isinstance(n, C.UnaryOp) and n.op in ("++", "p++", "--", "p--"):
            up = "+" in n.op
            l = n.expr
            if isinstance(l, C.ID):
                k = 0 if l.name == "ptr" else REG[l.name]
                self.emit((0x18 if up else 0xC8) + k)
            else:
                self.addr(l.subscript)
                if up:
                    self.emit(0x10)
                else:
                    self.emit(0xF0, 0x07, 0xA0)
        elif isinstance(n, C.If):
            end = self.new()
            other = self.new() if n.iffalse else end
            if isinstance(n.iftrue, C.Goto) and not n.iffalse:
                self.cond(n.cond, True, self.func + "." + n.iftrue.name)
                return
            self.cond(n.cond, False, other)
            self.stmt(n.iftrue)
            if n.iffalse:
                self.jump(end)
                self.label(other)
                self.stmt(n.iffalse)
            self.label(end)
        elif isinstance(n, (C.While, C.DoWhile)):
            top = self.new()
            end = self.new()
            self.loop.append(end)
            self.label(top)
            if isinstance(n, C.While) and not (
                isinstance(n.cond, C.Constant) and n.cond.value == "1"
            ):
                self.cond(n.cond, False, end)
            self.stmt(n.stmt)
            if isinstance(n, C.DoWhile):
                self.cond(n.cond, True, top)
            else:
                self.jump(top)
            self.label(end)
            self.loop.pop()
        elif isinstance(n, C.Break):
            self.jump(self.loop[-1])
        elif isinstance(n, C.Goto):
            self.jump(self.func + "." + n.name)
        elif isinstance(n, C.Label):
            self.label(self.func + "." + n.name)
            self.stmt(n.stmt)
        elif isinstance(n, C.Return):
            self.emit(0x83)
        elif isinstance(n, C.EmptyStatement):
            pass
        elif isinstance(n, C.FuncCall):
            name = n.name.name
            if name in ("bus", "port"):
                self.expr(n.args.exprs[0])
                self.emit(0x02 if name == "bus" else 0x3A)
            elif name == "pause":
                # DJNZ local three-byte loop on reserved R7; the linker keeps it in its page.
                duration = n.args.exprs[0]
                if isinstance(duration, C.Constant):
                    self.code.append(("delay", int(duration.value, 0)))
                else:
                    self.expr(duration)
                    self.emit(0xAF)
                    self.code.append(("waitreg",))
            else:
                self.code.append(("call", name))
        else:
            raise ValueError(f"Unsupported statement {type(n)} {n.coord}")

    def compile(self, unit):
        for f in unit.ext:
            if isinstance(f, C.FuncDef):
                self.func = f.decl.name
                self.label(self.func)
                self.stmt(f.body)
                if self.func != "main" and (
                    not self.code or self.code[-1] != ("raw", 0x83)
                ):
                    self.emit(0x83)
        while True:
            change = False
            new = []
            for i, op in enumerate(self.code):
                if op[0] == "jmp":
                    following = set()
                    for a in self.code[i + 1 :]:
                        if a[0] != "label":
                            break
                        following.add(a[1])
                    if op[1] in following:
                        change = True
                        continue
                new.append(op)
            self.code = new
            if not change:
                break
        return self.link()

    def link(self):
        code = self.code
        long = set()
        labels = {}
        for _ in range(32):
            addr = []
            pads = {}
            pc = 0
            labels = {}
            for i, op in enumerate(code):
                kind = op[0]
                if kind == "label":
                    labels[op[1]] = pc
                    addr.append(pc)
                    continue
                n = (
                    len(op) - 1
                    if kind == "raw"
                    else 4
                    if kind == "delay" or i in long
                    else 2
                )
                if pc < 0x300 and pc + n > 0x2FD:
                    pads[pc] = (0x84, 0)
                    pc = 0x400
                if (n == 4 and (pc & 255) > 250) or (
                    kind == "waitreg" and (pc & 255) == 255
                ):
                    ep = (pc + 255) & ~255
                    pads[pc] = tuple([0] * (ep - pc))
                    pc = ep
                addr.append(pc)
                pc += n
            need = {
                i
                for i, op in enumerate(code)
                if op[0] == "br" and ((addr[i] + 1) >> 8) != (labels[op[2]] >> 8)
            }
            if need <= long:
                break
            long |= need
        else:
            raise ValueError("Branch relaxation failed")
        if pc > 2048:
            raise ValueError(f"Image needs {pc} bytes, including 256-byte data window")
        out = bytearray(2048)
        for k, b in pads.items():
            out[k : k + len(b)] = bytes(b)
        for i, op in enumerate(code):
            off = addr[i]
            kind = op[0]
            if kind == "label":
                continue
            if kind == "raw":
                b = op[1:]
            elif kind in ("jmp", "call"):
                dest = labels[op[1]]
                b = [(0x04 if kind == "jmp" else 0x14) | ((dest >> 8) << 5), dest & 255]
            elif kind == "delay":
                b = [0xBF, op[1], 0xEF, (off + 2) & 255]
            elif kind == "waitreg":
                b = [0xEF, off & 255]
            else:
                dest = labels[op[2]]
                v = op[1]
                b = (
                    [INV[v], (off + 4) & 255, 0x04 | ((dest >> 8) << 5), dest & 255]
                    if i in long
                    else [v, dest & 255]
                )
            out[off : off + len(b)] = bytes(b)
        curve = json.loads((ROOT / "random-response.json").read_text())
        out[0x300:0x400] = bytes(curve)
        return out, labels, pc


def build(source, out, symbols=None):
    text = subprocess.check_output(
        ["cc", "-E", "-P", "-x", "c", str(source)], text=True
    )
    b, labels, size = Compiler().compile(c_parser.CParser().parse(text))
    if labels["main"] != 0:
        raise ValueError("main must be the reset entry at address zero")
    out.write_bytes(b)
    if symbols:
        symbols.write_text(
            json.dumps(
                {k: v for k, v in labels.items() if not k.startswith(".")}, indent=2
            )
            + "\n"
        )
    print(f"{len(b)} bytes, final code address 0x{size - 1:03x}")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--symbols", type=Path)
    a = p.parse_args()
    build(ROOT / "controller.c", a.output, a.symbols)
