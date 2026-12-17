# Draws the final SilkGet icon ("Thread", design/icons-v3.html option B, rounded tile)
# and writes: build/sia.ico, ui/icon.png (tray + windows), extension/icons/*.png
import os
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
K = 4                     # draw at 1024 px (4 x the 256 design grid), then shrink
N = 256 * K


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


def ramp(t, stops):        # t: array 0..1 -> RGB from gradient stops
    out = np.zeros(t.shape + (3,))
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        m = (t >= a) & (t <= b)
        f = ((t - a) / (b - a))[..., None]
        out[m] = (hexc(ca) * (1 - f) + hexc(cb) * f)[m]
    out[t < stops[0][0]] = hexc(stops[0][1])
    out[t > stops[-1][0]] = hexc(stops[-1][1])
    return out


def cubic(p0, p1, p2, p3, n=200):
    t = np.linspace(0, 1, n)[:, None]
    return ((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3


def stroke_mask(points, width):
    m = Image.new("L", (N, N), 0)
    d = ImageDraw.Draw(m)
    r = width * K / 2
    for x, y in points * K:
        d.ellipse((x - r, y - r, x + r, y + r), fill=255)
    return np.asarray(m, float) / 255


def layer(rgb, alpha, base):   # alpha-composite an RGB layer over base (RGBA float)
    a = alpha[..., None]
    base[..., :3] = rgb * a + base[..., :3] * (1 - a)
    base[..., 3] = alpha + base[..., 3] * (1 - alpha)


def draw():
    img = np.zeros((N, N, 4))
    yy, xx = np.mgrid[0:N, 0:N] / K

    # tile: rounded square, dark emerald top -> near black bottom
    tm = Image.new("L", (N, N), 0)
    ImageDraw.Draw(tm).rounded_rectangle((8 * K, 8 * K, 248 * K, 248 * K), radius=52 * K, fill=255)
    tile = np.asarray(tm, float) / 255
    layer(ramp((yy - 8) / 240, [(0, "#0c2a20"), (1, "#020806")]), tile, img)
    # fine rim
    rm = Image.new("L", (N, N), 0)
    ImageDraw.Draw(rm).rounded_rectangle((8.5 * K, 8.5 * K, 247.5 * K, 247.5 * K), radius=52 * K,
                                         outline=255, width=K)
    layer(np.broadcast_to(hexc("#2a9c77"), (N, N, 3)), np.asarray(rm, float) / 255 * .35 * tile, img)

    # silk thread: M128 40 C 60 72, 196 112, 128 150 C 108 162, 128 178, 128 196
    P = lambda *a: np.array(a, float)
    thread = np.vstack([cubic(P(128, 40), P(60, 72), P(196, 112), P(128, 150)),
                        cubic(P(128, 150), P(108, 162), P(128, 178), P(128, 196))])
    x0, y0 = thread.min(0)
    x1, y1 = thread.max(0)
    t = ((xx - x0) / (x1 - x0) + (yy - y0) / (y1 - y0)) / 2      # SVG objectBoundingBox 0,0 -> 1,1
    layer(ramp(t, [(0, "#eafff6"), (.35, "#8dffd6"), (.7, "#1fae80"), (1, "#0d5a42")]),
          stroke_mask(thread, 30), img)

    # arrow head: M90 170 L128 208 L166 170
    head = np.vstack([np.linspace(P(90, 170), P(128, 208), 120), np.linspace(P(128, 208), P(166, 170), 120)])
    layer(np.broadcast_to(hexc("#c9f7e3"), (N, N, 3)), stroke_mask(head, 28), img)

    out = np.zeros_like(img)
    a = img[..., 3:4]
    out[..., :3] = np.where(a > 0, img[..., :3] / np.maximum(a, 1e-6), 0)   # un-premultiply
    out[..., 3] = img[..., 3]
    out[..., :3] *= 1
    rgba = np.dstack([out[..., :3], out[..., 3] * 255]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


if __name__ == "__main__":
    big = draw()
    size = lambda s: big.resize((s, s), Image.LANCZOS)
    size(256).save(os.path.join(ROOT, "ui", "icon.png"))
    size(256).save(os.path.join(ROOT, "build", "sia.ico"),
                   sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)])
    os.makedirs(os.path.join(ROOT, "extension", "icons"), exist_ok=True)
    for s in (16, 32, 48, 128):
        size(s).save(os.path.join(ROOT, "extension", "icons", f"{s}.png"))
    size(1024).save(os.path.join(ROOT, "design", "silkget-icon-1024.png"))
    print("icon ok")
