"""
大国小国首页转动的地球（game/client/globe.svg）里的三块国土：正面「大」「小」两国和中间一道国界，背面一块「白」。

形状照着用户给的两张图（logo_color.svg：大、小两个字形的国土和三截斜着的国界；bai_tile.svg：白字），
在 t = 0 时把正面的标志按原样「印」在朝着你的那一面上（背面的白字印在转过半圈的那一面），
再让地球绕自转轴转一圈，逐帧正射投影到球面上：48 帧（加回到起点的一帧），30 秒一圈，跟原来一样从左往右转，
球轴朝你倾 14°。转到背面的点贴在球的边缘上，整块都在背面时那一帧透明。

只改 globe.svg 里四个形状（h-big / h-small / h-white / h-border）的路径和各自的显隐，
其余（海、经纬线、光泽、外圈刻度）保持原样。另外：白字的外框不再用虚线（转起来虚线会爬），
国界改成三截实心的斜条（原来是会爬的虚线）。

    python scripts/dgxg-globe.py
"""

import math
import re
from pathlib import Path

GLOBE = Path(__file__).resolve().parent.parent / 'game' / 'client' / 'globe.svg'

CX, CY, R = 120.0, 120.0, 100.0
TILT = math.radians(14)  # 球轴朝你倾的角度（原来的经纬线量出来是 14°）
FRAMES = 48  # 一圈 48 步，每步 7.5°
STEP = 3.4  # 直线段每隔多少像素加一个点（直线印到球面上是弯的）

# ---- 用户给的形状（只有 M / L / Q / Z，绝对坐标） ----

LOGO = {
    'big': 'M30.86,6.49 Q30.86,3.50 33.64,3.82 L56.26,6.38 Q58.74,6.66 58.74,9.47 L58.74,25.07 L86.57,27.00 L83.05,48.22 L72.13,48.06 L79.62,68.99 L75.69,92.69 L57.74,94.42 Q56.42,94.55 55.68,93.36 L45.25,76.62 L34.29,95.37 Q33.47,96.77 31.98,96.91 L3.18,99.69 Q0.00,100.00 0.00,96.80 L0.00,72.89 Q0.00,72.00 0.46,71.22 L14.54,47.21 L3.18,47.05 Q0.00,47.00 0.00,43.80 L0.00,24.20 Q0.00,21.00 3.18,21.22 L30.86,23.14 Z',
    'small': 'M122.54,26.00 Q122.54,22.81 124.80,23.92 L137.20,30.02 Q138.35,30.59 138.35,32.28 L138.35,47.61 L139.72,44.93 Q140.35,43.70 141.39,44.10 L153.98,48.86 Q155.09,49.28 155.09,50.97 L155.09,69.29 Q155.09,70.18 154.66,70.84 L151.85,75.16 Q151.41,75.83 150.79,75.87 L141.16,76.51 Q140.35,76.57 139.87,75.67 L138.35,72.80 L138.35,84.37 Q138.35,86.64 136.73,86.79 L124.30,87.99 Q122.54,88.16 122.54,85.79 L122.54,73.68 L120.85,76.90 Q120.32,77.91 119.41,77.98 L107.52,78.77 Q106.99,78.81 106.54,78.50 L98.63,73.03 L102.49,48.51 L119.14,43.45 Q120.32,43.09 121.03,44.43 L122.54,47.32 Z',
    'border': 'M97.91,3.13 Q98.03,2.38 98.65,2.47 L101.80,2.90 Q102.71,3.02 102.53,4.12 L95.99,44.90 Q95.87,45.66 95.24,45.65 L91.98,45.58 Q91.03,45.56 91.21,44.40 Z M90.05,51.59 Q90.17,50.81 90.82,50.81 L94.10,50.84 Q95.04,50.85 94.86,52.00 L94.15,56.39 Q94.03,57.16 93.39,57.17 L90.10,57.19 Q89.14,57.20 89.32,56.03 Z M88.15,63.29 Q88.27,62.50 88.93,62.49 L92.24,62.42 Q93.19,62.39 93.00,63.55 L86.13,106.45 Q86.00,107.26 85.34,107.35 L81.90,107.82 Q80.90,107.96 81.09,106.74 Z',
}
BAI = 'M34.23,5.96 Q35.19,3.99 37.27,4.73 L54.61,10.85 Q57.19,11.77 56.47,14.57 L54.07,23.86 L77.92,28.64 Q79.89,29.03 79.89,31.41 L79.89,89.62 Q79.89,92.28 77.66,92.50 L7.09,99.31 Q3.97,99.62 3.97,96.44 L3.97,23.46 Q3.97,20.28 7.09,20.51 L26.45,21.89 Z M29.00,44.29 Q29.11,43.67 29.69,43.69 L61.06,44.41 Q61.79,44.43 61.66,45.25 L60.36,53.43 Q60.27,54.00 59.76,54.00 L28.19,54.00 Q27.34,54.00 27.49,53.11 Z M29.00,67.76 Q29.11,67.14 29.69,67.13 L61.06,66.20 Q61.79,66.18 61.66,67.01 L60.36,75.26 Q60.27,75.84 59.76,75.86 L28.19,77.52 Q27.34,77.56 27.49,76.67 Z'


def rings(d, scale, ox, oy):
    """把路径拆成一圈一圈的点（Q 曲线拆成小段，直线段按 STEP 加点），同时搬到屏幕坐标。"""
    toks = re.findall(r'[MLQZ]|-?\d+(?:\.\d+)?', d)
    out, cur, pos, i = [], [], None, 0

    def put(p):
        cur.append((ox + p[0] * scale, oy + p[1] * scale))

    def line_to(p):
        a = (ox + pos[0] * scale, oy + pos[1] * scale)
        b = (ox + p[0] * scale, oy + p[1] * scale)
        n = max(1, math.ceil(math.dist(a, b) / STEP))
        for k in range(1, n + 1):
            t = k / n
            cur.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))

    while i < len(toks):
        c = toks[i]
        if c == 'M':
            if cur:
                out.append(cur)
            cur = []
            pos = (float(toks[i + 1]), float(toks[i + 2]))
            put(pos)
            i += 3
        elif c == 'L':
            p = (float(toks[i + 1]), float(toks[i + 2]))
            line_to(p)
            pos = p
            i += 3
        elif c == 'Q':
            c1 = (float(toks[i + 1]), float(toks[i + 2]))
            p = (float(toks[i + 3]), float(toks[i + 4]))
            for k in range(1, 5):
                t = k / 4
                q = ((1 - t) ** 2 * pos[0] + 2 * (1 - t) * t * c1[0] + t * t * p[0], (1 - t) ** 2 * pos[1] + 2 * (1 - t) * t * c1[1] + t * t * p[1])
                put(q)
            pos = p
            i += 5
        elif c == 'Z':
            # 闭合：回到起点那一段也加点
            start = cur[0]
            sp = ((start[0] - ox) / scale, (start[1] - oy) / scale)
            line_to(sp)
            cur.pop()  # 最后一个点就是起点
            pos = sp
            i += 1
        else:
            raise ValueError(c)
    if cur:
        out.append(cur)
    return out


def lift(x, y, turn):
    """t = 0 时屏幕上 (x, y) 那一点（朝你那半球上）在球上的位置；turn：先把它转到哪个经度去（背面是 π）。"""
    X = (x - CX) / R
    up = -(y - CY) / R
    z = math.sqrt(max(0.0, 1 - X * X - up * up))
    Y = up * math.cos(TILT) + z * math.sin(TILT)
    Z = -up * math.sin(TILT) + z * math.cos(TILT)
    # 绕自转轴（Y）转 -turn，这样转了 turn 之后它正好在 (x, y)
    c, s = math.cos(-turn), math.sin(-turn)
    return (X * c + Z * s, Y, -X * s + Z * c)


def view(p, theta):
    """地球转了 theta 之后，球上一点在屏幕上的位置和深度（深度 < 0 就在背面）。"""
    X, Y, Z = p
    c, s = math.cos(theta), math.sin(theta)
    X, Z = X * c + Z * s, -X * s + Z * c
    up = Y * math.cos(TILT) - Z * math.sin(TILT)
    depth = Y * math.sin(TILT) + Z * math.cos(TILT)
    if depth < 0:
        # 在背面：贴到球的边缘上（往这个方向最近的那一点）
        n = math.hypot(X, up) or 1.0
        X, up = X / n, up / n
    return CX + R * X, CY - R * up, depth


def frames(shape):
    """每一帧的路径（同样多的点）和这一帧看不看得见。"""
    ds, vis = [], []
    for k in range(FRAMES + 1):
        theta = 2 * math.pi * k / FRAMES
        parts, seen = [], False
        for ring in shape:
            pts = [view(p, theta) for p in ring]
            seen = seen or any(d > 0.01 for _, _, d in pts)
            parts.append('M' + ' '.join(f'{x:.1f} {y:.1f}' for x, y, _ in pts) + 'Z')
        ds.append(''.join(parts))
        vis.append('1' if seen else '0')
    return ds, vis


# ---- 摆位：正面的标志居中、宽约 142；背面的白字高约 112 ----
FRONT_SCALE = 142 / 155.1
FRONT_OX = CX - 77.6 * FRONT_SCALE
FRONT_OY = CY - 55.1 * FRONT_SCALE + 2
BACK_SCALE = 112 / 95.6
BACK_OX = CX - 41.9 * BACK_SCALE
BACK_OY = CY - 51.8 * BACK_SCALE + 2

shapes = {
    'big': [[lift(x, y, 0) for x, y in r] for r in rings(LOGO['big'], FRONT_SCALE, FRONT_OX, FRONT_OY)],
    'small': [[lift(x, y, 0) for x, y in r] for r in rings(LOGO['small'], FRONT_SCALE, FRONT_OX, FRONT_OY)],
    'border': [[lift(x, y, 0) for x, y in r] for r in rings(LOGO['border'], FRONT_SCALE, FRONT_OX, FRONT_OY)],
    'white': [[lift(x, y, math.pi) for x, y in r] for r in rings(BAI, BACK_SCALE, BACK_OX, BACK_OY)],
}
data = {k: frames(v) for k, v in shapes.items()}

svg = GLOBE.read_text(encoding='utf-8')

# 四个形状的路径和逐帧动画
for k, (ds, _) in data.items():
    svg, n = re.subn(
        rf'<path id="h-{k}" d="[^"]*"><animate attributeName="d" ([^>]*?)values="[^"]*"></animate></path>',
        lambda m: f'<path id="h-{k}" d="{ds[0]}"><animate attributeName="d" {m.group(1)}values="{";".join(ds)}"></animate></path>',
        svg,
    )
    assert n == 1, k

# 各处显隐：跟在 <use href="#h-xxx"> 或 clip-path="url(#h-cb/cs/cw)" 后面的 opacity 动画
CLIP = {'cb': 'big', 'cs': 'small', 'cw': 'white'}


def vis_for(tag):
    m = re.search(r'href="#h-(big|small|white|border)"', tag)
    if m:
        return data[m.group(1)][1]
    m = re.search(r'clip-path="url\(#h-(cb|cs|cw)\)"', tag)
    return data[CLIP[m.group(1)]][1]


svg = re.sub(
    r'(<(?:use href="#h-(?:big|small|white|border)"|g clip-path="url\(#h-c[bsw]\)")[^>]*>)(<animate attributeName="opacity" [^>]*?values=")([^"]*)(")',
    lambda m: m.group(1) + m.group(2) + ';'.join(vis_for(m.group(1))) + m.group(4),
    svg,
)

# 白字的外框不用虚线；国界改成三截实心的墨色斜条
svg = re.sub(r'(<use href="#h-white" fill="none"[^>]*?) stroke-dasharray="[^"]*"', r'\1', svg)
svg = re.sub(r'<use href="#h-border"[^>]*>', '<use href="#h-border" fill="#1e1b17">', svg)

GLOBE.write_text(svg, encoding='utf-8', newline='\n')
print(f'globe.svg: {len(svg) // 1024} KB; 点数', {k: sum(len(r) for r in v) for k, v in shapes.items()})
print('看得见的帧', {k: ''.join(v[1]) for k, v in data.items()})
