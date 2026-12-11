# SPDX-License-Identifier: GPL-3.0-only
"""Place native functions to use the one-byte CZP and page-local JCP encodings."""

from collections import Counter
from itertools import chain


def entry(label):
    return not label.startswith(".") or label.startswith(".outline.")


def ends_block(fragment):
    # The packer places a skip and its guarded instruction together. Only split
    # after a freestanding return or unconditional jump, preserving fallthrough.
    if len(fragment) != 1:
        return False
    op = fragment[0]
    return op in (0x48, 0x49) if isinstance(op, int) else not op.call


def groups(items, functions_only=True):
    result, current, labels = [], [], []
    for item in items:
        if isinstance(item, str):
            labels.append(item)
            continue
        if (
            current
            and labels
            and (not functions_only or any(map(entry, labels)))
            and ends_block(current[-1])
        ):
            result.append(current)
            current = []
        current.extend(labels)
        current.append(item)
        labels = []
    result.append(current + labels)
    return result


def choose_layout(emitter):
    """Keep the smallest measured order, counting exact linked bytes without emitting ROM."""
    blocks = groups(emitter.items)
    calls = Counter()
    estimated_size = []
    names = []
    branches = []
    for block in blocks:
        size = 0
        for item in block:
            if isinstance(item, str):
                continue
            for op in item:
                if isinstance(op, int):
                    size += 1
                else:
                    branches.append(op)
                    if op.call:
                        calls[op.target] += 1
                    size += 2
        estimated_size.append(size)
        names.append(next((s for s in block if isinstance(s, str) and entry(s)), ""))

    def measure(order):
        emitter.items = list(chain.from_iterable(blocks[i] for i in order))
        for branch in branches:
            branch.short = False
        return emitter.link(size_only=True)

    # The real reset transfer stays first. The first 15 four-byte entry points
    # of the low page can use CZP, with the final entry reserved for INT.
    best = list(range(len(blocks)))
    best_size = measure(best)
    if len(blocks) < 3:
        return
    movable = best[1:]
    cost = [4 * ((max(1, n) + 3) // 4) for n in estimated_size]
    for bias in range(4):
        # Try nearby packings for the low page. Cheap tie breaks use integers
        # only so firmware bytes are reproducible across Python/platform versions.
        rank = sorted(
            movable,
            key=lambda i: (
                (1000 * calls[names[i]] // cost[i] if estimated_size[i] <= 18 else 0)
                + 10 * bias * ((13 * i) % 11)
            ),
            reverse=True,
        )
        front, used = [], 4
        for i in rank:
            if calls[names[i]] and used + cost[i] <= 58:
                front.append(i)
                used += cost[i]
        candidate = [0, *front, *(i for i in movable if i not in front)]
        size = measure(candidate)
        if size < best_size:
            best, best_size = candidate, size

    state = 0x303

    def movable_index():
        nonlocal state
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return 1 + ((state >> 8) % (len(blocks) - 1))

    for iteration in range(256):
        a, b = movable_index(), movable_index()
        if a == b:
            continue
        candidate = best.copy()
        if iteration & 1:
            candidate.insert(b, candidate.pop(a))
        else:
            candidate[a], candidate[b] = candidate[b], candidate[a]
        size = measure(candidate)
        if size < best_size:
            best, best_size = candidate, size
    # Keep existing hardware timing and ROM bytes when the baseline already fits.
    if measure(best) > 2000:
        compact_layout(emitter)


def fallthrough_orders(parts):
    """Place an unguarded JMP's independently movable destination at its successor."""
    targets = {}
    for i, block in enumerate(parts):
        for item in block:
            if not isinstance(item, str):
                break
            targets[item] = i
    for i, block in enumerate(parts[1:], 1):
        tail = block[-1]
        if len(block) < 2 or isinstance(block[-2], str) or isinstance(tail, str) or len(tail) != 1:
            continue
        jump = tail[0]
        if isinstance(jump, int) or jump.call:
            continue
        dest = targets.get(jump.target)
        if not dest or dest == i:
            continue
        target = parts[dest]
        first = next((f[0] for f in target if not isinstance(f, str)), None)
        previous = block[-2][-1]
        # Removing a JMP between LI instructions would suppress the second immediate load.
        if all(isinstance(op, int) and 0x90 <= op < 0xA0 for op in (first, previous)):
            continue
        merged = block[:-1] + target
        for where, drop in ((i, dest), (dest, i)):
            order = parts.copy()
            order[where] = merged
            del order[drop]
            yield order


def compact_layout(emitter):
    """Explore alternative fallthrough and ordering on the ordinary page-relaxing linker."""

    def cost(items):
        emitter.items = items
        transfers = [
            op
            for fragment in items
            if not isinstance(fragment, str)
            for op in fragment
            if not isinstance(op, int)
        ]
        for op in transfers:
            op.short = False
        size = emitter.link(size_only=True)
        return size, sum(not op.short for op in transfers)

    original = emitter.items
    original_cost = cost(original)
    best_items, best_cost = original, original_cost
    for _ in range(10):
        previous = best_items
        for parts in fallthrough_orders(groups(previous, functions_only=False)):
            items = list(chain.from_iterable(parts))
            candidate = cost(items)
            if candidate < best_cost:
                best_items, best_cost = items, candidate
        if best_items is previous:
            break

    state = 6510

    def pick(limit):
        nonlocal state
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return (state >> 8) % limit

    for functions_only in (True, False):
        parts = groups(best_items, functions_only=functions_only)
        if len(parts) < 3:
            continue
        best = list(range(len(parts)))
        memo = {tuple(best): best_cost}
        for iteration in range(640):
            if iteration % 128 == 0:
                current, current_cost = best, best_cost
            a = 1 + pick(len(parts) - 1)
            b = (
                max(1, min(len(parts) - 1, a + pick(13) - 6))
                if pick(3)
                else 1 + pick(len(parts) - 1)
            )
            if a == b:
                continue
            order = current.copy()
            if pick(3):
                order.insert(b, order.pop(a))
            else:
                order[a], order[b] = order[b], order[a]
            key = tuple(order)
            if key not in memo:
                memo[key] = cost(list(chain.from_iterable(parts[i] for i in order)))
            candidate = memo[key]
            if candidate < best_cost:
                best, best_cost = order, candidate
            if candidate <= current_cost or (
                iteration % 128 < 20 and candidate[0] <= current_cost[0] + 2 and pick(5) == 0
            ):
                current, current_cost = order, candidate
        best_items = list(chain.from_iterable(parts[i] for i in best))
    # Grouping preserves guarded fragments. Fallthrough adds neither calls nor return-stack entries.
    cost(best_items if best_cost[0] < original_cost[0] else original)
