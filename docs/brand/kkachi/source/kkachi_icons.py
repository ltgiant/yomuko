"""Parametric generator for the Kkachi icon directions (1024 canvas).

  python3 kkachi_icons.py <outDir>

Writes, per direction d in {a, b, c}: <outDir>/<d>/layers/{1-accent,2-body,3-white}.svg (Icon Composer
layers, no background, back to front), <d>/small.svg (opaque tile for 32 px and below, needs --bg colour
baked in via SMALL_BG), <d>/glyph.svg (toolbar silhouette on a 16-unit grid) and <d>/preview.svg.
Direction a: one magpie in profile perched on a lit word.  b: a magpie curled into a question mark whose
dot is the word.  c: a round, friendly magpie sitting on a lit word.
"""
import math, os, sys

INK, WHITE = '#17181C', '#FFFFFF'
P = {
    'accent': '#2E9C8F',      # magpie wing sheen (blue-green), used for the word
    'paper':  '#F3EDE2',
}

def svg(body, bg=None):
    rect = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ''
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
            + rect + body + '</svg>')

def path(d, fill, rule='nonzero'):
    return f'<path d="{d}" fill="{fill}" fill-rule="{rule}"/>'

def fmt(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')

def smooth_closed(pts, k=1.0):
    """Closed Catmull-Rom spline through pts, as cubic Béziers (tension k)."""
    n = len(pts)
    d = f'M {fmt(pts[0][0])} {fmt(pts[0][1])} '
    for i in range(n):
        p0, p1, p2, p3 = pts[(i - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6 * k, p1[1] + (p2[1] - p0[1]) / 6 * k)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6 * k, p2[1] - (p3[1] - p1[1]) / 6 * k)
        d += f'C {fmt(c1[0])} {fmt(c1[1])} {fmt(c2[0])} {fmt(c2[1])} {fmt(p2[0])} {fmt(p2[1])} '
    return d + 'Z'

def xf(d, sx=1, sy=1, tx=0, ty=0):
    """Apply scale+translate to every coordinate pair of a path made of M/L/C/Z with absolute coords."""
    out, toks, i = [], d.replace(',', ' ').split(), 0
    while i < len(toks):
        t = toks[i]
        if t in 'MLCZ':
            out.append(t); i += 1; continue
        x, y = float(toks[i]), float(toks[i + 1])
        out += [fmt(x * sx + tx), fmt(y * sy + ty)]; i += 2
    return ' '.join(out)

def rrect(x, y, w, h, r):
    k = 0.5523 * r
    return (f'M {fmt(x + r)} {fmt(y)} L {fmt(x + w - r)} {fmt(y)} C {fmt(x + w - r + k)} {fmt(y)} {fmt(x + w)} {fmt(y + r - k)} {fmt(x + w)} {fmt(y + r)} '
            f'L {fmt(x + w)} {fmt(y + h - r)} C {fmt(x + w)} {fmt(y + h - r + k)} {fmt(x + w - r + k)} {fmt(y + h)} {fmt(x + w - r)} {fmt(y + h)} '
            f'L {fmt(x + r)} {fmt(y + h)} C {fmt(x + r - k)} {fmt(y + h)} {fmt(x)} {fmt(y + h - r + k)} {fmt(x)} {fmt(y + h - r)} '
            f'L {fmt(x)} {fmt(y + r)} C {fmt(x)} {fmt(y + r - k)} {fmt(x + r - k)} {fmt(y)} {fmt(x + r)} {fmt(y)} Z')

def circle(cx, cy, r):
    k = 0.5523 * r
    return (f'M {fmt(cx)} {fmt(cy - r)} C {fmt(cx + k)} {fmt(cy - r)} {fmt(cx + r)} {fmt(cy - k)} {fmt(cx + r)} {fmt(cy)} '
            f'C {fmt(cx + r)} {fmt(cy + k)} {fmt(cx + k)} {fmt(cy + r)} {fmt(cx)} {fmt(cy + r)} '
            f'C {fmt(cx - k)} {fmt(cy + r)} {fmt(cx - r)} {fmt(cy + k)} {fmt(cx - r)} {fmt(cy)} '
            f'C {fmt(cx - r)} {fmt(cy - k)} {fmt(cx - k)} {fmt(cy - r)} {fmt(cx)} {fmt(cy - r)} Z')

# ---------- Direction A: perched magpie in profile on one lit word ----------
# Tail is a graduated wedge (wider toward the tip, rounded end) so 16 px does not read as a pen nib.
A_BODY = ('M 880 362 C 852 346 822 334 794 330 C 790 290 762 262 724 260 C 688 258 660 280 650 310 '
          'C 638 346 598 380 546 410 C 514 430 492 455 478 480 L 283 673 C 259 697 253 729 271 745 '
          'C 289 761 319 755 341 735 L 528 594 C 578 628 664 630 734 588 C 794 554 820 494 810 434 '
          'C 806 412 802 398 802 388 C 830 380 860 374 880 362 Z')
A_BELLY = 'M 800 446 C 794 500 762 540 708 558 C 664 572 616 570 580 558 C 626 514 712 466 800 446 Z'
A_SHOULDER = 'M 566 420 C 616 398 690 404 742 432 C 724 450 692 458 660 458 C 620 456 588 444 566 420 Z'
A_EYE = None
A_FEET = rrect(600, 610, 44, 88, 18) + ' ' + rrect(676, 600, 44, 98, 18)
A_WORD = rrect(520, 690, 330, 70, 35)

def direction_a(scale=1.25, dx=-195.5, dy=-117.5):
    tr = lambda d: xf(d, scale, scale, dx, dy)
    accent = path(tr(A_WORD), P['accent'])
    body = path(tr(A_BODY), INK) + path(tr(A_FEET), INK)
    white = path(tr(A_BELLY) + ' ' + tr(A_SHOULDER), WHITE)
    return accent, body, white

# ---------- Direction B: magpie curled into a question mark ----------
def bezier(p0, p1, p2, p3, n):
    return [((1 - t) ** 3 * p0[0] + 3 * (1 - t) ** 2 * t * p1[0] + 3 * (1 - t) * t * t * p2[0] + t ** 3 * p3[0],
             (1 - t) ** 3 * p0[1] + 3 * (1 - t) ** 2 * t * p1[1] + 3 * (1 - t) * t * t * p2[1] + t ** 3 * p3[1])
            for t in [i / n for i in range(n + 1)]]

def offset(center, widths):
    """Points on both sides of a centreline; side +1 is the inside of the question-mark hook."""
    a_side, b_side = [], []
    for i, (x, y) in enumerate(center):
        a = center[max(i - 1, 0)]; b = center[min(i + 1, len(center) - 1)]
        tx, ty = b[0] - a[0], b[1] - a[1]; L = math.hypot(tx, ty) or 1
        nx, ny = -ty / L, tx / L; w = widths[i] / 2
        a_side.append((x + nx * w, y + ny * w)); b_side.append((x - nx * w, y - ny * w))
    return a_side, b_side

def band(c, side, t1, t2, f_from, f_to):
    """Crescent between two offsets of the centreline c toward side, from t1 to t2 (ends tapered)."""
    n = len(c); i1, i2 = int(n * t1), int(n * t2)
    a = [(c[i][0] + (side[i][0] - c[i][0]) * f_to, c[i][1] + (side[i][1] - c[i][1]) * f_to) for i in range(i1, i2 + 1)]
    b = [(c[i][0] + (side[i][0] - c[i][0]) * f_from, c[i][1] + (side[i][1] - c[i][1]) * f_from) for i in range(i1, i2 + 1)]
    m = len(b)
    b = [(q[0] + (a[j][0] - q[0]) * (1 - math.sin(math.pi * j / (m - 1))), q[1] + (a[j][1] - q[1]) * (1 - math.sin(math.pi * j / (m - 1))))
         for j, q in enumerate(b)]
    return smooth_closed(a + b[::-1][1:-1])

def b_centre():
    return (bezier((300, 420), (300, 250), (500, 170), (630, 220), 12)[:-1]
            + bezier((630, 220), (780, 280), (780, 450), (660, 515), 12)[:-1]
            + bezier((660, 515), (575, 560), (548, 600), (548, 660), 8)[:-1]
            + bezier((548, 660), (548, 700), (548, 745), (548, 780), 5))

def direction_b(body_w=156, tail_w=116):
    c = b_centre(); n = len(c)
    widths = [body_w if i / (n - 1) < 0.62 else body_w + (tail_w - body_w) * min(1, (i / (n - 1) - 0.62) / 0.15)
              for i in range(n)]
    inside, outside = offset(c, widths)
    tip = c[-1]; r = tail_w / 2
    cap = [(tip[0] + r * math.cos(a), tip[1] + r * math.sin(a)) for a in [math.pi * k / 6 for k in range(1, 6)]]
    # the hook's start is the head: a round end, larger than the body
    hx, hy = c[0][0] - 14, c[0][1] + 36; hr = body_w * 0.86
    ring = inside + cap[::-1] + outside[::-1]
    stroke = smooth_closed(ring)
    head = circle(hx, hy, hr)
    beak = (f'M {fmt(hx - hr + 18)} {fmt(hy - 50)} L {fmt(hx - hr - 120)} {fmt(hy + 10)} '
            f'L {fmt(hx - hr + 14)} {fmt(hy + 46)} C {fmt(hx - hr)} {fmt(hy + 14)} {fmt(hx - hr)} {fmt(hy - 18)} {fmt(hx - hr + 18)} {fmt(hy - 46)} Z')
    body = path(stroke, INK) + path(head, INK) + path(beak, INK)
    # white belly: the inner half of the hook from the head to the bend (a two-tone back/belly, like a curled magpie)
    belly = band(c, inside, 0.04, 0.56, -0.05, 1.02)
    eye = circle(hx - 30, hy - 34, 24)
    white = path(belly + ' ' + eye, WHITE)
    dot = rrect(458, 846, 180, 96, 48)
    accent = path(dot, P['accent'])
    return accent, body, white

# ---------- Direction C: round friendly magpie on a lit word ----------
C_BODY = smooth_closed([(300, 500), (336, 392), (430, 312), (560, 292), (690, 330), (770, 420), (792, 530),
                       (752, 648), (650, 728), (520, 748), (410, 718), (330, 630)])
C_TAIL = 'M 360 600 C 300 640 220 690 120 740 C 84 758 92 812 132 812 C 230 812 360 760 470 716 Z'
C_BEAK = 'M 774 428 L 890 468 L 780 506 C 792 480 790 452 774 428 Z'
C_FEET = rrect(520, 730, 48, 76, 20) + ' ' + rrect(614, 722, 48, 84, 20)
C_TAIL_TIP = 'M 204.6 695.3 C 175 710 148 727 120 740 C 84 758 92 812 132 812 C 165 812 197 806 227.4 799.5 Z'

def direction_c(sheen=None, scapular=False, pupil=(678, 446), tail_ext=(0, 0), tail_tip=None):
    """Round, friendly magpie on a lit word.
    sheen: colour for the folded wing and tail (the magpie's blue-green gloss) or None for plain ink.
    scapular: white shoulder stripe above the wing. pupil: where the eye looks. tail_ext: move the tail tip."""
    body = C_BODY
    # tail leaves the lower back along the perch (tangent to the body, not aimed at its centre), widening to a
    # rounded wedge: a radial stick from a round body read as a magnifier in the clear appearances
    ex, ey = tail_ext
    tail = (f'M 360 600 C 300 640 {fmt(220 + ex * 0.6)} {fmt(690 + ey * 0.6)} {fmt(120 + ex)} {fmt(740 + ey)} '
            f'C {fmt(84 + ex)} {fmt(758 + ey)} {fmt(92 + ex)} {fmt(812 + ey)} {fmt(132 + ex)} {fmt(812 + ey)} '
            f'C {fmt(230 + ex * 0.6)} {fmt(812 + ey * 0.6)} 360 760 470 716 Z')
    beak = C_BEAK
    feet = C_FEET
    ink = path(tail, INK) + path(body, INK) + path(beak, INK) + path(feet, INK)
    if sheen:
        wing = smooth_closed([(636, 548), (566, 506), (472, 510), (392, 558), (340, 632), (432, 664), (550, 646), (624, 598)])
        ink += path(wing, sheen) + path(tail, sheen)
    if tail_tip:   # the magpie's green-blue gloss, only on the last third of the tail
        ink += path(C_TAIL_TIP, tail_tip)
    belly = smooth_closed([(784, 548), (744, 646), (652, 712), (544, 724), (478, 704), (590, 668), (708, 610)])
    eye = circle(664, 426, 54)
    white_parts = belly + ' ' + eye
    if scapular:
        white_parts += ' ' + smooth_closed([(612, 512), (540, 474), (456, 484), (382, 532), (398, 560), (466, 524), (540, 516), (604, 538)])
    whites = path(white_parts, WHITE)
    pupil_p = path(circle(pupil[0], pupil[1], 28), INK)
    word = rrect(430, 800, 380, 72, 36)
    accent = path(word, P['accent'])
    return accent, ink, whites + pupil_p

DIRS = {'a': direction_a, 'b': direction_b, 'c': direction_c}

def small(d, bg, accent):
    """Opaque tile for 32 px and below: art scaled up about its centre, fine details dropped."""
    acc, body, white = DIRS[d]()
    if d == 'a':   # drop the shoulder flash, keep the belly
        white = path(xf(A_BELLY, 1.25, 1.25, -195.5, -117.5), WHITE)
    if d == 'b':   # drop the eye
        c = b_centre(); n = len(c)
        widths = [156 if i / (n - 1) < 0.62 else 156 + (116 - 156) * min(1, (i / (n - 1) - 0.62) / 0.15) for i in range(n)]
        inside, _ = offset(c, widths)
        white = path(band(c, inside, 0.04, 0.56, -0.05, 1.02), WHITE)
    s_, cx, cy = {'a': (1.06, 512, 520), 'b': (1.06, 512, 560), 'c': (1.12, 500, 600)}[d]
    g = f'<g transform="translate({fmt(512 - cx * s_)} {fmt(512 - cy * s_)}) scale({s_})">'
    return svg(g + acc.replace(P['accent'], accent) + body + white + '</g>', bg)

def glyph(d):
    """Toolbar template on a 16-unit grid (alpha only): the direction's silhouette, belly cut out above 16 px."""
    if d == 'a':
        sil = path(A_BODY, '#000') + path(A_FEET, '#000') + path(A_WORD, '#000')
        box = (240, 250, 900, 770)
    elif d == 'b':
        acc, body, _ = direction_b(body_w=190, tail_w=150)
        sil = body.replace(INK, '#000') + acc.replace(P['accent'], '#000')
        box = (100, 130, 900, 950)
    else:
        # eye as an even-odd hole in the body (no <mask>): at 19 px and up it reads as a bird, not a cap
        acc, _, _ = direction_c()
        sil = (path(C_TAIL, '#000') + path(C_BODY + ' ' + circle(664, 426, 62), '#000', 'evenodd')
               + path(C_BEAK, '#000') + path(C_FEET, '#000') + acc.replace(P['accent'], '#000'))
        box = (100, 280, 900, 880)
    x0, y0, x1, y1 = box; sc = 15.0 / max(x1 - x0, y1 - y0)
    tx = 8 - (x0 + x1) / 2 * sc; ty = 8 - (y0 + y1) / 2 * sc
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16">'
            f'<g transform="translate({fmt(tx)} {fmt(ty)}) scale({sc:.5f})">{sil}</g></svg>')

def write(out, name, layers, bg):
    d = os.path.join(out, name); os.makedirs(os.path.join(d, 'layers'), exist_ok=True)
    names = ['1-accent', '2-body', '3-white']
    for nm, l in zip(names, layers):
        open(os.path.join(d, 'layers', nm + '.svg'), 'w').write(svg(l))
    open(os.path.join(d, 'preview.svg'), 'w').write(svg(''.join(layers), bg))

if __name__ == '__main__':
    out = sys.argv[1]
    for k, fn in DIRS.items():
        write(out, k, fn(), P['paper'])
        open(os.path.join(out, k, 'glyph.svg'), 'w').write(glyph(k))
    print('ok', ' '.join(DIRS))
