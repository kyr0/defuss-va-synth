/* SPDX-License-Identifier: GPL-3.0-only
 * defuss LS-101 (Libertas Synth), 80C49 controller
 * The byte globals bind to physical CPU registers. Each task called by main
 * is a leaf: a second hardware stack entry would alias the key bitmap.
 */
typedef unsigned char u8;
extern volatile u8 RAM[128];
extern u8 ptr, accum, contact, selected, scratch, count, work, mask, flags;
extern u8 pins(void), t0(void), t1(void), table(u8), rol(u8), ror(u8);
extern void bus(u8), port(u8), pause(u8);
static void service(void), panel(void), keyboard(void), clock_input(void);
static void pace_scan(void);
static void controls(void), record_step(void), play_step(void),
    arpeggiate(void), output(void);

#define WINNER RAM[0x0e]
#define RANDOM RAM[0x13]
#define INDEX RAM[0x14]
#define STATE accum
#define SHIFT RAM[0x16]
#define REGISTER RAM[0x17]
#define NOTE RAM[0x18]
#define BUTTONS RAM[0x19]
#define PITCH RAM[0x1a]
#define STEP RAM[0x1b]
#define DAC(channel, value)                                                    \
  {                                                                            \
    scratch = (~(value)) | 0xc0;                                               \
    bus(scratch);                                                              \
    bus(scratch & (channel));                                                  \
  }
#define SET_PITCH(value)                                                       \
  {                                                                            \
    NOTE = (value);                                                            \
    PITCH = NOTE + REGISTER;                                                   \
  }

void main(void) {
  bus(0xdf);
  if (pins() == 0x7e)
    service();
  ptr = 10;
  do {
    RAM[ptr] = 0;
    ++ptr;
  } while (ptr != 28);
  flags = 0;
  while (1) {
    panel();
    keyboard();
    clock_input();
    controls();
    if (STATE & 1)
      record_step();
    else if (STATE & 2)
      play_step();
    else if (STATE & 0x1c)
      arpeggiate();
    else {
      STEP = 27;
      if (flags & 4) {
        SET_PITCH(selected);
      }
    }
    pace_scan();
    output();
  }
}

static void service(void) {
  work = 1;
  selected = 0;
  while (1) {
    bus(0xdf);
    contact = ~pins();
    count = contact & ~selected;
    selected = contact;
    if (count & 32)
      return;
    if (count & 31)
      work = count;
    count = 0;
    contact = 0;
    if (work & 1)
      mask = 0xf9;
    if (work & 2) {
      mask = 0xfa;
      count = 33;
    }
    if (work & 4) {
      mask = 0xfb;
      count = 30;
    }
    if (work & 8) {
      mask = 0x7c;
      count = 57;
    }
    if (work & 16) {
      mask = 0x7d;
      contact = 57;
    }
    DAC(0x3f, count);
    DAC(0x7f, contact);
    port(mask);
  }
}

static void panel(void) {
  bus(0xef);
  contact = pins();
  work = 12;
  if (contact & 1)
    work += 12;
  if (contact & 2)
    work += 24;
  DAC(0x7f, work + SHIFT);
  work = 12;
  if (contact & 0x40)
    work = 24;
  else if (contact & 0x20)
    work = 0;
  if (!(contact & 8))
    work |= 64;
  REGISTER = work;
}

static void keyboard(void) {
  /* Traverse in descending order. Each lower simultaneous onset supersedes
     the provisional winner. Retain the winning contact while it is held. */
  count = 0;
  selected = 32;
  work = 13;
  contact = 0xf7;
  do {
    bus(contact);
    mask = ~pins();
    ptr = work;
    scratch = RAM[ptr];
    RAM[ptr] = mask;
    if (mask) {
      do {
        --selected;
        if (mask & 128) {
          ++count;
          accum = selected;
          if (!(scratch & 128))
            WINNER = selected;
        }
        scratch = rol(scratch);
        mask = rol(mask);
      } while (selected & 7);
    } else
      selected -= 8;
    contact = ror(contact);
    --work;
  } while (work != 9);
  flags &= 0x77;
  if (count) {
    bus(0xef);
    if (pins() & 16)
      goto lowest;
    work = WINNER;
    ptr = (work >> 3) + 10;
    scratch = RAM[ptr];
    while (work & 7) {
      scratch = ror(scratch);
      --work;
    }
    if (scratch & 1)
      goto found;
  lowest:
    WINNER = accum;
  found:
    if (!(flags & 4))
      flags |= 8;
    flags |= 4;
    RANDOM &= 63;
  } else if (flags & 4) {
    scratch = RANDOM & 0xc0;
    if (flags & 2) {
      RANDOM += 64;
      if (scratch == 192)
        flags &= 0xfb;
    } else if (!scratch)
      RANDOM |= 128;
    else {
      RANDOM &= 63;
      flags &= 0xfb;
    }
  }
  selected = WINNER;
}

static void clock_input(void) {
  flags &= 0xdf;
  if (t1())
    flags |= 64;
  else if (flags & 64) {
    flags ^= 96;
    do {
      ++INDEX;
      work = table(INDEX);
    } while (!work);
    work = (work + RANDOM) & 63;
    RANDOM = (RANDOM & 0xc0) | work;
  }
  DAC(0xbf, RANDOM);
}

static void controls(void) {
  STATE = RAM[0x15];
  bus(0xdf);
  contact = ~pins();
  if ((contact & 128) && count) {
    work = selected - 7;
    if (selected >= 20)
      work -= 12;
    SHIFT = work;
    if ((flags & 2) || !(STATE & 128))
      flags &= 0xf3;
  }
  scratch = contact & 63;
  work = scratch & ~BUTTONS;
  BUTTONS = scratch;
  if (work & 31) {
    scratch = work & 31;
    if (scratch & STATE)
      scratch = 0;
    STATE = (STATE & 0xe0) | scratch;
  }
  if (work & 32)
    STATE ^= 32;
  if (!t0()) {
    flags |= 16;
    STATE |= 32;
  } else if (flags & 16) {
    flags &= 0xef;
    STATE &= 0xdf;
    if ((STATE & 2) && STEP != 27)
      STATE &= 0xfd;
  }
  if (!(STATE & 32))
    flags &= 0xfd;
  if ((STATE & 32) && (STATE & 128))
    goto gate_known;
  STATE &= 0x7f;
  if (flags & 4)
    STATE |= 128;
gate_known:
  if (SHIFT)
    STATE &= 0xbf;
  else
    STATE |= 64;
}

static void record_step(void) {
  work = selected + REGISTER;
  scratch = STEP;
  STEP &= 127;
  if (STEP == 27 && ((flags & 4) || (contact & 128))) {
    ptr = 28;
    do {
      RAM[ptr] = 0;
      ++ptr;
    } while (ptr != 128);
  }
  if (flags & 4) {
    if ((flags & 8) || work != NOTE) {
      mask = work | 128;
      if (contact & 32)
        mask |= 64;
      goto append;
    }
  } else if (contact & 128) {
    if (!(scratch & 128)) {
      mask = work | 64;
      STEP |= 128;
      goto append;
    }
    STEP |= 128;
  }
  goto recorded;
append:
  ++STEP;
  ptr = STEP & 127;
  if (!ptr) {
    STATE &= 0xfe;
    STEP = 27;
    return;
  }
  RAM[ptr] = mask;
recorded:
  SHIFT = 0;
  STATE |= 64;
  if (contact & 128)
    STATE &= 0xbf;
  STATE &= 0xdf;
  if (contact & 32)
    STATE |= 32;
  REGISTER &= 64;
  if (flags & 4) {
    SET_PITCH(work);
  } else
    STATE &= 0x7f;
}

static void play_step(void) {
  flags &= 0xf1;
  if (!(STATE & 32) || !(RAM[0x15] & 128))
    STATE &= 0x7f;
  if (flags & 32)
    ++STEP;
  if (!(RAM[0x15] & 2)) {
    REGISTER = 64;
    flags |= 8;
  }
  if (STEP == 27)
    return;
  ptr = STEP & 127;
  if (!ptr || !RAM[ptr]) {
    STEP = 28;
    if (!RAM[28]) {
      STEP = 27;
      STATE &= 0xfd;
      return;
    }
  }
  ptr = STEP;
  work = RAM[ptr];
  REGISTER &= 64;
  if ((work & 128) && ((work & 64) || !(flags & 32))) {
    STATE |= 128;
    work &= 63;
    SET_PITCH(work);
  }
}

static void arpeggiate(void) {
  STEP = 27;
  if (count < 2 && !(flags & 2)) {
    flags &= 0xfc;
    if (flags & 4) {
      SET_PITCH(selected);
    }
    return;
  }
  flags |= 128;
  if (!(contact & 128)) {
    work = 10;
    do {
      ptr = work;
      scratch = RAM[ptr];
      ptr = work + 5;
      if ((flags & 2) && !(flags & 8))
        scratch |= RAM[ptr];
      RAM[ptr] = scratch;
      ++work;
    } while (work != 14);
  }
  if (flags & 8) {
    flags &= 0xfd;
    return;
  }
  if (STATE & 32)
    flags |= 2;
  if (flags & 6)
    PITCH = NOTE + REGISTER;
  if (!(flags & 32))
    return;
  selected = NOTE;
  if (selected & 32)
    selected = WINNER;
  count = 66;
  do {
    if ((STATE & 4) || ((STATE & 8) && (flags & 1))) {
      if (!selected) {
        if (STATE & 8) {
          flags &= 0xfe;
          selected = NOTE;
        } else
          selected = 32;
      } else
        goto descend;
      if (!(STATE & 8))
        goto descend;
      goto ascend;
    descend:
      --selected;
    } else {
      if (selected == 31) {
        if (STATE & 8) {
          flags |= 1;
          selected = NOTE;
          goto descend;
        }
        selected = 255;
      }
    ascend:
      ++selected;
    }
    work = selected & 7;
    ptr = (selected >> 3) + 15;
    scratch = RAM[ptr];
    while (work) {
      scratch = ror(scratch);
      --work;
    }
    if (scratch & 1) {
      SET_PITCH(selected);
      return;
    }
    --count;
  } while (count);
}

/* Matrix latency is audible on note gestures. The reference counter advances at
 * 400 kHz. A released winner adds a search through earlier contacts in G+Trig.
 * Pad the independently organized scan to the measured key/column traversal. */
static void pace_scan(void) {
  if (STATE & 31) {
    pause(66);
    return;
  }
  bus(0xef);
  if (pins() & 16) {
    if (!count)
      pause(107);
    return;
  }
  if (!count) {
    pause(119);
    work = WINNER;
    while (work) {
      pause(4);
      --work;
    }
    work = WINNER >> 3;
    while (work) {
      pause(7);
      --work;
    }
  } else if (count == 1 && !(flags & 8)) {
    scratch = WINNER & 7;
    work = 150;
    while (scratch) {
      work -= 10;
      --scratch;
    }
    pause(work);
  }
}

static void output(void) {
  if ((RAM[0x15] ^ STATE) & 2) {
    flags &= 0xf9;
    STATE &= 0x7f;
  }
  RAM[0x15] = STATE;
  DAC(0x3f, PITCH + 5);
  work = 0xb0;
  if (STATE & 31) {
    contact = STATE;
    selected = 0;
    do {
      ++selected;
      contact = ror(contact);
    } while (!(contact & 128));
    work |= selected;
  }
  if (!(STATE & 64))
    work |= 64;
  if (STATE & 32)
    work &= 0xdf;
  if (STATE & 128)
    work &= 0x7f;
  if (flags & 128)
    work |= 8;
  if ((flags & 8) && ((STATE & 30) || (REGISTER & 64)))
    work &= 0xef;
  port(work);
}
