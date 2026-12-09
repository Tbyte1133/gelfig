"""
Draw each gel with the lanes both tools used and the bands each tool found:
GelFig ticks on the left edge of each lane, ImageJ ticks on the right edge.

    pip install pillow
    python plot_overlay.py
"""
import csv
import json
import os

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
GELFIG = (43, 58, 158)    # blue
IMAGEJ = (210, 69, 106)   # pink
LANE = (120, 130, 150)


def rows(path):
    with open(path) as f:
        return list(csv.DictReader(l for l in f if not l.startswith('#')))


def font(size):
    for name in ('DejaVuSans.ttf', 'Arial.ttf', 'arial.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def overlay(name, cfg):
    lanes = json.load(open(os.path.join(HERE, 'results', f'{name}_lanes.json')))
    img = Image.open(os.path.join(HERE, cfg['image'])).convert('RGB')
    W, H = img.size
    pad_top, pad_bottom = 46, 34
    canvas = Image.new('RGB', (W, H + pad_top + pad_bottom), 'white')
    canvas.paste(img, (0, pad_top))
    d = ImageDraw.Draw(canvas)
    f, fb = font(15), font(17)
    g = rows(os.path.join(HERE, 'results', f'{name}_gelfig.csv'))
    j = rows(os.path.join(HERE, 'results', f'{name}_imagej.csv'))
    for i, lane in enumerate(lanes['lanes']):
        x, w = lane['x'], lane['width']
        x0, x1 = x - w / 2, x + w / 2
        d.rectangle([x0, pad_top, x1, pad_top + H - 1], outline=LANE, width=1)
        label = cfg['labels'][i] if i < len(cfg['labels']) else str(i + 1)
        d.text((x, pad_top - 8), label, fill=(30, 30, 30), font=f, anchor='ms')
        for r in g:
            if int(r['lane']) == i + 1:
                y = pad_top + float(r['y_px'])
                d.line([x0 - 7, y, x0 + 7, y], fill=GELFIG, width=3)
        for r in j:
            if int(r['lane']) == i + 1:
                y = pad_top + float(r['y_px'])
                d.line([x1 - 7, y, x1 + 7, y], fill=IMAGEJ, width=3)
    yb = H + pad_top + 22
    d.line([10, yb - 5, 34, yb - 5], fill=GELFIG, width=3)
    d.text((40, yb), 'GelFig band', fill=(30, 30, 30), font=fb, anchor='ls')
    d.line([180, yb - 5, 204, yb - 5], fill=IMAGEJ, width=3)
    d.text((210, yb), 'ImageJ 1.54u band', fill=(30, 30, 30), font=fb, anchor='ls')
    out = os.path.join(HERE, 'results', f'{name}_overlay.png')
    canvas.save(out, optimize=True)
    print('wrote', out)


if __name__ == '__main__':
    gels = json.load(open(os.path.join(HERE, 'gels.json')))
    for name, cfg in gels.items():
        overlay(name, cfg)
