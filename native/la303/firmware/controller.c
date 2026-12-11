/* SPDX-License-Identifier: GPL-3.0-only
 * defuss LA-303, a stand-alone four-bit NEC controller program.
 * Every r[] element is one physical nibble. A zero clock count is the
 * first clock of a step. Ties repeat a pitch and slide from the preceding cell.
 */
typedef unsigned char nibble;
extern volatile nibble r[128], f[8];
extern void rotate_external(volatile nibble *slot);
extern nibble same_bit(nibble left, nibble left_bit, nibble right, nibble right_bit);
extern nibble same_octave(nibble a, nibble b);
extern nibble sample_port(nibble port, volatile nibble *last);
extern nibble first_rising(nibble current, nibble previous, volatile nibble *answer);
extern nibble one_hot(nibble selector);
extern nibble add_to_pair(nibble base, nibble addend, volatile nibble *high);
extern nibble add_carry(nibble left, nibble right);
extern nibble input(nibble port), overflow(void), shift_right(nibble value);
extern nibble exchange_changed(nibble page, nibble at, nibble value,
                               volatile nibble *previous);
extern void increment_pair(volatile nibble *low, volatile nibble *high);
extern void decrement_pair(volatile nibble *low, volatile nibble *high);
extern void clear_work_ram(void);
extern void out(nibble port, nibble value), raise_pin(nibble port, nibble bit);
extern void lower_pin(nibble port, nibble bit), wait_tick(void), delay(nibble cycles);

#define PA 0
#define PB 1
#define PC 2
#define PD 3
#define PE 4
#define PF 5
#define PG 6
#define PH 7
#define PI 8
#define step r[0x02]
#define keyType r[0x03]
#define edit r[0x04]
#define track r[0x05]
#define physicalTrack r[0x25]
#define effectiveTrack r[0x15]
#define mode r[0x06]
#define triplet r[0x38]
#define gate f[4]
#define event r[0x09]
#define pitch r[0x0a]
#define flags r[0x0b]
#define data r[0x0c]
#define lo r[0x0d]
#define mid r[0x0e]
#define hi r[0x0f]
#define inPlay f[2]
#define measureLo r[0x14]
#define measureHi r[0x13]
#define targetShift r[0x1f]
#define chainSpan r[0x1e]
#define chainLeft r[0x2e]
#define dcLo r[0x47]
#define dcHi r[0x48]
#define repeatBar r[0x49]
#define digitEntry f[5]
#define clockSelect r[0x1a]
#define segLo r[0x23]
#define segHi r[0x22]
#define originLo r[0x0a]
#define originHi r[0x0b]
#define toPattern f[1]
#define tiedCell r[0x09]
#define flash r[0x35]
#define refresh f[0]
#define priorPitch r[0x2a]
#define priorFlags r[0x2b]
#define selected r[0x1d]
#define lastSelect r[0x2d]
#define transpose r[0x2f]
#define status r[0x1b]
#define column r[0x1c]

#define before r[0x0f]
#define clkCount r[0x36]
#define subclock r[0x18]
#define oldstep r[0x3c]
#define nextstep r[0x2c]
#define preview r[0x17]
#define modifiers r[0x31]
#define controls r[0x32]
#define raw r[0x7b]
#define row r[0x0d]
#define lampsC r[0x7a]
#define ledPattern r[0x11]
#define rhythmPos r[0x01]
#define bufferPos r[0x00]
#define pending f[6]
#define whiteSlot r[0x0e]
#define stamp r[0x37]
#define soundFlags r[0x12]
#define period r[0x33]
#define heldKeys r[0x3d]
#define needNote f[3]
#define rhythmLamp r[0x1e] /* the chain span is idle during pattern programming */
/* ARM, written note, pending attack, and previous musical gate. The metronome
 * temporarily borrows the DAC and physical gate without consuming a pitch. */
#define recording r[0x07]
#define newTap f[7]
#define prolong f[1]
#define tapPitch r[0x2a]
#define tapFlags r[0x2b]

static void addr_pattern(void), read_step(void), play_note(void), clock_edge(void);
static void panel_event(void), scan_keys(void), make_rows(void), bar_start(void);
static void reset_play(void), address_track(void), pitch_cursor(void), read_buffer(void);
static void sync_panel(void), edit_timing(void);
#define STORE() write_nibble(data)
#define READ() input(PC)
#define STORE_FLAGS() write_upper(flags)
#define FLASH_CLOCK()                                                                        \
    do {                                                                                     \
        clkCount++;                                                                          \
        if (clkCount == 6) {                                                                 \
            clkCount = 0;                                                                    \
            flash++;                                                                         \
            flash &= 7;                                                                      \
        }                                                                                    \
    } while (0)
static void next_measure(void) { increment_pair(&measureLo, &measureHi); }
static void previous_measure(void) { decrement_pair(&measureLo, &measureHi); }

static void write_nibble(nibble value) {
    out(PC, value);
    raise_pin(PI, 0);
    lower_pin(PI, 0);
}
static void write_upper(nibble value) {
    raise_pin(PF, 3);
    write_nibble(value);
}
static nibble read_upper(void) {
    raise_pin(PF, 3);
    return READ();
}
static void write_cell(void) {
    write_nibble(pitch);
    STORE_FLAGS();
}
static void addr_pattern(void) {
    out(PE, track);
    raise_pin(PE, 3);
    lower_pin(PE, 0);
    if (lastSelect & 8)
        raise_pin(PE, 0);
    out(PF, lastSelect);
    lower_pin(PF, 3);
    out(PD, step);
    out(PC, 0);
}
static void load_cell(void) {
    pitch = READ();
    flags = read_upper();
}
static void read_step(void) {
    addr_pattern();
    load_cell();
}
static void play_note(void) {
    /* The board's D and low F pins serve both the RAM address and the DAC. */
    mid = 1;
    lo = 7;
    if (flags & 1) {
        mid = 0;
        lo = 11;
    } else if (flags & 2) {
        mid = 2;
        lo = 3;
    }
    out(PD, add_to_pair(add_to_pair(lo, pitch, &mid), transpose, &mid));
    out(PF, mid);
    if (flags & 4)
        out(PE, 1);
    else
        out(PE, 0);
    lower_pin(PI, 1);
    raise_pin(PI, 1);
    raise_pin(PI, 2);
    delay(2);
    if (!(r[8] & 1))
        lower_pin(PI, 1);
    if (!(recording & 1))
        gate = 1;
}
static void pitch_cursor(void) {
    out(PE, 6);
    out(PF, 7);
    out(PD, ~bufferPos);
    out(PC, 0);
}
static void read_buffer(void) {
    pitch_cursor();
    load_cell();
}
static void address_track(void) {
    out(PE, measureHi);
    lower_pin(PE, 3);
    raise_pin(PE, 2);
    effectiveTrack = shift_right(shift_right(measureHi)) + track;
    if (effectiveTrack >= 7)
        effectiveTrack = 6;
    out(PF, effectiveTrack);
    out(PD, measureLo);
    out(PC, 0);
}
static void marker_address(void) {
    out(PE, 7);
    out(PF, 7);
    out(PD, track);
    out(PC, 0);
}
static void read_assignment(void) {
    address_track();
    selected = READ();
    targetShift = read_upper();
    make_rows();
}
static void classify_time(void) {
    tiedCell = 0;
    if ((priorFlags & 8) && pitch == priorPitch && same_octave(flags, priorFlags))
        tiedCell = 1;
    priorPitch = pitch;
    priorFlags = flags;
}
static void sync_panel(void) {
    marker_address();
    dcLo = READ();
    dcHi = read_upper();
    if (mode & 2) {
        raise_pin(PD, 3);
        segHi = READ();
        lower_pin(PF, 3);
        segLo = READ();
        read_assignment();
        lastSelect = selected;
        return;
    }
    effectiveTrack = track;
    if (mode != 1)
        return;
    bufferPos = 0;
    step = 0;
    priorFlags = 0;
    do {
        read_step();
        if (pitch == 14 || pitch == 13)
            break;
        classify_time();
        if (pitch != 15) {
            if (tiedCell & 1)
                bufferPos--;
            if (toPattern) {
                read_buffer();
                addr_pattern();
                write_cell();
                if (tiedCell & 1) {
                    step--;
                    addr_pattern();
                    data = read_upper();
                    data |= 8;
                    STORE();
                    step++;
                }
            } else {
                pitch_cursor();
                if (tiedCell & 1) {
                    data = read_upper();
                    data &= 7;
                    STORE();
                } else
                    write_cell();
            }
            bufferPos++;
        }
        if (toPattern) {
            out(PC, lampsC);
            wait_tick();
            wait_tick();
        }
    } while (++step);
    step = 0;
}
static void silence(void) {
    lower_pin(PI, 2);
    gate = 0;
}
static void reset_play(void) {
    silence();
    recording = 0;
    inPlay = 0;
    step = 0;
    subclock = 0;
}
static void bar_start(void) {
    if (mode)
        clockSelect = selected;
    if (inPlay) {
        if (recording & 2)
            recording = 0;
        flash = 7;
        clkCount = 4;
    }
    if (mode == 2) {
        if (inPlay) {
            if (repeatBar & 1) {
                measureLo = segLo;
                measureHi = segHi;
                repeatBar = 0;
            } else if (measureLo == dcLo && measureHi == dcHi) {
                measureLo = 0;
                measureHi = 0;
            } else
                next_measure();
        }
        read_assignment();
        lastSelect = selected;
    } else {
        if (inPlay && chainLeft) {
            lastSelect++;
            chainLeft--;
        } else {
            lastSelect = clockSelect;
            chainLeft = chainSpan;
        }
    }
    transpose = targetShift;
    step = 15;
    addr_pattern();
    triplet = 6;
    if (READ() == 13)
        triplet = 8;
    step = 0;
    out(PD, 0);
    load_cell();
}

static void clock_edge(void) {
    if (!subclock) {
        if (recording & 1) {
            if (!clkCount && !(flash & 1) && (!(triplet & 8) || !(flash & 2))) {
                pitch = 13;
                flags = 2;
                transpose = 15;
                if (!nextstep)
                    transpose = 3;
                play_note();
                transpose = 0;
            }
        } else if (pitch >= 14) {
            silence();
        } else
            play_note();
        period = triplet;
        soundFlags = flags;
    }
    /* Leave clock phases zero and one to the metronome. On phase two the
     * held pitch is restored before a newly latched TAP is serviced. */
    if ((recording & 1) && (subclock >= 2)) {
        if (subclock == 2) {
            if (recording & 8) {
                pitch = tapPitch;
                flags = tapFlags;
                play_note();
            } else
                silence();
        }
        if (!(status & 2) && !r[0x40] && !r[0x41]) {
            recording &= 7;
            silence();
        }
        if (subclock == 2) {
            prolong = 0;
            if (recording & 8)
                prolong = 1;
        }
        if (recording & 4) {
            silence();
            read_buffer();
            play_note();
            tapPitch = pitch;
            tapFlags = flags;
            recording = 11;
            newTap = 1;
        }
    }
    if (subclock + 3 == period)
        needNote = 1;
    else
        clockSelect = selected;
    subclock++;
    if (subclock == period)
        subclock = 0;
}
static void make_rows(void) { ledPattern = one_hot(selected); }
/* The time stream consumes one buffered entry per NOTE. A TIE repeats the
 * previous pitch and sets SLIDE on its source. REST advances only time. */
static void clear_steps(void) {
    step = 0;
    do {
        addr_pattern();
        write_nibble(15);
    } while (++step);
}
/* Advance to the next physical time cell, preserving its stored end marker. */
static void advance_time(void) {
    rhythmPos++;
    step = rhythmPos;
    addr_pattern();
    data = READ();
    if (data == 14 || data == 13)
        rhythmPos = 0;
}
static void finish_time(void) {
    if (!rhythmPos) {
        edit = 0;
        lampsC = 8;
    }
}
static void review_time(void) {
    step = rhythmPos;
    read_step();
    classify_time();
    rhythmLamp = 1;
    if (pitch == 15)
        rhythmLamp = 4;
    else if (rhythmPos && (tiedCell & 1))
        rhythmLamp = 2;
    advance_time();
}
static void edit_timing(void) {
    step = rhythmPos;
    if (event & 2) {
        pitch = 15;
        flags = 0;
    } else if ((event & 1) && step) {
        step--;
        read_step();
        flags |= 8;
        write_nibble(flags);
        flags &= 7;
        step = rhythmPos;
    } else {
        read_buffer();
        bufferPos++;
    }
    addr_pattern();
    write_cell();
}

/* A BAR number is one based. H2 has separate hundreds keys. The ten-times
 * accumulator works on two four-bit cells, including carry across bit 3. */
static void bar_digit(void) {
    if (!digitEntry) {
        measureLo = 0;
        measureHi = 0;
        digitEntry = 1;
    }
    if (keyType & 2) {
        if (event & 2) {
            measureLo = event + 15;
            return;
        }
        if (event & 1)
            data = 0;
        else
            data = 9;
    } else
        data = whiteSlot + 1;
    lo = measureLo;
    hi = measureHi;
    measureLo = data;
    measureHi = 0;
    mid = 9;
    do {
        measureLo = measureLo + lo;
        measureHi = add_carry(measureHi, hi);
    } while (mid--);
}
/* Insert moves entries towards D.C., delete towards the edited position.
 * Carrying the displaced four-bit pair permits copying in one traversal,
 * including across the chip's track/page boundaries. */
static void shift_bars(void) {
    originLo = measureLo;
    originHi = measureHi;
    if (event & 1) {
        increment_pair(&dcLo, &dcHi);

    } else {

        measureLo = dcLo;
        measureHi = dcHi;
        decrement_pair(&dcLo, &dcHi);
    }
    selected = 0;
    targetShift = 0;
    while (1) {
        address_track();
        rotate_external(&selected);
        raise_pin(PF, 3);
        out(PC, 0);
        rotate_external(&targetShift);
        if (event & 1) {
            if (measureLo == dcLo && measureHi == dcHi)
                break;
            next_measure();
        } else {
            if (measureLo == originLo && measureHi == originHi)
                break;
            previous_measure();
        }
    }
    marker_address();
    write_nibble(dcLo);
    write_upper(dcHi);
    measureLo = originLo;
    measureHi = originHi;
    refresh = 1;
}
static void tap_press(void) {
    if (mode & 2) {
        if (!(mode & 1)) {
            repeatBar = 1;
            return;
        }
        if (!(status & 1))
            return;
        address_track();
        write_nibble(selected);
        write_upper(targetShift);
        next_measure();
        read_assignment();
    } else if (recording & 1)
        recording |= 4;
    else if (edit & 1) {
        read_buffer();
        play_note();
        preview = 2;
        bufferPos++;
    }
}
static void panel_event(void) {
    if ((keyType & 4) && (keyType & 1)) {
        if (!(keyType & 2) && event) {
            if (mode == 1) {
                if (!(event & 2) && (edit & 1)) {
                    toPattern = 1;
                    refresh = 1;
                }
                edit = event + 15;
                if (!(event & 2))
                    lampsC = 8;
                else if (!(event & 1))
                    lampsC = 4;
                else
                    lampsC = 1;
                bufferPos = 0;
                rhythmPos = 0;
            }
            return;
        }
        if (mode & 2) {
            if ((status & 1) && (mode & 1)) {
                marker_address();
                if (keyType & 2) {
                    raise_pin(PD, 3);
                    segLo = measureLo;
                    segHi = measureHi;
                } else {
                    dcLo = measureLo;
                    dcHi = measureHi;
                }
                write_nibble(measureLo);
                write_upper(measureHi);
            } else if (!(keyType & 2)) {
                measureLo = 0;
                measureHi = 0;
                refresh = 1;
            }
        } else if (keyType & 2) {
            if ((edit & 1))
                bufferPos--;
        } else if (mode == 1 && (status & 1)) {
            recording = 1;
            newTap = 0;
            bufferPos = 0;
            edit = 0;
            lampsC = 8;
            silence();
        } else if (mode == 1 && (r[0x40] || r[0x41])) {
            clear_steps();
            lampsC = 0;
        }
        return;
    }
    if (keyType == 2) {
        if (event & 2) {
            if ((edit & 1) && (status & 2)) {
                bufferPos--;
                read_buffer();
                if (event & 1)
                    flags ^= 8;
                else
                    flags ^= 4;
                write_nibble(flags);
                bufferPos++;
            } else if (!edit) {
                selected &= 7;
                if (event & 1)
                    selected |= 8;
                if (!(status & 1))
                    refresh = 1;
            }
        } else if (mode == 1 && (controls & 2)) {
            if (event & 1)
                step = 12;
            else {
                if (!rhythmPos)
                    clear_steps();
                rhythmPos++;
                step = rhythmPos;
            }
            addr_pattern();
            write_nibble(14);
            if (event & 1) {
                step = 15;
                out(PD, step);
                write_nibble(13);
            } else {
                step--;
                addr_pattern();
                write_nibble(15);
            }
        }
        return;
    }
    lo = event + event;
    if (keyType & 4)
        lo = lo + 13;
    else if (keyType & 2)
        lo = lo + 6;
    else {
        if (event == 3)
            lo--;
        if (keyType & 1)
            lo = lo + 7;
    }
    if ((edit & 1) && !(status & 1)) {
        pitch = lo;
        flags = modifiers;
        flags &= 3;
        pitch_cursor();
        write_cell();
        play_note();
        preview = 1;
        stamp = keyType;
        bufferPos++;
        return;
    }
    if (controls & 4) {
        targetShift = lo;
        return;
    }
    if (!(keyType & 4) && !(keyType & 2)) {
        targetShift = 0;
        if (heldKeys && mode == 0) {
            data = selected;
            data &= 7;
            chainSpan = whiteSlot - data;
            if (overflow())
                return;
            chainSpan = -chainSpan;
        } else
            chainSpan = 0;
        selected &= 8;
        selected = selected + whiteSlot;
        make_rows();
        if (!(status & 1))
            refresh = 1;
    }
}

/* One returned nibble at a time. Both a held old key and a new neighboring
 * key may be present. Only new closures dispatch actions. */
static void contact(void) {
    if (exchange_changed(0x40, row, raw, &before)) {
        if (!raw) {
            if ((preview & 1) && row == stamp) {
                silence();
                preview = 0;
            }
            return;
        }
        if (first_rising(raw, before, &event)) {
            heldKeys = before;
            keyType = row;
            if (row == 3 && event == 3)
                keyType = 7; /* BACK */
            whiteSlot = event;
            if (row == 1)
                whiteSlot |= 4;
            pending = 1;
        }
    }
}
static void scan_keys(void) {
    out(PH, ~one_hot(column));
    raw = input(PB);
    if (edit) {
        if (column == 2 && (status & 2))
            out(PG, rhythmLamp);
        else
            out(PG, raw);
    } else if (column == 2) {
        if (selected & 8)
            out(PG, 8);
        else
            out(PG, 4);
    } else {
        out(PG, 0);
        if (!(column & 2) && (flash & 2) && same_bit(selected, 2, column, 0))
            out(PG, ledPattern);
    }
    row = column;
    if (column == 2)
        modifiers = raw;
    contact();
    if (column == 0) {
        data = input(PA);
        raw = data;
        raw &= 12;
        data &= 3;
        if (data != mode) {
            mode = data;
            edit = 0;
            lampsC = 8;
            refresh = 1;
            measureLo = 0;
            measureHi = 0;
            reset_play();
        }
        row = 4;
        contact();
    } else if (column == 1) {
        physicalTrack = input(PA);
        if (track != physicalTrack) {
            track = physicalTrack;
            refresh = 1;
        }
    } else if (column == 2) {
        controls = input(PA);
        raw = controls;
        raw ^= 8;
        row = 5;
        contact();
    }
    column++;
    column &= 3;
}

void boot(void) {
    /* Cold power preserves only the three battery-backed RAM chips. */
    clear_work_ram();
    r[0x79] = 0;
    r[0x45] = 8;
    lampsC = 8;
    ledPattern = 1;
    out(PH, 13);
    track = input(PA);
    mode = 15;
    while (1) {
        wait_tick();
        out(PH, 15);
        before = sample_port(PA, &status);
        if (status & 1) {
            if (!(before & 1)) {
                flash = 0;
                clkCount = 0;
                clockSelect = selected;
                step = 0;
                inPlay = 0;
                needNote = 1;
            }
            if (needNote) {
                needNote = 0;
                if ((recording & 1) && inPlay) {
                    rhythmPos = nextstep;
                    if (newTap) {
                        newTap = 0;
                        event = 0;
                    } else if (prolong)
                        event = 1;
                    else
                        event = 2;
                    if (event & 2) {
                        step = rhythmPos;
                        addr_pattern();
                        write_nibble(15);
                    } else
                        edit_timing();
                    step++;
                }
                if (!step) {
                    bar_start();
                    inPlay = 1;
                } else
                    read_step();

                if (pitch == 14 || ((triplet & 8) && step == 15)) {
                    bar_start();
                }
                if (!(recording & 1) && (!(soundFlags & 8) || pitch == 15))
                    silence();
                oldstep = nextstep;
                nextstep = step;
                step++;
            }
        }
        /* A clock sampled at the RUN falling edge belongs to the final step. */
        if ((status & 8) && !(before & 8)) {
            if ((status & 1) || (before & 1))
                clock_edge();
            FLASH_CLOCK();
        }
        if (!(status & 1) && (before & 1))
            reset_play();
        if (status & 2) {
            if (!(before & 2)) {
                if (edit & 2)
                    review_time();
                else
                    tap_press();
            }
        } else if ((before & 2) && (edit & 2)) {
            rhythmLamp = 0;
            if (!rhythmPos) {
                toPattern = 1;
                sync_panel();
                toPattern = 0;
                flash = 7;
                clkCount = 2;
                edit = 0;
                lampsC = 8;
            }
        } else if ((preview & 2)) {
            silence();
            preview = 0;
        }
        pending = 0;
        scan_keys();
        if (digitEntry && !(controls & 2)) {
            previous_measure();
            digitEntry = 0;
            refresh = 1;
        }
        if (pending) {
            if ((mode & 2) && (controls & 2) && !(status & 1) && keyType != 5) {
                if (keyType == 4 && mode == 3)
                    shift_bars();
                else if (!(keyType & 4) && keyType != 3)
                    bar_digit();
            } else if ((edit & 2) && keyType == 2 && event != 3) {
                edit_timing();
                advance_time();
                finish_time();
            } else
                panel_event();
        }
        if (refresh) {
            refresh = 0;
            lastSelect = selected;
            sync_panel();
            toPattern = 0;
        }
        out(PC, lampsC);
    }
}
