# SPDX-License-Identifier: GPL-3.0-only
"""Compile the LA-303's nibble C into a stand-alone NEC uCOM-43 mask ROM."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import subprocess
import sys
from pycparser import c_ast as ast, c_parser

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "romtools"))
from pack import pack
from placement import choose_layout

LIMIT = 2000  # valid mask-ROM address space, despite the 2048-byte file container


@dataclass
class Jump:
    target: str
    call: bool = False
    short: bool = False


class Emitter:
    """Fragments stay atomic across 256-byte sequential-PC wraps and hardware skips."""

    def __init__(self):
        self.items = []
        self.labels = {}
        self.seq = 0

    def unique(self):
        self.seq += 1
        return f".{self.seq}"

    def label(self, name):
        self.items.append(name)

    def put(self, *ops):
        self.items.append(list(ops))

    def jump(self, name):
        self.put(Jump(name))

    def layout(self):
        # The reset stub and the unused vector lie in page zero. The timer pin is
        # edge latched by TIT; the firmware does not push an interrupted call frame.
        pc = 0
        labels = {}
        addresses = {}
        pads = []
        pending = []
        last_ends = True
        for i, item in enumerate(self.items):
            if isinstance(item, str):
                pending.append(item)
                continue
            if pc < 0x3C and any(
                name.startswith(".outline.")
                or name in ("write_nibble", "addr_pattern", "read_step", "play_note")
                for name in pending
            ):
                pc = (pc + 3) & ~3
            n = sum(
                (1 if op.short else 2) if isinstance(op, Jump) else 1 for op in item
            )
            if pc <= 0x3C < pc + n or pc < 0x40 and 0x3A < pc + n:
                pads.append((pc, 0x40))
                pc = 0x40
            instr = item[0]
            ends = len(item) == 1 and (
                instr in (0x48, 0x49) if isinstance(instr, int) else not instr.call
            )
            if (pc & 255) + n > 254 and not (ends and (pc & 255) + n <= 256):
                end = (pc | 255) + 1
                if not last_ends:
                    pads.append((pc, end))
                pc = end
            last_ends = ends
            for name in pending:
                labels[name] = pc
            pending.clear()
            addresses[i] = pc
            pc += n
        for name in pending:
            labels[name] = pc
        return labels, addresses, pads, pc

    def optimize(self):
        # Keep track only within straight-line blocks. Opcode arguments and
        # conditional skips must stay attached to their original instructions.
        pointer = accumulator = None
        new = []
        for frag in self.items:
            if isinstance(frag, str):
                new.append(frag)
                pointer = accumulator = None
                continue
            ops = []
            at = 0
            while at < len(frag):
                op = frag[at]
                if isinstance(op, Jump):
                    ops.append(op)
                    pointer = accumulator = None
                    at += 1
                    continue
                size = 2 if op in (0x15, 0x16, 0x17, 0x1E) else 1
                operand = frag[at + 1] if size == 2 else None
                keep = True
                if op == 0x15 or 0x80 <= op < 0x90:
                    val = operand if op == 0x15 else op & 15
                    keep = val != pointer
                    pointer = val
                elif 0x90 <= op < 0xA0:
                    val = ("immediate", op & 15)
                    keep = accumulator != val
                    accumulator = val
                elif op == 0x38:
                    keep = pointer is None or accumulator != ("memory", pointer)
                    accumulator = None if pointer is None else ("memory", pointer)
                elif op == 0x02:
                    accumulator = None if pointer is None else ("memory", pointer)
                elif op in (0x07, 0x13, 0x33):
                    pointer = None
                elif 0x28 <= op <= 0x2F or 0x39 <= op <= 0x3B:
                    # X/XD/XI exchange A with memory and LM with a DPh XOR loads it: both may move the pointer.
                    # VERIFIED: the linked ROM is byte-identical with this reset (make la303-check).
                    pointer = accumulator = None
                elif op in (
                    0x06,
                    0x08,
                    0x09,
                    0x0A,
                    0x0D,
                    0x0F,
                    0x10,
                    0x11,
                    0x12,
                    0x18,
                    0x19,
                    0x30,
                    0x32,
                    0x40,
                    0x4A,
                    0x4B,
                ):
                    accumulator = None
                elif op in (0x1D, 0x1F) or 0x68 <= op <= 0x6B or 0x78 <= op <= 0x7B:
                    if accumulator == ("memory", pointer):
                        accumulator = None
                if keep:
                    ops.extend(frag[at : at + size])
                at += size
            if ops:
                new.append(ops)
        self.items = new

    def link(self, size_only=False):
        for _ in range(18):
            labels, positions, pads, finish = self.layout()
            change = False
            for i, pos in positions.items():
                for op in self.items[i]:
                    if isinstance(op, Jump):
                        target = labels[op.target]
                        # Compact same-block branches. Only shorten a branch when
                        # its target stays in the same 64-byte block after layout.
                        short = (
                            (target < 64 and target % 4 == 0)
                            if op.call
                            else (((pos & ~255) | ((pos + 1) & 0xC0)) == (target & ~63))
                        )
                        if op.short != short:
                            change = True
                            op.short = short
                        pos += 1 if op.short else 2
                    else:
                        pos += 1
            if not change:
                break
        # Freeze the sizes. A 64-byte boundary oscillation is settled by
        # promoting branches to absolute form, which always terminates.
        while True:
            labels, positions, pads, finish = self.layout()
            invalid = []
            for i, pos in positions.items():
                for op in self.items[i]:
                    if isinstance(op, Jump):
                        target = labels[op.target]
                        invalid_short = (
                            (target >= 64 or target % 4 != 0)
                            if op.call
                            else (((pos & ~255) | ((pos + 1) & 0xC0)) != (target & ~63))
                        )
                        if op.short and invalid_short:
                            invalid.append(op)
                        pos += 1 if op.short else 2
                    else:
                        pos += 1
            if not invalid:
                break
            for j in invalid:
                j.short = False
        if size_only:
            return finish
        if finish > LIMIT:
            raise ValueError(
                f"{finish} executable bytes exceeds physical 2000-byte mask"
            )
        out = bytearray(2048)
        out[0x3C] = 0x48  # RT, hardware interrupt vector
        for start, end in pads:
            out[start : start + 2] = bytes([0xA0 | (end >> 8), end & 255])
        for i, pos in positions.items():
            for op in self.items[i]:
                if isinstance(op, Jump):
                    target = labels[op.target]
                    code = (
                        bytes(
                            [
                                (
                                    (0xB0 | (target >> 2))
                                    if op.call
                                    else (0xC0 | (target & 63))
                                )
                            ]
                        )
                        if op.short
                        else bytes(
                            [(0xA8 if op.call else 0xA0) | (target >> 8), target & 255]
                        )
                    )
                    out[pos : pos + len(code)] = code
                    pos += len(code)
                else:
                    out[pos] = op
                    pos += 1
        return (
            bytes(out),
            {k: v for k, v in labels.items() if not k.startswith(".")},
            finish,
        )


def literal(node):
    if isinstance(node, ast.Constant):
        return int(node.value, 0)
    if isinstance(node, ast.UnaryOp) and node.op == "~":
        return ~literal(node.expr)
    raise ValueError(f"expected constant: {node}")


def addr(node):
    if isinstance(node, ast.ArrayRef) and node.name.name == "r":
        return literal(node.subscript)
    raise ValueError(f"expected RAM location: {node}")


def flag(node):
    if isinstance(node, ast.ArrayRef) and node.name.name == "f":
        return literal(node.subscript)
    return None


def dp(i):
    return [0x80 | i] if i < 16 else [0x15, i]


def bitno(x):
    if x not in (1, 2, 4, 8):
        raise ValueError(f"not a nibble bit {x}")
    return x.bit_length() - 1


class Compiler:
    def __init__(self):
        self.e = Emitter()
        self.lit = self.e.put
        self.loops = []
        self.parameter = None

    def load(self, node):
        if isinstance(node, ast.ID) and node.name == self.parameter:
            pass  # the single leaf parameter arrives in ACC
        elif isinstance(node, ast.Constant):
            self.lit(0x90 | (literal(node) & 15))
        elif isinstance(node, ast.ArrayRef):
            if addr(node) in (0x7A, 0x7B):
                self.lit(0x4A + addr(node) - 0x7A, 0x42 + addr(node) - 0x7A)
            else:
                self.lit(*dp(addr(node)), 0x38)
        elif isinstance(node, ast.FuncCall):
            self.call(node)
        elif isinstance(node, ast.UnaryOp):
            self.load(node.expr)
            self.lit({"~": 0x10, "-": 0x11}[node.op])
        elif isinstance(node, ast.BinaryOp):
            a, b = node.left, node.right
            if node.op == "-":
                self.load(b)
                self.lit(0x10, *dp(addr(a)), 0x1B, 0x19)
                return
            if isinstance(a, ast.ArrayRef):
                a, b = b, a
            self.load(a)
            if node.op == "+":
                self.lit(
                    *dp(addr(b)), 0x0B, 0x19
                )  # addition leaves carry for overflow()
            elif node.op == "^":
                self.lit(*dp(addr(b)), 0x18)
            else:
                raise ValueError(f"unsupported expression {node.op}")
        else:
            raise ValueError(f"expected nibble expression: {node}")

    def call(self, n):
        name = n.name.name
        a = n.args.exprs if n.args else []
        if name == "input":
            p = literal(a[0])
            self.lit(0x40) if p == 0 else self.lit(*dp(p), 0x32)
        elif name == "sample_port":
            port = literal(a[0])
            self.lit(0x40) if port == 0 else self.lit(*dp(port), 0x32)
            self.lit(*dp(addr(a[1].expr)), 0x28)
        elif name == "out":
            p = literal(a[0])
            self.load(a[1])
            self.lit(0x44) if p == 4 else self.lit(*dp(p), 0x0E)
        elif name in ("raise_pin", "lower_pin"):
            p, b = literal(a[0]), literal(a[1])
            if p == 4:
                self.lit((0x74 if name == "raise_pin" else 0x64) + b)
            else:
                self.lit(*dp(p), (0x70 if name == "raise_pin" else 0x60) + b)
        elif name == "clear_work_ram":
            # IND wraps at the bank boundary. LM flips DPH to reach each next bank.
            loop = ".outline.zerobank"
            self.lit(
                *dp(0x40),
                0x90,
                Jump(loop, True),
                *dp(0),
                Jump(loop, True),
                0x39,
                Jump(loop, True),
                0x3B,
                Jump(loop, True),
                0x39,
                Jump(loop, True),
            )
        elif name == "wait_tick":
            top = self.e.unique()
            self.e.label(top)
            self.e.put(0x03, Jump(top))
        elif name == "rotate_external":
            self.lit(
                *dp(2),
                0x32,
                *dp(addr(a[0].expr)),
                0x28,
                Jump("write_nibble", call=True),
            )
        elif name == "one_hot":
            self.lit(*dp(addr(a[0])), Jump(".outline.onehot", True))
        elif name == "shift_right":
            self.load(a[0])
            self.lit(0x0B, 0x30)
        elif name in ("increment_pair", "decrement_pair"):
            low, high = (addr(x.expr) for x in a)
            code = 0x1D if name == "increment_pair" else 0x1F
            end = self.e.unique()
            self.lit(*dp(low), code, Jump(end))
            self.lit(*dp(high), code, 0)
            self.e.label(end)
        elif name == "add_to_pair":
            # ADS leaves the low result in A and skips the jump when it carries.
            addend, high = addr(a[1]), addr(a[2].expr)
            self.load(a[0])
            end = self.e.unique()
            self.lit(*dp(addend), 0x0B, 0x09, Jump(end), *dp(high), 0x1D, 0)
            self.e.label(end)
        elif name == "add_carry":
            x, y = a
            if isinstance(x, ast.ArrayRef):
                x, y = y, x
            self.load(x)
            self.lit(*dp(addr(y)), 0x19)
        elif name == "read_index":
            if isinstance(a[1], ast.Constant):
                self.lit(*dp(literal(a[0]) + literal(a[1])), 0x38)
                return
            self.load(a[1])
            self.lit(*dp(literal(a[0])), 0x07, 0x38)
        elif name in ("write_index", "exchange_index"):
            self.load(a[2])
            self.lit(0x43)
            self.load(a[1])
            self.lit(
                *dp(literal(a[0])),
                0x07,
                0x4B,
                0x28 if name == "exchange_index" else 0x02,
            )
        elif name == "delay":
            self.lit(*([0] * literal(a[0])))
        else:
            if a:
                if len(a) != 1:
                    raise ValueError("only one ACC parameter available")
                self.load(a[0])
            if name in self.inline:
                saved = self.inline_exit
                self.inline_exit = self.e.unique()
                self.stmt(self.funcs[name].body)
                self.e.label(self.inline_exit)
                self.inline_exit = saved
            else:
                self.lit(Jump(name, call=True))

    def test(self, n):
        """Return the test prefix and sense of the uCOM 'skip next' instruction."""
        if isinstance(n, ast.UnaryOp) and n.op in ("++", "p--"):
            return [*dp(addr(n.expr)), 0x1D if n.op == "++" else 0x1F], False
        if flag(n) is not None:
            bit = flag(n)
            return ([0x5C + bit] if bit < 4 else [*dp(8), 0x58 + bit - 4]), True
        if isinstance(n, ast.UnaryOp) and n.op == "!":
            code, s = self.test(n.expr)
            return code, not s
        if isinstance(n, ast.FuncCall) and n.name.name == "overflow":
            return [0x04], True
        if isinstance(n, ast.BinaryOp) and n.op == "&":
            b = bitno(literal(n.right))
            if isinstance(n.left, ast.ArrayRef):
                return dp(addr(n.left)) + [0x58 + b], True
            self.load(n.left)
            return [0x24 + b], True
        if (
            isinstance(n, ast.BinaryOp)
            and n.op == ">="
            and isinstance(n.right, ast.Constant)
        ):
            bound = literal(n.right)
            if not 0 < bound < 16:
                raise ValueError("four-bit comparison bound")
            return [0x90 + (16 - bound), *dp(addr(n.left)), 0x08], True
        if isinstance(n, ast.BinaryOp) and n.op in ("==", "!="):
            if isinstance(n.left, ast.ArrayRef) and isinstance(n.right, ast.Constant):
                return [
                    0x90 | (literal(n.right) & 15),
                    *dp(addr(n.left)),
                    0x0C,
                ], n.op == "=="
            self.load(n.left)
            if isinstance(n.right, ast.ArrayRef):
                return dp(addr(n.right)) + [0x0C], n.op == "=="
            return [0x17, literal(n.right) & 15], n.op == "=="
        if isinstance(n, ast.ArrayRef):
            return [0x90, *dp(addr(n)), 0x0C], False
        self.load(n)
        return [0x17, 0], False

    def branch(self, n, label, on_true=False):
        if (
            isinstance(n, ast.FuncCall)
            and n.name.name == "exchange_changed"
            and not on_true
        ):
            page, at, value, previous = n.args.exprs
            changed = self.e.unique()
            if addr(value) != 0x7B:
                self.load(value)
                self.lit(0x43)
            self.load(at)
            self.lit(*dp(literal(page)), 0x07, 0x4B)
            if addr(value) == 0x7B:
                self.lit(0x43)
            self.lit(0x0C, Jump(changed), Jump(label))
            self.e.label(changed)
            self.lit(0x28, *dp(addr(previous.expr)), 0x02)
            return
        if (
            isinstance(n, ast.FuncCall)
            and n.name.name == "first_rising"
            and not on_true
        ):
            now, old, answer = n.args.exprs
            found = self.e.unique()
            self.load(now)
            self.lit(*dp(addr(old)))
            for bit in range(4):
                nxt = self.e.unique() if bit < 3 else label
                self.lit(0x58 + bit, 0x24 + bit, Jump(nxt), 0x90 + bit)
                if bit < 3:
                    self.lit(Jump(found))
                    self.e.label(nxt)
            self.e.label(found)
            self.lit(*dp(addr(answer.expr)), 0x02)
            return
        if isinstance(n, ast.FuncCall) and n.name.name == "same_bit" and not on_true:
            a, ia, b, ib = n.args.exprs
            shift = literal(ia) - literal(ib)
            if shift < 0:
                raise ValueError("bit comparisons rotate right")
            self.load(a)
            self.lit(*([0x30] * shift), *dp(addr(b)), 0x34 + literal(ib), Jump(label))
            return
        if isinstance(n, ast.FuncCall) and n.name.name == "same_octave" and not on_true:
            a, b = n.args.exprs
            self.load(a)
            self.lit(*dp(addr(b)), 0x34, Jump(label), 0x35, Jump(label))
            return
        if isinstance(n, ast.BinaryOp) and n.op in ("&&", "||"):
            if (n.op == "||") == on_true:
                self.branch(n.left, label, on_true)
                self.branch(n.right, label, on_true)
            else:
                done = self.e.unique()
                self.branch(n.left, done, not on_true)
                self.branch(n.right, label, on_true)
                self.e.label(done)
            return
        op, skip_true = self.test(n)
        if len(op) == 1 and (0x20 <= op[0] <= 0x23 or 0x5C <= op[0] <= 0x5F):
            # The flag-register tests have complementary skip instructions.
            if skip_true == on_true:
                op = [(op[0] & 3) | (0x20 if op[0] >= 0x5C else 0x5C)]
            self.lit(*op, Jump(label))
        elif skip_true != on_true:
            self.lit(*op, Jump(label))
        else:
            after = self.e.unique()
            self.lit(*op, Jump(after), Jump(label))
            self.e.label(after)

    def stmt(self, n):
        if n is None:
            return
        if isinstance(n, ast.Compound):
            for x in n.block_items or []:
                self.stmt(x)
        elif isinstance(n, ast.Assignment):
            if flag(n.lvalue) is not None:
                if n.op != "=" or literal(n.rvalue) not in (0, 1):
                    raise ValueError("Flag registers take a constant zero or one")
                bit = flag(n.lvalue)
                if bit < 4:
                    self.lit((0x7C if literal(n.rvalue) else 0x6C) + bit)
                else:
                    self.lit(*dp(8), (0x78 if literal(n.rvalue) else 0x68) + bit - 4)
                return
            num = addr(n.lvalue)
            if n.op in ("|=", "&=", "^="):
                v = literal(n.rvalue) & 15
                if n.op == "^=":
                    self.lit(0x90 | v, *dp(num), 0x18, 0x02)
                else:
                    mask = v if n.op == "|=" else (~v & 15)
                    self.lit(
                        *dp(num),
                        *[
                            (0x78 if n.op == "|=" else 0x68) + b
                            for b in range(4)
                            if mask >> b & 1
                        ],
                    )
            else:
                self.load(n.rvalue)
                if num in (0x7A, 0x7B):
                    self.lit(0x42 + num - 0x7A)
                else:
                    self.lit(*dp(num), 0x02)
        elif isinstance(n, ast.FuncCall):
            self.call(n)
        elif isinstance(n, ast.UnaryOp) and n.op in ("p++", "++", "p--", "--"):
            self.lit(*dp(addr(n.expr)), 0x1D if "+" in n.op else 0x1F, 0x00)
        elif isinstance(n, ast.If):
            # Test a RAM bit and update a port bit with the same DPL. Both
            # instructions address their operands through DP, so this is a
            # single hardware skip with no intervening branch or reload.
            cond, body = n.cond, n.iftrue
            if (
                isinstance(cond, ast.BinaryOp)
                and cond.op == "&"
                and isinstance(cond.left, ast.ArrayRef)
                and isinstance(n.iftrue, ast.FuncCall)
                and isinstance(n.iffalse, ast.FuncCall)
                and n.iftrue.name.name == n.iffalse.name.name == "out"
            ):
                yes, no = n.iftrue.args.exprs, n.iffalse.args.exprs
                if all(isinstance(v, ast.Constant) for v in [*yes, *no]) and literal(
                    yes[0]
                ) == literal(no[0]):
                    port = literal(yes[0])
                    self.lit(
                        *dp(addr(cond.left)),
                        0x58 + bitno(literal(cond.right)),
                        0x90 + literal(no[1]),
                        0x90 + literal(yes[1]),
                    )
                    self.lit(0x44) if port == 4 else self.lit(*dp(port), 0x0E)
                    return
            if (
                not n.iffalse
                and isinstance(cond, ast.UnaryOp)
                and cond.op == "!"
                and isinstance(cond.expr, ast.BinaryOp)
                and cond.expr.op == "&"
                and isinstance(cond.expr.left, ast.ArrayRef)
                and isinstance(body, ast.FuncCall)
                and body.name.name in ("lower_pin", "raise_pin")
            ):
                loc = addr(cond.expr.left)
                port, b = (literal(x) for x in body.args.exprs)
                if loc & 15 == port:
                    self.lit(
                        *dp(loc),
                        0x58 + bitno(literal(cond.expr.right)),
                        (0x60 if body.name.name == "lower_pin" else 0x70) + b,
                    )
                    return
            tail = self.e.unique()
            alt = self.e.unique() if n.iffalse else tail
            self.branch(n.cond, alt)
            self.stmt(n.iftrue)
            if n.iffalse:
                self.e.jump(tail)
                self.e.label(alt)
                self.stmt(n.iffalse)
            self.e.label(tail)
        elif isinstance(n, ast.While):
            top = self.e.unique()
            end = self.e.unique()
            self.e.label(top)
            if not isinstance(n.cond, ast.Constant):
                self.branch(n.cond, end)
            self.loops.append(end)
            self.stmt(n.stmt)
            self.loops.pop()
            self.e.jump(top)
            self.e.label(end)
        elif isinstance(n, ast.DoWhile):
            if isinstance(n.cond, ast.Constant) and not literal(n.cond):
                self.stmt(n.stmt)
                return
            top = self.e.unique()
            end = self.e.unique()
            self.e.label(top)
            self.loops.append(end)
            self.stmt(n.stmt)
            self.loops.pop()
            if not isinstance(n.cond, ast.Constant):
                self.branch(n.cond, top, True)
            elif literal(n.cond):
                self.e.jump(top)
            self.e.label(end)
        elif isinstance(n, ast.Break):
            self.e.jump(self.loops[-1])
        elif isinstance(n, ast.Return):
            if n.expr:
                self.load(n.expr)
            if self.inline_exit is not None:
                self.e.jump(self.inline_exit)
            else:
                self.lit(0x48)
        else:
            raise ValueError(f"unsupported C statement {n}")

    def build(self, tree):
        self.e.jump("boot")
        # Whole functions can move freely. This order fits their local jumps
        # and frequently called subroutines into the uCOM ROM page geometry.
        order = [
            "write_nibble",
            "addr_pattern",
            "read_step",
            "marker_address",
            "boot",
            "pitch_cursor",
            "apply_slot",
            "reset_play",
            "read_assignment",
            "bar_start",
            "make_rows",
            "finish_digits",
            "read_buffer",
            "sync_panel",
            "clock_edge",
            "panel_event",
            "address_track",
            "contact",
            "edit_timing",
            "clear_steps",
            "scan_keys",
            "tap_press",
            "play_note",
            "bar_digit",
            "shift_bars",
        ]
        funcs = {f.decl.name: f for f in tree.ext if isinstance(f, ast.FuncDef)}
        self.funcs = funcs
        self.inline = set(("bar_digit", "make_rows"))
        self.inline_exit = None
        for name in dict.fromkeys([s for s in order if s in funcs] + list(funcs)):
            if name in self.inline:
                continue
            f = funcs[name]
            self.parameter = None
            parms = f.decl.type.args
            if parms and len(parms.params) == 1:
                self.parameter = getattr(parms.params[0], "name", None)
            self.e.label(f.decl.name)
            self.stmt(f.body)
            if not isinstance(f.body.block_items[-1], (ast.Return, ast.While)):
                self.lit(0x48)
        self.e.label(".outline.zerobank")
        self.lit(0x02, 0x33, Jump(".outline.zerobank"), 0x48)
        low = self.e.unique()
        self.e.label(".outline.onehot")
        self.lit(0x59, Jump(low), 0x94, 0x58, 0x48, 0x98, 0x48)
        self.e.label(low)
        self.lit(0x91, 0x58, 0x48, 0x92, 0x48)
        self.e.optimize()
        self.e.items = pack(self.e.items, Jump)
        choose_layout(self.e)
        return self.e.link()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--symbols", type=Path)
    opt = p.parse_args()
    src = subprocess.check_output(
        ["cc", "-E", "-P", str(HERE / "controller.c")], text=True
    )
    image, symbols, used = Compiler().build(c_parser.CParser().parse(src))
    opt.output.parent.mkdir(exist_ok=True, parents=True)
    opt.output.write_bytes(image)
    if opt.symbols:
        opt.symbols.write_text(json.dumps(symbols, indent=2) + "\n")
    print(f"LA-303: {len(image)} bytes; last linked address 0x{used-1:03x}")


if __name__ == "__main__":
    main()
