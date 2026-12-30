"""Render the simulated practice scenes. Every scene has a spill of known area.
Usage: python tools/make_scenes.py   (needs numpy, pillow, scipy)"""
import json, pathlib
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import gaussian_filter, map_coordinates, zoom

OUT = pathlib.Path(__file__).resolve().parent.parent / "samples"
W, H, SS = 1600, 1200, 2

def fractal(rng, n=1024, beta=1.6):
    f = np.fft.fftfreq(n); k = np.hypot(*np.meshgrid(f, f)); k[0, 0] = 1
    s = np.fft.ifft2(np.fft.fft2(rng.normal(size=(n, n))) * k ** (-beta)).real
    return (s - s.mean()) / s.std()

def tex(t, x, y, scale):
    n = t.shape[0]
    return map_coordinates(t, [(y * scale) % n, (x * scale) % n], order=1, mode="grid-wrap")

def blob(rng, centre, r, wob, n=720):
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    d = np.ones(n)
    for k in range(2, 8):
        d += wob / k * np.sin(k * a + rng.uniform(0, 6.28))
    return centre[0] + 1.35 * r * d * np.cos(a), centre[1] + r * d * np.sin(a), a, d

def render(name, seed, soil, cam_h, pitch, fov, centre, r, wob, sheet, sheet_rot, pipe, oil, plume=None, grass=0.0, title=""):
    rng = np.random.default_rng(seed)
    w, h = W * SS, H * SS
    f = (w / 2) / np.tan(np.radians(fov / 2)); p = np.radians(pitch)
    u, v = np.meshgrid((np.arange(w) + .5 - w / 2) / f, (np.arange(h) + .5 - h / 2) / f)
    dx, dy, dz = u, np.cos(p) - v * np.sin(p), -np.sin(p) - v * np.cos(p)
    t = np.where(dz < -1e-3, cam_h / -np.minimum(dz, -1e-3), 1e3)
    X, Y = dx * t, dy * t
    n1, n2, n3 = fractal(rng, beta=1.7), fractal(rng, beta=1.0), fractal(rng, beta=.5)
    shade = 1 + .10 * tex(n1, X, Y, 90) + .07 * tex(n2, X, Y, 260) + .06 * tex(n3, X, Y, 500)
    img = np.asarray(soil, float)[None, None] * shade[..., None]
    peb = tex(n2, X + 7, Y + 3, 330) > 2.1
    img[peb] = img[peb] * 1.22 + 8
    if grass:
        g = (tex(n1, X + 3, Y, 60) + .7 * tex(n3, X, Y * .4, 420)) > (1.5 - grass + 1.4 * np.clip(centre[1] + .9 - Y, 0, 2))
        img[g] = np.array([86, 104, 48.]) * (.75 + .35 * np.abs(tex(n3, X, Y * .3, 600)))[g][:, None]
    # spill, exact polygon area by the shoelace rule
    bx, by, a, d = blob(rng, centre, r, wob)
    area = .5 * abs(np.dot(bx, np.roll(by, -1)) - np.dot(by, np.roll(bx, -1)))
    ang = np.arctan2((Y - centre[1]) / 1.0, (X - centre[0]) / 1.35) % (2 * np.pi)
    lim = np.interp(ang, np.append(a, 2 * np.pi), np.append(d, d[0])) * r
    q = np.hypot((X - centre[0]) / 1.35, Y - centre[1]) - lim
    if area and oil is not None:
        m = np.clip(.5 - q / .012, 0, 1)[..., None]
        sky = np.exp(-((tex(n1, X, Y, 30) - .6) ** 2) * 3)[..., None]
        o = np.asarray(oil, float) * (1 + .10 * tex(n2, X, Y, 120)[..., None]) + sky * np.array([16, 18, 22.])
        img = img * (1 - m) + o * m
    # reference sheet, A4
    c, s = np.cos(np.radians(sheet_rot)), np.sin(np.radians(sheet_rot))
    sx, sy = (X - sheet[0]) * c + (Y - sheet[1]) * s, -(X - sheet[0]) * s + (Y - sheet[1]) * c
    img[(np.abs(sx - .008) < .1485) & (np.abs(sy + .008) < .105)] *= .55
    on = (np.abs(sx) <= .1485) & (np.abs(sy) <= .105)
    img[on] = np.array([238, 238, 233.]) * (1 + .012 * tex(n2, X, Y, 90))[on][:, None]
    # pipe: a cylinder along x, resting on the ground at distance pipe[0]
    if pipe:
        py, pr = pipe
        sh = (Y > py - pr * 1.9) & (Y < py)
        img[sh] *= (.55 + .4 * np.clip((py - pr - Y) / (pr * .9), 0, 1))[sh][:, None]
        oy, oz = -py, cam_h - pr
        A = dy ** 2 + dz ** 2; B = 2 * (oy * dy + oz * dz); C = oy ** 2 + oz ** 2 - pr ** 2
        D = B * B - 4 * A * C; hit = D > 0
        tt = np.where(hit, (-B - np.sqrt(np.maximum(D, 0))) / (2 * A), 1e9)
        yy, zz, xx = tt * dy - py, cam_h + tt * dz - pr, tt * dx
        lam = np.clip((-.45 * yy + .85 * zz) / pr, 0, 1)
        th = np.arctan2(zz, -yy)
        rust = np.clip(tex(n1, xx, th * pr, 160) * .5 + .15, 0, 1)[..., None]
        base = np.array([150, 152, 148.]) * (1 - rust) + np.array([122, 70, 42.]) * rust
        col = base * (.32 + .8 * lam)[..., None] * (1 + .05 * tex(n3, xx, th * pr, 400))[..., None]
        for wx in (-1.9, .9, 3.4):
            ring = np.abs(xx - wx) < .018
            col[ring] *= .72
        img[hit] = col[hit]
    img *= (1 - .22 * (u ** 2 + v ** 2) / (u ** 2 + v ** 2).max())[..., None]
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(.6))
    arr = np.asarray(im).astype(float) + rng.normal(0, 2.2, (H, W, 1)) + rng.normal(0, 1, (H, W, 3))
    if plume:
        px, py2, ln, wd = plume
        yy, xx = np.mgrid[0:H, 0:W].astype(float)
        along = (py2 - yy) * .9 + (xx - px) * .42; across = (xx - px) * .9 - (py2 - yy) * .42
        n = zoom(fractal(rng, 256, 1.9), (H / 256, W / 256), order=1)
        n2_ = zoom(fractal(rng, 512, 1.4), (H / 512, W / 512), order=1)
        width = 9 + wd * np.clip(along, 0, None) ** .85
        dens = np.exp(-((across + 16 * n * np.clip(along / ln, 0, 1)) / width) ** 2) * np.clip(along / 14, 0, 1) * np.clip(1.15 - along / ln, 0, 1) ** .7
        dens = np.clip(dens * (1 + .32 * n2_ + .2 * n), 0, .94)[..., None]
        arr = arr * (1 - dens) + np.array([236, 239, 241.]) * dens
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(OUT / f"{name}.jpg", quality=90)
    def proj(x, y):
        fx, fy = np.array([0, np.cos(p), -np.sin(p)]), np.array([0, -np.sin(p), -np.cos(p)])
        P = np.array([x, y, -cam_h]); z = P @ fx
        return [round(P[0] / z * f / SS + W / 2, 2), round(P @ fy / z * f / SS + H / 2, 2)]
    cor = [proj(sheet[0] + a_ * c - b_ * s, sheet[1] + a_ * s + b_ * c) for a_, b_ in ((-.1485, .105), (.1485, .105), (.1485, -.105), (-.1485, -.105))]
    return dict(id=name, file=f"samples/{name}.jpg", title=title, true_area_m2=round(area, 3) if oil is not None else None,
                sheet_corners_px=cor, spill_seed_px=proj(*centre), simulated=True)

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    s = [
      render("laterite", 4, (168, 92, 58), 1.65, 38, 62, (.35, 2.15), .52, .5, (-.85, 1.75), 14, (3.35, .22), (24, 20, 19), title="Oil on red laterite beside a pipe"),
      render("sand", 11, (190, 172, 138), 1.7, 34, 64, (-.3, 2.5), .78, .6, (1.0, 1.85), -24, (4.3, .3), (30, 25, 21), title="Larger spill on river sand"),
      render("clay", 23, (128, 118, 104), 1.6, 47, 60, (.25, 1.55), .30, .55, (-.55, 1.35), 38, None, (22, 19, 18), grass=.55, title="Small patch on grey clay and grass"),
    ]
    (OUT / "scenes.json").write_text(json.dumps(s, indent=1))
    for x in s: print(x["id"], x["true_area_m2"], x["sheet_corners_px"])
