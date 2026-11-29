"""Lay every direction's screenshots out on one sheet, with its notes underneath.

Usage: python -I contact_sheet.py <shots-dir> <out.png> [--skeleton <skeleton.png>]

<shots-dir> holds one folder per direction (e.g. 01-<短名>/) with 1440x900.png
and 390x844.png. The notes for a direction sit next to its sample, one level up:
<shots-dir>/../01-<短名>.txt (UTF-8): line 1 = 名字 · 取材来源, then the three
features borrowed from the source object, one per line.

--skeleton also writes a blurred greyscale sheet without the notes: colour and
type drop out and only the layout skeleton is left, to check that no two
directions share one layout.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

DESK_W = 720          # desktop thumbnail width (1440x900 -> 720x450)
PHONE_H = 450         # phone thumbnail height, matched to the desktop one
GAP = 24
COLS = 2
BG = "#f2f2f2"


def font(size):
    for name in ("msyh.ttc", "simhei.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def wrap(draw, text, fnt, width):
    lines, line = [], ""
    for ch in text:
        if draw.textlength(line + ch, font=fnt) > width and line:
            lines.append(line)
            line = ch
        else:
            line += ch
    return lines + [line] if line else lines


def tile_for(d, notes, skeleton):
    desk = Image.open(d / "1440x900.png").convert("RGB")
    desk = desk.resize((DESK_W, round(desk.height * DESK_W / desk.width)))
    phone = None
    if (d / "390x844.png").exists():
        phone = Image.open(d / "390x844.png").convert("RGB")
        phone = phone.resize((round(phone.width * PHONE_H / phone.height), PHONE_H))
    if skeleton:
        desk = ImageOps.autocontrast(ImageOps.grayscale(desk).filter(ImageFilter.GaussianBlur(7))).convert("RGB")
        if phone:
            phone = ImageOps.autocontrast(ImageOps.grayscale(phone).filter(ImageFilter.GaussianBlur(5))).convert("RGB")
    w = DESK_W + (GAP // 2 + phone.width if phone else 0)
    probe = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    head_f, body_f = font(22), font(17)
    title = notes[0] if notes and not skeleton else d.name
    head = wrap(probe, f"{d.name}  {title}" if title != d.name else title, head_f, w)
    body = [] if skeleton else [ln for f in notes[1:4] for ln in wrap(probe, f"· {f}", body_f, w)]
    top = 10 + 30 * len(head)
    imgs_h = max(desk.height, PHONE_H if phone else 0)
    tile = Image.new("RGB", (w, top + imgs_h + (12 + 26 * len(body) if body else 0)), BG)
    draw = ImageDraw.Draw(tile)
    for i, ln in enumerate(head):
        draw.text((2, 4 + 30 * i), ln, fill="#111", font=head_f)
    tile.paste(desk, (0, top))
    if phone:
        tile.paste(phone, (DESK_W + GAP // 2, top))
    for i, ln in enumerate(body):
        draw.text((2, top + imgs_h + 10 + 26 * i), ln, fill="#333", font=body_f)
    return tile


def sheet(dirs, notes_of, out_path, skeleton):
    tiles = [tile_for(d, notes_of(d), skeleton) for d in dirs]
    tw, th = max(t.width for t in tiles), max(t.height for t in tiles)
    rows = (len(tiles) + COLS - 1) // COLS
    out = Image.new("RGB", (GAP + COLS * (tw + GAP), GAP + rows * (th + GAP)), BG)
    for i, t in enumerate(tiles):
        r, c = divmod(i, COLS)
        out.paste(t, (GAP + c * (tw + GAP), GAP + r * (th + GAP)))
    out.save(out_path)
    print(out_path)


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # console may be cp932/cp936
    skeleton_out = None
    if "--skeleton" in argv:
        i = argv.index("--skeleton")
        skeleton_out = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    if len(argv) != 2:
        sys.exit(__doc__)
    shots_dir, out_path = Path(argv[0]), argv[1]
    dirs = sorted(p for p in shots_dir.iterdir() if p.is_dir())
    if not dirs:
        sys.exit(f"no direction folders in {shots_dir}")

    def notes_of(d):
        f = shots_dir.parent / f"{d.name}.txt"
        if not f.exists():
            print(f"! 缺少说明：{f}（第一行名字 · 来源，后面三行借来的特征）")
            return []
        return [ln.strip() for ln in f.read_text(encoding="utf-8").splitlines() if ln.strip()]

    sheet(dirs, notes_of, out_path, skeleton=False)
    if skeleton_out:
        sheet(dirs, notes_of, skeleton_out, skeleton=True)


if __name__ == "__main__":
    main(sys.argv[1:])
