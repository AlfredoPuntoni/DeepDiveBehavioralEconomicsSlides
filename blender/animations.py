"""Reaction clips shared by every character. 30 frames a second.
Clip names are what the web app plays: Idle, IdleAhead, IdleBehind, Think, Buzz, Cheer, CheerBig,
Dejected, DejectedBig, Win, Lose, Wave."""
import math
from humanoid import Animator

LOOPS = {'Idle', 'IdleAhead', 'IdleBehind', 'Think', 'Win', 'Lose'}
PREVIEW_FRAMES = [('Idle', 0), ('IdleAhead', 30), ('IdleBehind', 30), ('Think', 20), ('Buzz', 8), ('Cheer', 14),
                  ('CheerBig', 30), ('Dejected', 24), ('DejectedBig', 40), ('Win', 15), ('Lose', 40), ('Wave', 24)]


def build(arm, J, kind):
    A = Animator(arm, J)
    k = J['h'] / 1.92  # size factor for hip moves
    leg = (J['hipj'].z - J['knee'].z) + (J['knee'].z - J['ankle'].z)

    def limb(sfx, spec, out):
        """spec = (upper_dir, fore_dir[, hand_dir]) written for the LEFT side; mirrored for the right."""
        sx = 1 if sfx == 'L' else -1
        names = ('upper_arm.', 'forearm.', 'hand.')
        for n, d in zip(names, spec):
            if d is None:
                continue
            tw = 0
            if len(d) == 4:
                d, tw = d[:3], d[3]
            out[n + sfx] = ('dir', (d[0] * sx, d[1], d[2]), tw * sx)

    def P(L=None, R=None, curl=25, curlL=None, curlR=None, thumb=10, crouch=0, move=(0, 0, 0), **bones):
        """One whole pose. L / R are arm specs. crouch bends the knees and keeps the feet down."""
        out = {}
        limb('L', L or REL, out)
        limb('R', R or REL, out)
        out['fingers.L'] = curl if curlL is None else curlL
        out['fingers.R'] = curl if curlR is None else curlR
        out['thumb.L'] = out['thumb.R'] = thumb
        mv = [move[0] * k, move[1] * k, move[2] * k]
        if crouch:
            for sfx in ('L', 'R'):
                out['thigh.' + sfx] = (-crouch, 0, 0)
                out['shin.' + sfx] = (2 * crouch, 0, 0)
                out['foot.' + sfx] = (-crouch, 0, 0)
            mv[2] -= leg * (1 - math.cos(math.radians(crouch)))
        out['move'] = tuple(mv)
        for b, v in bones.items():
            out[b] = v
        return out

    # arm shapes, written for the left side: (upper arm direction, forearm direction)
    REL = ((0.16, 0.06, -1), (0.1, -0.28, -1))                    # relaxed at the sides
    PODIUM = ((0.18, -0.42, -0.9), (-0.12, -0.9, -0.28))          # hands resting on the podium
    CROSS_LO = ((0.3, -0.38, -1), (-0.95, -0.5, 0.12))            # arms folded, lower arm
    CROSS_HI = ((0.3, -0.42, -1), (-0.95, -0.42, 0.34))           # arms folded, upper arm
    HIPS = ((0.6, 0.36, -0.72), (-0.62, -0.55, -0.5))             # hands on hips
    CHIN = ((0.16, -0.5, -0.86), (-0.52, -0.06, 0.86))            # hand to chin
    BUZZ_UP = ((0.1, -0.55, -0.2), (-0.1, -0.7, 0.7))
    BUZZ_DN = ((0.08, -0.72, -0.7), (-0.22, -0.9, -0.42))
    FIST_UP = ((0.42, -0.2, 0.9), (-0.06, -0.12, 1))
    FIST_MID = ((0.5, -0.45, 0.05), (-0.05, -0.35, 1))
    FLEX = ((1, 0.05, 0.12), (-0.55, -0.1, 0.85))                 # biceps flex
    FLEX_IN = ((1, 0.0, 0.3), (-0.8, -0.1, 0.6))
    V_UP = ((0.55, -0.1, 0.85), (0.3, -0.05, 1))                  # victory V
    V_UP2 = ((0.4, -0.2, 0.92), (0.1, -0.1, 1))
    HEAD = ((0.62, -0.25, 0.72), (-0.78, 0.12, 0.3))              # hands on head
    FACE = ((0.12, -0.62, -0.35), (-0.5, 0.22, 1.0))              # palm to face
    DROOP = ((0.1, -0.12, -1), (0.04, -0.2, -1))
    WAVE_A = ((0.6, -0.15, 0.6), (0.35, -0.1, 1))
    WAVE_B = ((0.6, -0.15, 0.6), (-0.3, -0.1, 1))
    SHRUG = ((0.45, -0.25, -0.85), (0.5, -0.75, 0.1))
    CLAP_O = ((0.22, -0.6, -0.72), (-0.42, -0.7, 0.55))
    CLAP_C = ((0.16, -0.62, -0.72), (-0.62, -0.62, 0.5))

    def loop(name, n, fn, step=None):
        """A loop from a function of phase (0..1). Keys every `step` frames; first and last match."""
        step = step or max(4, n // 8)
        keys = [(f, fn(f / n)) for f in range(0, n, step)] + [(n, fn(0.0))]
        A.action(name, keys, loop=True)

    def sn(t, cycles=1, phase=0.0):
        return math.sin(2 * math.pi * (t * cycles + phase))

    cy = kind == 'cyborg'

    # ---------------------------------------------------------------- Idle: breathing, hands on the podium
    def idle(t):
        return P(L=PODIUM, R=PODIUM, curl=18,
                 chest=(1.2 * sn(t), 0, 0.6 * sn(t, 1, .2)), spine=(0.8 * sn(t, 1, .1), 0.5 * sn(t, 1, .3), 0),
                 head=(-1.0 * sn(t, 1, .15), 0, 2.5 * sn(t, 1, .4)), hips=(0, 0.6 * sn(t, 1, .3), 0))
    loop('Idle', 96, idle)

    # ---------------------------------------------------------------- IdleAhead: smug or confident
    if cy:
        def ahead(t):  # arms folded, slow nod
            return P(L=CROSS_HI, R=CROSS_LO, curl=40,
                     chest=(-3 + 1.2 * sn(t), 0, 3 * sn(t, 1, .25)), spine=(-2, 1.5 * sn(t, 1, .1), 0),
                     head=(4 * sn(t, 2) - 4, 3 * sn(t, 1, .3), 6 * sn(t, 1, .1)), hips=(0, 1.2 * sn(t), 0))
    else:
        def ahead(t):  # hands on hips, a little bounce
            return P(L=HIPS, R=HIPS, curl=35,
                     chest=(-3 + 1.5 * sn(t, 2), 0, 5 * sn(t)), spine=(-1, 2 * sn(t), 0),
                     head=(-3 + 2 * sn(t, 2, .1), 3 * sn(t, 1, .2), 7 * sn(t, 1, .1)), hips=(0, 2 * sn(t), 0),
                     move=(0.012 * sn(t), 0, 0.008 * abs(sn(t, 1))))
    loop('IdleAhead', 120, ahead)

    # ---------------------------------------------------------------- IdleBehind: worried
    if cy:
        def behind(t):  # leaning on the podium, head low, the odd twitch
            tw = 14 if 0.5 < t < 0.56 else (-9 if 0.56 <= t < 0.6 else 0)
            return P(L=PODIUM, R=PODIUM, curl=45,
                     spine=(9 + 1.5 * sn(t), 0, 0), chest=(8 + 1.5 * sn(t, 1, .1), 0, 2 * sn(t)),
                     neck=(8, 0, 0), head=(12 + 2 * sn(t, 2), tw * 0.6, 9 * sn(t, 2) + tw))
        loop('IdleBehind', 120, behind, step=6)
    else:
        def behind(t):  # one hand at the chin, shifting about
            return P(L=CHIN, R=((0.2, -0.3, -1), (-0.9, -0.45, 0.05)), curl=45,
                     spine=(3, 2.5 * sn(t), 0), chest=(4 + 1.5 * sn(t, 2), 0, 4 * sn(t, 1, .2)),
                     head=(7 + 2 * sn(t, 2, .2), -4 + 2 * sn(t), 8 * sn(t, 1, .15)), hips=(0, 2.5 * sn(t, 1, .1), 0),
                     move=(0.015 * sn(t), 0, 0))
        loop('IdleBehind', 120, behind)

    # ---------------------------------------------------------------- Think
    def think(t):
        return P(L=CHIN, R=((0.2, -0.3, -1), (-0.9, -0.45, 0.05)) if not cy else PODIUM, curlL=35, curlR=25,
                 chest=(2 + sn(t), 0, -4), spine=(2, 1.5 * sn(t), 0),
                 head=(4 + 2 * sn(t, 2), 6 + 2 * sn(t), -8 + 4 * sn(t, 1, .2)))
    loop('Think', 72, think)

    idle0 = idle(0)

    # ---------------------------------------------------------------- Buzz: slam the buzzer
    A.action('Buzz', [
        (0, idle0),
        (5, P(L=BUZZ_UP, R=PODIUM, curlL=70, chest=(-5, 0, -4), head=(-4, 0, 0))),
        (9, P(L=BUZZ_DN, R=PODIUM, curlL=70, chest=(12, 0, 5), spine=(5, 0, 0), head=(6, 0, 0), crouch=5)),
        (14, P(L=BUZZ_DN, R=PODIUM, curlL=70, chest=(9, 0, 4), spine=(4, 0, 0), head=(-2, 0, 4))),
        (26, idle0)])

    # ---------------------------------------------------------------- Cheer
    if cy:
        A.action('Cheer', [
            (0, idle0),
            (7, P(L=FIST_MID, R=PODIUM, curlL=85, thumb=40, chest=(4, 0, -6), crouch=6)),
            (13, P(L=FIST_UP, R=PODIUM, curlL=85, thumb=40, chest=(-8, -3, 5), head=(-8, 0, 6))),
            (20, P(L=FIST_MID, R=PODIUM, curlL=85, thumb=40, chest=(3, 0, -3), head=(8, 0, 0), crouch=4)),
            (27, P(L=FIST_UP, R=PODIUM, curlL=85, thumb=40, chest=(-7, -3, 5), head=(-6, 0, 6))),
            (40, P(L=FIST_UP, R=PODIUM, curlL=85, thumb=40, chest=(-6, -2, 4), head=(-4, 0, 8))),
            (56, idle0)])
    else:
        A.action('Cheer', [
            (0, idle0),
            (6, P(L=FIST_MID, R=FIST_MID, curl=80, crouch=14, chest=(6, 0, 0))),
            (12, P(L=V_UP, R=V_UP, curl=5, chest=(-8, 0, 0), head=(-10, 0, 0), move=(0, 0, 0.1))),
            (18, P(L=V_UP2, R=V_UP2, curl=5, crouch=8, chest=(-4, 0, 0), head=(-6, 0, 0))),
            (25, P(L=V_UP, R=V_UP, curl=5, chest=(-8, 0, 4), head=(-10, 0, 0), move=(0, 0, 0.07))),
            (32, P(L=V_UP2, R=V_UP2, curl=5, crouch=6, chest=(-4, 0, -4), head=(-6, 0, 0))),
            (44, P(L=CLAP_O, R=CLAP_O, curl=10, chest=(-2, 0, 0))),
            (58, idle0)])

    # ---------------------------------------------------------------- CheerBig
    if cy:
        A.action('CheerBig', [  # double biceps flex
            (0, idle0),
            (8, P(L=FLEX_IN, R=FLEX_IN, curl=85, thumb=40, chest=(6, 0, 0), crouch=8)),
            (16, P(L=FLEX, R=FLEX, curl=85, thumb=40, chest=(-8, 0, 0), head=(-6, 0, 0), spine=(-3, 0, 0))),
            (28, P(L=FLEX, R=FLEX, curl=85, thumb=40, chest=(-7, 4, 8), head=(-4, 0, 14), spine=(-3, 2, 0))),
            (42, P(L=FLEX, R=FLEX, curl=85, thumb=40, chest=(-7, -4, -8), head=(-4, 0, -14), spine=(-3, -2, 0))),
            (54, P(L=FLEX, R=FLEX_IN, curl=85, thumb=40, chest=(-6, 3, 6), head=(-2, 0, 20))),
            (66, P(L=FIST_UP, R=PODIUM, curlL=85, thumb=40, chest=(-8, -3, 5), head=(-8, 0, 6))),
            (84, idle0)])
    else:
        keys = [(0, idle0), (6, P(L=FIST_MID, R=FIST_MID, curl=80, crouch=16, chest=(8, 0, 0)))]
        f = 12
        for i in range(4):  # four happy jumps, arms waving
            tw = 8 if i % 2 else -8
            keys.append((f, P(L=V_UP, R=V_UP2, curl=0, chest=(-8, 0, tw), head=(-10, 0, -tw), move=(0, 0, 0.14), hips=(0, 0, tw))))
            keys.append((f + 7, P(L=V_UP2, R=V_UP, curl=0, crouch=12, chest=(0, 0, -tw), head=(-4, 0, tw))))
            f += 14
        keys += [(f + 4, P(L=CLAP_C, R=CLAP_C, curl=5, chest=(-3, 0, 0))), (f + 9, P(L=CLAP_O, R=CLAP_O, curl=5, chest=(-3, 0, 0))),
                 (f + 13, P(L=CLAP_C, R=CLAP_C, curl=5, chest=(-3, 0, 0))), (f + 26, idle0)]
        A.action('CheerBig', keys)

    # ---------------------------------------------------------------- Dejected
    if cy:
        A.action('Dejected', [  # fist on the podium, head drops
            (0, idle0),
            (6, P(L=PODIUM, R=BUZZ_UP, curlR=85, thumb=40, chest=(-4, 0, 6), head=(-6, 0, -8))),
            (10, P(L=PODIUM, R=BUZZ_DN, curlR=85, thumb=40, chest=(14, 0, -5), spine=(6, 0, 0), head=(18, 0, 0), crouch=5)),
            (22, P(L=PODIUM, R=BUZZ_DN, curlR=85, thumb=40, chest=(12, 0, -4), spine=(6, 0, 0), head=(22, 0, -10))),
            (32, P(L=PODIUM, R=BUZZ_DN, curlR=85, thumb=40, chest=(12, 0, -4), spine=(6, 0, 0), head=(22, 0, 10))),
            (42, P(L=PODIUM, R=BUZZ_DN, curlR=85, thumb=40, chest=(12, 0, -4), spine=(6, 0, 0), head=(20, 0, -8))),
            (58, idle0)])
    else:
        A.action('Dejected', [  # palm to the forehead
            (0, idle0),
            (8, P(L=DROOP, R=DROOP, chest=(8, 0, 0), head=(10, 0, 0), spine=(3, 0, 0))),
            (18, P(L=FACE, R=DROOP, curlL=10, chest=(6, 0, 4), head=(14, 4, 6), spine=(3, 0, 0))),
            (30, P(L=FACE, R=DROOP, curlL=10, chest=(7, 0, 4), head=(16, 4, 0), spine=(3, 0, 0))),
            (40, P(L=FACE, R=DROOP, curlL=10, chest=(6, 0, 4), head=(14, 4, 10), spine=(3, 0, 0))),
            (58, idle0)])

    # ---------------------------------------------------------------- DejectedBig
    if cy:
        A.action('DejectedBig', [  # short circuit: jerks, then a slump
            (0, idle0),
            (4, P(L=FLEX_IN, R=PODIUM, curlL=0, chest=(-6, 8, 14), head=(-8, 10, 30))),
            (7, P(L=PODIUM, R=PODIUM, chest=(4, -8, -12), head=(6, -14, -28))),
            (10, P(L=BUZZ_UP, R=PODIUM, curlL=0, chest=(-4, 6, 10), head=(-12, 12, 24))),
            (13, P(L=PODIUM, R=FLEX_IN, curlR=0, chest=(6, -6, -8), head=(10, -10, -20))),
            (17, P(L=PODIUM, R=PODIUM, chest=(-3, 4, 6), head=(-6, 6, 16))),
            (26, P(L=DROOP, R=DROOP, chest=(18, 0, 0), spine=(10, 0, 0), neck=(10, 0, 0), head=(26, 0, 0), crouch=6)),
            (46, P(L=DROOP, R=DROOP, chest=(20, 0, 0), spine=(11, 0, 0), neck=(10, 0, 0), head=(28, 6, 0), crouch=7)),
            (50, P(L=DROOP, R=DROOP, chest=(18, 0, 3), spine=(10, 0, 0), neck=(10, 0, 0), head=(20, -8, 14), crouch=6)),
            (54, P(L=DROOP, R=DROOP, chest=(20, 0, 0), spine=(11, 0, 0), neck=(10, 0, 0), head=(28, 4, 0), crouch=7)),
            (70, P(L=PODIUM, R=PODIUM, chest=(8, 0, 0), spine=(4, 0, 0), head=(6, 0, 0))),
            (86, idle0)])
    else:
        A.action('DejectedBig', [  # hands on the head, lean back, then a slump
            (0, idle0),
            (8, P(L=HEAD, R=HEAD, curl=5, chest=(-10, 0, 0), spine=(-5, 0, 0), head=(-14, 0, 0))),
            (22, P(L=HEAD, R=HEAD, curl=5, chest=(-11, 0, 6), spine=(-5, 0, 0), head=(-12, 0, 8))),
            (34, P(L=HEAD, R=HEAD, curl=5, chest=(-10, 0, -6), spine=(-5, 0, 0), head=(-12, 0, -8))),
            (46, P(L=DROOP, R=DROOP, chest=(12, 0, 0), spine=(6, 0, 0), head=(18, 0, 0))),
            (58, P(L=DROOP, R=DROOP, chest=(12, 0, 0), spine=(6, 0, 0), head=(18, 0, -10))),
            (68, P(L=DROOP, R=DROOP, chest=(12, 0, 0), spine=(6, 0, 0), head=(18, 0, 10))),
            (86, idle0)])

    # ---------------------------------------------------------------- Win (loop)
    if cy:
        def win(t):  # both fists up, pumping, turning to the crowd
            pump = 0.5 + 0.5 * sn(t, 4)
            up = tuple((a * pump + b * (1 - pump)) for a, b in zip(FIST_UP[0], (0.55, -0.3, 0.55)))
            return P(L=(up, FIST_UP[1]), R=(up, FIST_UP[1]), curl=85, thumb=40,
                     chest=(-8 + 3 * sn(t, 4), 0, 12 * sn(t)), spine=(-3, 0, 6 * sn(t)),
                     head=(-8, 0, 14 * sn(t, 1, .05)), crouch=3 + 3 * (1 - pump))
        loop('Win', 120, win, step=5)
    else:
        def win(t):  # jumping, arms up
            j = abs(sn(t, 2))
            return P(L=V_UP if sn(t, 4) > 0 else V_UP2, R=V_UP2 if sn(t, 4) > 0 else V_UP, curl=0,
                     chest=(-8, 0, 10 * sn(t)), head=(-10, 0, 8 * sn(t, 1, .1)), hips=(0, 0, 8 * sn(t)),
                     move=(0, 0, 0.13 * j), crouch=10 * (1 - j))
        loop('Win', 120, win, step=5)

    # ---------------------------------------------------------------- Lose (loop)
    if cy:
        def lose(t):  # powered down, the odd spark of life
            tw = 1 if 0.3 < t < 0.36 else (-1 if 0.36 <= t < 0.4 else 0)
            return P(L=DROOP, R=DROOP, curl=10,
                     chest=(22 + sn(t), 0, 5 * tw), spine=(12, 2 * sn(t), 0), neck=(12, 0, 0),
                     head=(28 - 8 * abs(tw), 8 * tw, 16 * tw), crouch=7)
        loop('Lose', 120, lose, step=6)
    else:
        def lose(t):  # good sports: a shrug, then applause for the winner
            if t < 0.3:
                u = math.sin(math.pi * t / 0.3)
                return P(L=SHRUG, R=SHRUG, curl=0, chest=(2, 0, 0), head=(4, 6 * u, 0),
                         **{'shoulder.L': (0, -10 * u, 0), 'shoulder.R': (0, 10 * u, 0)})
            c = sn((t - 0.3) / 0.7, 5) > 0
            return P(L=CLAP_C if c else CLAP_O, R=CLAP_C if c else CLAP_O, curl=5,
                     chest=(-1, 0, -10), head=(2, 0, -14), spine=(0, 0, -4))
        loop('Lose', 150, lose, step=5)

    # ---------------------------------------------------------------- Wave (intro)
    if cy:
        A.action('Wave', [  # one-arm flex and a nod
            (0, idle0),
            (10, P(L=FLEX_IN, R=PODIUM, curlL=85, thumb=40, chest=(2, 0, 6))),
            (18, P(L=FLEX, R=PODIUM, curlL=85, thumb=40, chest=(-6, 4, 10), head=(-4, 0, 16))),
            (34, P(L=FLEX, R=PODIUM, curlL=85, thumb=40, chest=(-6, 4, 10), head=(6, 0, 16))),
            (42, P(L=FLEX, R=PODIUM, curlL=85, thumb=40, chest=(-6, 4, 10), head=(-4, 0, 16))),
            (60, idle0)])
    else:
        A.action('Wave', [
            (0, idle0),
            (10, P(L=WAVE_A, R=PODIUM, curlL=0, chest=(-3, 3, 0), head=(-4, 4, 0))),
            (16, P(L=WAVE_B, R=PODIUM, curlL=0, chest=(-3, 3, 0), head=(-4, 4, 4))),
            (22, P(L=WAVE_A, R=PODIUM, curlL=0, chest=(-3, 3, 0), head=(-4, 4, 0))),
            (28, P(L=WAVE_B, R=PODIUM, curlL=0, chest=(-3, 3, 0), head=(-4, 4, 4))),
            (34, P(L=WAVE_A, R=PODIUM, curlL=0, chest=(-3, 3, 0), head=(-4, 4, 0))),
            (40, P(L=WAVE_B, R=PODIUM, curlL=0, chest=(-3, 3, 0), head=(-4, 4, 4))),
            (58, idle0)])

    A.finish()
    return A
