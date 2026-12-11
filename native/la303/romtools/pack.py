# SPDX-License-Identifier: GPL-3.0-only
"""Compact the LA-303 frontend's polled uCOM-43 program before address relaxation.

Operands and skip targets are indivisible. A return-with-skip subroutine must also
keep its call together with the caller's next instruction when crossing a page.
"""

from collections import Counter
from copy import copy
from dataclasses import dataclass, field


@dataclass
class Inst:
    """One physical CPU instruction, with labels before it and any implied skip."""

    op: object
    arg: int | None = None
    labels: list = field(default_factory=list)
    no_skip: bool = False
    returns_skip: bool = False

    def raw(self):
        return [self.op] if self.arg is None else [self.op, self.arg]

    def key(self):
        if isinstance(self.op, int):
            return self.op, self.arg, self.no_skip
        return ("call" if self.op.call else "jump", self.op.target, self.returns_skip)


TWO = {0x14, 0x15, 0x16, 0x17, 0x1E}
SKIP = {
    3,
    4,
    5,
    8,
    9,
    12,
    13,
    15,
    19,
    22,
    23,
    29,
    31,
    51,
    *range(0x20, 0x28),
    *range(0x2C, 0x30),
    *range(0x34, 0x38),
    *range(0x3C, 0x40),
    *range(0x50, 0x60),
}
A_SET = {0x38, 0x32, 0x40, 0x12, *range(0x90, 0xA0)}
A_PASS = {
    0,
    1,
    3,
    4,
    5,
    0xB,
    0x13,
    0x14,
    0x15,
    0x16,
    0x1A,
    0x1B,
    0x1D,
    0x1E,
    0x1F,
    0x31,
    0x33,
    *range(0x50, 0x54),
    *range(0x58, 0x80),
    *range(0x80, 0x90),
}


def flatten(items):
    """Split frontend fragments at instruction boundaries. Keep compiler jump objects symbolic."""
    nodes, pending = [], []
    for frag in items:
        if isinstance(frag, str):
            pending.append(frag)
            continue
        i = 0
        while i < len(frag):
            op = frag[i]
            if isinstance(op, int) and (op >= 0xA0 or op in (0x31, 0x41, 0x49)):
                raise ValueError(
                    "input requires symbolic jumps, ordinary returns and polled interrupts"
                )
            if not isinstance(op, int):
                op = copy(op)
            length = 2 if isinstance(op, int) and op in TWO else 1
            nodes.append(Inst(op, frag[i + 1] if length == 2 else None, pending))
            pending = []
            i += length
    if pending and any(not name.startswith(".") for name in pending):
        raise ValueError("dangling function label in controller")
    return nodes


def numeric(node, opcode=None):
    return isinstance(node.op, int) and (opcode is None or opcode == node.op)


def is_jump(node):
    return not numeric(node) and not node.op.call


def is_skip(node):
    return node.returns_skip or (not node.no_skip and numeric(node) and node.op in SKIP)


def guarded(nodes, i):
    return i > 0 and is_skip(nodes[i - 1])


def position(nodes):
    return {name: i for i, n in enumerate(nodes) for name in n.labels}


def literal(node):
    return numeric(node) and 0x90 <= node.op < 0xA0


def dp(node):
    if numeric(node, 0x15):
        return node.arg
    if numeric(node) and 0x80 <= node.op < 0x90:
        return node.op & 15
    return None


def terminal(node):
    return is_jump(node) or numeric(node, 0x48) or numeric(node, 0x49)


def emit(nodes):
    """Bundle guarded instructions so page padding can never consume a pending skip."""
    result = []
    i = 0
    while i < len(nodes):
        result.extend(nodes[i].labels)
        frag = nodes[i].raw()
        while is_skip(nodes[i]) and i + 1 < len(nodes):
            i += 1
            if nodes[i].labels:
                raise ValueError(f"target inside guarded fragment: {nodes[i].labels}")
            frag.extend(nodes[i].raw())
        result.append(frag)
        i += 1
    return result


def unneeded_a(nodes, i):
    """After replacing a store with exchange, prove the old A will be overwritten."""
    visited = set()
    todo = [i]
    while todo:
        j = todo.pop()
        if j in visited:
            continue
        visited.add(j)
        if j >= len(nodes):
            return False
        n = nodes[j]
        if is_jump(n):
            return False
        if not numeric(n):
            return False
        if n.op in A_SET:
            continue
        if n.op not in A_PASS:
            return False
        todo.append(j + 1)
        if is_skip(n):
            todo.append(j + 2)
    return True


def short_dp(nodes):
    """Fold pointer moves into memory operations, using only provably nonwrapping XI/XD.

    XM stores A and reads the old nibble back. It can replace S only if something
    overwrites A before use. LD/LM can flip a bank after loading the original nibble.
    """
    pointer = None
    i = 0
    while i < len(nodes):
        n = nodes[i]
        if n.labels:
            pointer = None
        if not numeric(n):
            pointer = None
            i += 1
            continue
        if guarded(nodes, i):
            pointer = None
            i += 1
            continue
        if pointer is not None and n.op in (0x02, 0x38) and i + 1 < len(nodes):
            k = i + 1
            has_literal = literal(nodes[k]) and not nodes[k].labels
            if has_literal:
                k += 1
            target = dp(nodes[k]) if k < len(nodes) and not nodes[k].labels else None
            if target is not None:
                low = pointer & 15
                want = target & 15
                mask = (pointer ^ target) >> 4
                if mask < 4:
                    op = None
                    if n.op == 0x38 and low == want:
                        op = 0x38
                    if n.op == 0x02 and (has_literal or unneeded_a(nodes, k + 1)):
                        if want == low:
                            op = 0x28
                        elif want == low + 1:
                            op = 0x3C
                        elif want == low - 1:
                            op = 0x2C
                    if op is not None and not (
                        has_literal and k + 1 < len(nodes) and literal(nodes[k + 1])
                    ):
                        n.op = op | mask
                        n.no_skip = True
                        del nodes[k]
                        pointer = target
                        i += 1
                        continue
        target = dp(n)
        if target is not None:
            if pointer is not None and n.op == 0x15 and (pointer >> 4) == (target >> 4):
                if (target & 15) == (pointer & 15) + 1:
                    n.op, n.arg, n.no_skip = 0x33, None, True
                elif (target & 15) == (pointer & 15) - 1:
                    n.op, n.arg, n.no_skip = 0x13, None, True
            pointer = target
        elif (
            n.op in (0x07, 0x13, 0x33, 0x4C, 0x4D, 0x4E, 0x4F)
            or (0x28 <= n.op <= 0x2F or 0x38 <= n.op <= 0x3F)
            and n.op != 0x38
        ):
            pointer = None
        i += 1


def redirect(nodes):
    """Thread direct branches, including unconditional branches to a return."""
    loc = position(nodes)
    for n in nodes:
        if numeric(n):
            continue
        seen = set()
        label = n.op.target
        while label not in seen and is_jump(nodes[loc[label]]):
            seen.add(label)
            label = nodes[loc[label]].op.target
        n.op.target = label
        if not n.op.call and numeric(nodes[loc[label]], 0x48):
            n.op, n.arg = 0x48, None


def trim(nodes):
    """Drop redundant branches and merge ordinary call/return into a tail jump."""
    loc = position(nodes)
    targets = Counter(n.op.target for n in nodes if not numeric(n))
    drop = set()
    for i, n in enumerate(nodes):
        if guarded(nodes, i):
            continue
        if (
            not numeric(n)
            and n.op.call
            and not n.returns_skip
            and i + 1 < len(nodes)
            and numeric(nodes[i + 1], 0x48)
        ):
            n.op.call = False
            if not nodes[i + 1].labels:
                drop.add(i + 1)
        elif is_jump(n) and loc[n.op.target] == i + 1 and not n.labels:
            if i and i + 1 < len(nodes) and literal(nodes[i - 1]) and literal(nodes[i + 1]):
                continue
            drop.add(i)
        elif i + 4 < len(nodes) and is_skip(n) and is_jump(nodes[i + 1]) and is_jump(nodes[i + 2]):
            enter, exit = nodes[i + 1].op.target, nodes[i + 2].op.target
            if (
                loc[enter] == i + 3
                and loc[exit] == i + 4
                and not nodes[i + 1].labels
                and not nodes[i + 2].labels
            ) and all(
                t.startswith(".") and (targets[t] == int(t == enter)) for t in nodes[i + 3].labels
            ):
                drop |= {i + 1, i + 2}
                nodes[i + 3].labels = []
    nodes[:] = [n for i, n in enumerate(nodes) if i not in drop]


def rm_unreachable(nodes):
    loc = position(nodes)
    todo = [0]
    seen = set()
    while todo:
        i = todo.pop()
        if i in seen or i >= len(nodes):
            continue
        seen.add(i)
        n = nodes[i]
        if not numeric(n):
            todo.append(loc[n.op.target])
        if not terminal(n):
            todo.append(i + 1)
        if is_skip(n):
            todo.append(i + 2)
    nodes[:] = [n for i, n in enumerate(nodes) if i in seen]


def suffixes(nodes, jump_type, phase=""):
    """Share identical function or basic-block tails through an ordinary branch."""
    seq = 0
    while True:
        candidates = {}
        best = None
        for hi, n in enumerate(nodes):
            if not terminal(n) or guarded(nodes, hi):
                continue
            sig = []
            cost = 0
            for start in range(hi, max(-1, hi - 50), -1):
                cur = nodes[start]
                if start < hi and (nodes[start + 1].labels or terminal(cur)):
                    break
                if guarded(nodes, start):
                    break
                sig.append(cur.key())
                cost += 2 if cur.arg is not None or not numeric(cur) else 1
                if cost < 4:
                    continue
                if literal(cur) and start > 0 and literal(nodes[start - 1]):
                    continue
                key = tuple(sig)
                slots = candidates.setdefault(key, [])
                slots.append((start, hi))
                score = (cost - 2) * (len(slots) - 1)
                if score > 0 and (best is None or score > best[0]):
                    best = score, slots
        if best is None:
            return
        slots = best[1]
        a, _ = slots[0]
        seq += 1
        label = f".shared.{phase}{seq}"
        nodes[a].labels.append(label)
        for start, end in reversed(slots[1:]):
            nodes[start : end + 1] = [Inst(jump_type(label), labels=nodes[start].labels)]


def depths(nodes):
    """Traverse (instruction, concrete return-stack) pairs from reset.

    Both skip outcomes are reachable unless a folded increment/decrement is known
    not to wrap. RTS resumes at the caller's second instruction. None means there
    is at least one path needing a fourth stack entry.
    """
    labels = position(nodes)
    todo = [(0, ())]
    seen = set()
    maximum = [-1] * len(nodes)
    while todo:
        i, stack = todo.pop()
        if (i, stack) in seen or i >= len(nodes):
            continue
        seen.add((i, stack))
        maximum[i] = max(maximum[i], len(stack))
        node = nodes[i]
        if is_jump(node):
            todo.append((labels[node.op.target], stack))
        elif not numeric(node):
            if len(stack) >= 3:
                return None
            todo.append((labels[node.op.target], stack + (i + 1,)))
        elif node.op in (0x48, 0x49):
            if stack:
                todo.append((stack[-1] + int(node.op == 0x49), stack[:-1]))
        elif node.op in (0x41, 0x31):
            raise ValueError("outlining requires statically known PC and interrupts disabled")
        else:
            todo.append((i + 1, stack))
            if is_skip(node):
                todo.append((i + 2, stack))
    return maximum


def outline(nodes, jump_type, phase=""):
    """Share repeated instruction strings as real ROM subroutines, checking stack depth.

    A sequence ending in a condition appends RT followed by RTS. The true path
    skips RT and propagates the skip to the caller. Reject overlap, internal labels,
    interrupted immediate-load runs and any candidate exceeding three active calls.
    """
    seq = 0
    while True:
        maximum = depths(nodes)
        if maximum is None:
            raise ValueError("hardware call stack overflow")
        candidates = {}
        tails = {}
        for i, n in enumerate(nodes):
            if maximum[i] < 0 or guarded(nodes, i):
                continue
            if literal(n) and i and literal(nodes[i - 1]):
                continue
            key = []
            cost = 0
            for j in range(i, min(i + 24, len(nodes))):
                node = nodes[j]
                if (j > i and node.labels) or terminal(node):
                    break
                key.append(node.key())
                cost += 2 if node.arg is not None or not numeric(node) else 1
                if cost < 3 or (is_skip(node) and (j + 1 >= len(nodes) or nodes[j + 1].labels)):
                    continue
                if literal(node) and j + 1 < len(nodes) and literal(nodes[j + 1]):
                    continue
                skey = tuple(key)
                if (
                    j + 1 < len(nodes)
                    and numeric(nodes[j + 1], 0x48)
                    and (not is_skip(node) or (j + 2 < len(nodes) and numeric(nodes[j + 2], 0x49)))
                ):
                    tails[skey] = i, j
                if max(maximum[i : j + 1]) > 2:
                    continue
                if skey not in candidates:
                    candidates[skey] = [cost, [], is_skip(node)]
                hits = candidates[skey][1]
                if not hits or i > hits[-1][1]:
                    hits.append((i, j))
        bestlist = []
        for skey, (cost, hits, conditional) in candidates.items():
            reuse = tails.get(skey)
            if reuse:
                hits = [(a, b) for a, b in hits if b < reuse[0] or a > reuse[1]]
                gain = len(hits) * (cost - 2)
            else:
                gain = len(hits) * (cost - 2) - cost - 1 - int(conditional)
                if (
                    hits
                    and not numeric(nodes[hits[0][1]])
                    and nodes[hits[0][1]].op.call
                    and not guarded(nodes, hits[0][1])
                ):
                    gain += 1 + int(conditional)
            bestlist.append((gain, cost, conditional, hits, reuse))
        bestlist.sort(key=lambda t: (t[0], t[1], t[2], t[3]), reverse=True)
        for gain, cost, conditional, hits, reuse in bestlist:
            if gain <= 0:
                return
            seq += 1
            label = f".reuse.{phase}{seq}" if reuse else f".outline.{phase}{seq}"
            trial = list(nodes)
            a, b = reuse or hits[0]
            if reuse:
                first = copy(trial[a])
                first.labels = [*first.labels, label]
                trial[a] = first
            else:
                block = [
                    Inst(
                        n.op,
                        n.arg,
                        [label] if i == 0 else [],
                        n.no_skip,
                        n.returns_skip,
                    )
                    for i, n in enumerate(nodes[a : b + 1])
                ]
                if not numeric(block[-1]) and block[-1].op.call and not guarded(nodes, b):
                    block[-1].op = jump_type(block[-1].op.target)
                    block[-1].returns_skip = False
                    trial.extend(block)
                else:
                    trial.extend(block + [Inst(0x48)] + ([Inst(0x49)] if conditional else []))
            for a, b in reversed(hits):
                if (a, b) != reuse:
                    trial[a : b + 1] = [
                        Inst(
                            jump_type(label, True),
                            labels=nodes[a].labels,
                            returns_skip=conditional,
                        )
                    ]
            if depths(trial) is not None:
                nodes[:] = trial
                break
        else:
            return


def propagate(nodes):
    """Track known DP, A literal and A == RAM[DP] facts across branches.

    Intersect facts at joins and evaluate each reachable hardware return stack.
    A subroutine returns its final register facts to its actual continuation.
    """
    labels = position(nodes)
    empty = (None, None, None)
    entry, visited = {}, {}
    todo = [(0, (), empty)]
    concrete = depths(nodes) is not None

    def meet(left, right):
        return tuple(x if x == y else None for x, y in zip(left, right))

    def offer(i, s, new_stack=None):
        if i < len(nodes):
            todo.append((i, stack if new_stack is None else new_stack, s))

    while todo:
        i, stack, state = todo.pop()
        where = (i, stack)
        if where in visited:
            old = visited[where]
            state = meet(old, state)
            if state == old:
                continue
        visited[where] = state
        entry[i] = state if i not in entry else meet(entry[i], state)
        pointer, value, source = state
        n = nodes[i]
        if is_jump(n):
            offer(labels[n.op.target], state)
            continue
        if not numeric(n):
            if concrete:
                offer(labels[n.op.target], state, stack + (i + 1,))
            else:
                offer(labels[n.op.target], state)
                offer(i + 1, empty)
            continue
        op = n.op
        if op in (0x48, 0x49):
            if stack:
                offer(stack[-1] + int(op == 0x49), state, stack[:-1])
            continue
        target = dp(n)
        if target is not None:
            pointer = target
        elif literal(n):
            if i == 0 or not literal(nodes[i - 1]):
                value = op & 15
                source = None
            else:
                value = source = None
        elif op in range(0x38, 0x3C):
            if pointer is None or pointer != source:
                value = None
            source = pointer
            pointer = pointer ^ ((op & 3) << 4) if pointer is not None else None
        elif op == 2:
            source = pointer
        elif op in (0x13, 0x33):
            if pointer is not None:
                pointer = (pointer & 0x70) | ((pointer + (1 if op == 0x33 else -1)) & 15)
        elif op in (0x1D, 0x1F) or 0x68 <= op < 0x6C or 0x78 <= op < 0x7C:
            if source == pointer or pointer is None:
                source = None
        elif op == 0x07:
            pointer = (
                (pointer & 0x70) | value if pointer is not None and value is not None else None
            )
        elif op in range(0x28, 0x30) or op in range(0x3C, 0x40):
            if source != pointer or pointer is None:
                value = None
            source = None
            if pointer is not None:
                low = pointer & 15
                if op >= 0x3C:
                    low = (low + 1) & 15
                elif op >= 0x2C:
                    low = (low - 1) & 15
                pointer = ((pointer & 0x70) ^ ((op & 3) << 4)) | low
        elif op in (0x0D, 0x0F, 0x10, 0x11, 0x06, 0x0A):
            if value is not None:
                if op == 0x10:
                    value ^= 15
                elif op == 0x11:
                    value = (-value) & 15
                else:
                    value = (value + {0x0D: 1, 0x0F: -1, 6: 6, 10: 10}[op]) & 15
            source = None
        elif op in (0x42, 0x43, 0x46, 0x47) or 0x6C <= op < 0x70 or 0x7C <= op < 0x80:
            # General registers and the flag nibble also have aliases in high RAM.
            if source is not None and source >= 0x79:
                source = None
        elif op == 0x12:
            value = pointer & 15 if pointer is not None else None
            source = None
        elif op in (0x08, 0x09, 0x18, 0x19, 0x30, 0x32, 0x40, 0x4A, 0x4B):
            value = source = None
        else:
            harmless = {
                0,
                1,
                3,
                4,
                5,
                0xB,
                0x0C,
                0x0E,
                0x14,
                0x16,
                0x17,
                0x1A,
                0x1B,
                0x1E,
                0x31,
                0x42,
                0x43,
                0x44,
                *range(0x20, 0x28),
                *range(0x34, 0x38),
                *range(0x50, 0x68),
                *range(0x6C, 0x78),
                *range(0x7C, 0x80),
            }
            if op not in harmless:
                pointer = value = source = None
        out = (pointer, value, source)
        offer(i + 1, out)
        if is_skip(n):
            offer(i + 2, out)
    remove = set()
    for i, (pointer, value, source) in entry.items():
        n = nodes[i]
        if n.labels or guarded(nodes, i):
            continue
        if (
            i + 1 < len(nodes)
            and literal(nodes[i + 1])
            and (literal(n) or (i > 0 and literal(nodes[i - 1])))
        ):
            continue
        target = dp(n)
        if (
            target is not None
            and target == pointer
            or literal(n)
            and value == (n.op & 15)
            or numeric(n, 0x38)
            and pointer is not None
            and source == pointer
        ):
            remove.add(i)
        elif target is not None and n.op == 0x15 and pointer is not None:
            if target >> 4 == pointer >> 4 and target & 15 == value:
                n.op, n.arg = 0x07, None
            elif (
                (target & 15) == (pointer & 15)
                and (target ^ pointer) < 0x40
                and unneeded_a(nodes, i + 1)
            ):
                n.op, n.arg = 0x38 | ((target ^ pointer) >> 4), None
    previous = None
    for i, node in enumerate(nodes):
        if i in remove:
            continue
        if previous is not None and i > previous + 1 and literal(node) and literal(nodes[previous]):
            # Only the first LI of a contiguous run is effective. Keep a separator.
            for j in range(previous + 1, i):
                if not literal(nodes[j]):
                    remove.discard(j)
                    break
        previous = i
    nodes[:] = [n for i, n in enumerate(nodes) if i not in remove]


def select_literals(nodes, jump_type):
    """Use the uCOM-43's first-LI-wins rule to choose one of two constants."""
    seq = 0
    while True:
        where = position(nodes)

        def destination(i, positions=where):
            seen = set()
            while i < len(nodes) and is_jump(nodes[i]) and i not in seen:
                seen.add(i)
                i = positions[nodes[i].op.target]
            return i

        for i in range(len(nodes) - 2):
            if not is_skip(nodes[i]) or guarded(nodes, i):
                continue
            f = destination(i + 1)
            t = destination(i + 2)
            if f == t or max(f, t) >= len(nodes) or not literal(nodes[f]) or not literal(nodes[t]):
                continue
            # F either executes a JMP or immediately follows the test. If T is
            # the literal immediately following F, it depends on LI suppression.
            if t == f + 1 or f == t + 1:
                continue
            x, y = f + 1, t + 1
            if (literal(nodes[x]) if x < len(nodes) else True) or (
                literal(nodes[y]) if y < len(nodes) else True
            ):
                continue
            common = False
            for _ in range(20):
                x, y = destination(x), destination(y)
                if max(x, y) >= len(nodes):
                    break
                if x == y:
                    common = True
                    break
                if nodes[x].key() != nodes[y].key() or is_skip(nodes[x]) or literal(nodes[x]):
                    break
                if terminal(nodes[x]):
                    common = True
                    break
                x += 1
                y += 1
            if not common:
                continue
            target = t + 1
            seq += 1
            label = f".select.{seq}"
            nodes[target].labels.append(label)
            nodes[i + 1 : i + 1] = [
                Inst(nodes[f].op),
                Inst(nodes[t].op),
                Inst(jump_type(label)),
            ]
            rm_unreachable(nodes)
            redirect(nodes)
            trim(nodes)
            rm_unreachable(nodes)
            break
        else:
            return


def commute(nodes):
    # DP and immediate-A loads are independent and neither changes flags.
    for i in range(len(nodes) - 2):
        a, b, c = nodes[i : i + 3]
        if (
            literal(a)
            and dp(b) is not None
            and numeric(c)
            and c.op in (2, 12, 14)
            and not b.labels
            and not guarded(nodes, i)
            and not (i > 0 and literal(nodes[i - 1]))
        ):
            b.labels, a.labels = a.labels, []
            nodes[i], nodes[i + 1] = b, a


def tiny(nodes, jump_type, limit=7):
    """Offer up to seven frequent two-byte bodies to the low-page CZP allocator.

    A pair costs two bytes inline or one byte via CZP. Requiring six uses also
    covers the out-of-line body's return and its alignment in the low page.
    """
    for seq in range(limit):
        maximum = depths(nodes)
        hist = {}
        for i in range(len(nodes) - 2):
            a, b = nodes[i : i + 2]
            if maximum[i] not in (0, 1, 2) or maximum[i + 1] not in (0, 1, 2):
                continue
            if (
                not numeric(a)
                or not numeric(b)
                or a.arg is not None
                or b.arg is not None
                or b.labels
                or is_skip(a)
                or guarded(nodes, i)
                or terminal(a)
                or terminal(b)
            ):
                continue
            if is_skip(b) and nodes[i + 2].labels:
                continue
            if literal(a) and i and literal(nodes[i - 1]):
                continue
            if literal(b) and literal(nodes[i + 2]):
                continue
            h = hist.setdefault((a.key(), b.key()), [])
            if not h or h[-1] + 1 < i:
                h.append(i)
        options = sorted(
            hist.values(),
            key=lambda h: len(h) - int(is_skip(nodes[h[0] + 1])),
            reverse=True,
        )
        for hits in options:
            if len(hits) < 6:
                return
            a, b = nodes[hits[0] : hits[0] + 2]
            cond = is_skip(b)
            label = f".outline.tiny{seq}"
            trial = list(nodes)
            for i in reversed(hits):
                trial[i : i + 2] = [
                    Inst(
                        jump_type(label, True),
                        labels=nodes[i].labels,
                        returns_skip=cond,
                    )
                ]
            trial += [
                Inst(a.op, a.arg, [label], a.no_skip, a.returns_skip),
                Inst(b.op, b.arg, [], b.no_skip, b.returns_skip),
                Inst(0x48),
            ]
            if cond:
                trial.append(Inst(0x49))
            if depths(trial) is not None:
                nodes[:] = trial
                break
        else:
            return


def tail_calls(nodes):
    """Eliminate nested calls followed by RT, preserving a caller's skip continuations."""
    i = 0
    while i + 1 < len(nodes):
        n = nodes[i]
        if (
            not numeric(n)
            and n.op.call
            and not n.returns_skip
            and not guarded(nodes, i)
            and numeric(nodes[i + 1], 0x48)
        ):
            n.op.call = False
            if not nodes[i + 1].labels:
                del nodes[i + 1]
        i += 1


def label_aliases(nodes):
    """Use one branch name per instruction so equivalent tails compare equal."""
    labels = position(nodes)
    canonical = {
        i: next((k for k in n.labels if not k.startswith(".")), n.labels[0])
        for i, n in enumerate(nodes)
        if n.labels
    }
    used = set()
    for n in nodes:
        if not numeric(n):
            n.op.target = canonical[labels[n.op.target]]
            used.add(n.op.target)
    for n in nodes:
        n.labels = [k for k in n.labels if not k.startswith(".") or k in used]


def fold_const_index(nodes):
    """Resolve constant array indices whose memory load overwrites the accumulator."""
    for i in reversed(range(len(nodes) - 3)):
        a, b, c, d = nodes[i : i + 4]
        if (
            literal(a)
            and dp(b) is not None
            and numeric(c, 7)
            and numeric(d, 0x38)
            and not any(x.labels for x in (b, c, d))
            and not guarded(nodes, i)
            and not (i and literal(nodes[i - 1]))
        ):
            dest = (dp(b) & 0x70) | (a.op & 15)
            nodes[i : i + 3] = (
                [Inst(0x15, dest, a.labels)] if dest >= 16 else [Inst(0x80 | dest, labels=a.labels)]
            )


def share_inverted_tests(nodes, jump_type):
    """Use native RTS/RT to invert recurring predicates that branch over a body.

    For TEST; JMP body; JMP exit; body, the first jump is local. A shared
    TEST; RTS; RT returns directly to the exit jump when the test succeeds,
    and skips the exit jump otherwise. Prefixes can include operand setup.
    """
    sequence = 0
    while True:
        labels = position(nodes)
        maximum = depths(nodes)
        if maximum is None:
            raise ValueError("hardware call stack overflow")
        occurrences = {}
        for end in range(len(nodes) - 3):
            test, enter, leave = nodes[end : end + 3]
            if maximum[end] not in (0, 1, 2) or not numeric(test) or not is_skip(test):
                continue
            if not is_jump(enter) or not (is_jump(leave) or numeric(leave, 0x48)):
                continue
            if labels[enter.op.target] != end + 3 or enter.labels or leave.labels:
                continue
            for start in range(end, max(end - 7, -1), -1):
                operation = nodes[start]
                if maximum[start] not in (0, 1, 2) or guarded(nodes, start):
                    break
                if not numeric(operation) or terminal(operation):
                    break
                if start < end and (nodes[start + 1].labels or is_skip(operation)):
                    break
                if literal(operation) and start > 0 and literal(nodes[start - 1]):
                    continue
                key = tuple(v.key() for v in nodes[start : end + 1])
                hits = occurrences.setdefault(key, [])
                if not hits or start > hits[-1][1] + 1:
                    hits.append((start, end))
        candidates = []
        for key, hits in occurrences.items():
            size = sum(1 + int(op[1] is not None) for op in key)
            # Estimate a two-byte CAL unless frequent enough to earn a CZP slot.
            call_size = 1 if len(hits) >= 6 else 2
            saving = len(hits) * (size + 1 - call_size) - size - 2
            if saving > 0 and len(hits) >= 2:
                candidates.append((saving, size, hits))
        if not candidates:
            return
        _, _, hits = max(candidates)
        label = f".outline.not{sequence}"
        sequence += 1
        start, end = hits[0]
        block = [
            Inst(n.op, n.arg, [label] if i == 0 else [], n.no_skip, n.returns_skip)
            for i, n in enumerate(nodes[start : end + 1])
        ]
        for start, end in reversed(hits):
            nodes[start : end + 2] = [
                Inst(jump_type(label, True), labels=nodes[start].labels, returns_skip=True)
            ]
        nodes.extend([*block, Inst(0x49), Inst(0x48)])


def pack(items, jump_type):
    """Return ordinary linker fragments. All instructions run directly on the NEC CPU."""
    n = flatten(items)
    for _ in range(3):
        redirect(n)
        trim(n)
        rm_unreachable(n)
    label_aliases(n)
    fold_const_index(n)
    select_literals(n, jump_type)
    propagate(n)
    short_dp(n)
    commute(n)
    share_inverted_tests(n, jump_type)
    suffixes(n, jump_type)
    outline(n, jump_type)
    tiny(n, jump_type)
    tail_calls(n)
    for _ in range(2):
        redirect(n)
        trim(n)
        rm_unreachable(n)
    label_aliases(n)
    suffixes(n, jump_type, "b")
    outline(n, jump_type, "b")
    return emit(n)
