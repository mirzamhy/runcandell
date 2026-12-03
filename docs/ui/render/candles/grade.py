"""<name>.npy -> <name>.png: exposure, bloom, ACES. Then sheet.png. python grade.py name ..."""
import sys
from pathlib import Path
import cv2
import numpy as np

P = Path(__file__).parent
G = {'city': (.8, .09), 'glass': (.9, .10), 'neon': (.8, .14), 'gold': (.72, .08), 'peaks': (.8, .09), 'clay': (.8, .02), 'hero': (.75, .05)}
# night filter: (saturation, brightness of everything but the glow, violet haze that lifts the blacks, vignette)
F = {'city': (.88, .76, .05, .16), 'peaks': (.90, .84, .05, .14), 'hero': (.88, .72, .04, .16)}
for n in sys.argv[1:]:
    e, b = G[n]
    a = np.clip(np.load(P / f'{n}.npy') * e, 0, 60)
    h, w = a.shape[:2]
    bl = sum(cv2.GaussianBlur(np.minimum(a, 12), (0, 0), w * s) for s in (.004, .012, .035, .09)) / 4
    c = a * (1 - b) + bl * b * 2.2
    c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14)
    c = np.clip(c, 0, 1) ** (1 / 2.2)
    if n in F:
        s, k, hz, v = F[n]
        l = c @ np.array([.2126, .7152, .0722])
        c = (l[..., None] + (c - l[..., None]) * s) * (k + (.97 - k) * l[..., None] ** 2.5) * (1 - hz) + np.array([.30, .20, .52]) * hz
        y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]
        c *= 1 - v * np.clip((x * x + y * y) / 2, 0, 1)[..., None]
    c = c + np.random.default_rng(1).normal(0, .004, (h, w, 1))
    cv2.imwrite(str(P / f'{n}.png'), (np.clip(c, 0, 1)[:, :, ::-1] * 255).astype(np.uint8))
f = [cv2.resize(cv2.imread(str(P / f'{n}.png')), (900, 472), interpolation=cv2.INTER_AREA) for n in G if (P / f'{n}.png').exists()]
f += [np.zeros_like(f[0])] * (-len(f) % 2)
cv2.imwrite(str(P / 'sheet.png'), np.vstack([np.hstack(f[i:i + 2]) for i in range(0, len(f), 2)]))
