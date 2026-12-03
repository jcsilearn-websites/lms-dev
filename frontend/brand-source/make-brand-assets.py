from PIL import Image, ImageDraw
import os, shutil
src = Image.open('brand-source/jcs-ilearn-logo-transparent.png').convert('RGBA')
src = src.crop(src.getchannel('A').point(lambda a: 255 if a > 12 else 0).getbbox())
os.makedirs('public/brand', exist_ok=True)
os.makedirs('brand-source', exist_ok=True)

def is_blue(r, g, b):
    return b > r + 30 and b > g + 20

def dark_variant(im):
    out = im.copy(); px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a == 0: continue
            if is_blue(r, g, b):
                # keep the soft gradient of the lettering, move it to a very light tint of the same hue
                t = min(1, max(0, (b - 120) / 60))
                px[x, y] = (round(232 - 22 * t), round(233 - 20 * t), 255, a)
            else:
                v = (r + g + b) / 3
                if v > 235:   # the white dot of the head stays white
                    px[x, y] = (245, 246, 255, a)
                else:
                    n = round(105 + v * 0.75)
                    px[x, y] = (n, n, min(255, n + 4), a)
    return out

def save(im, path, h):
    w = round(im.width * h / im.height)
    r = im.resize((w, h), Image.LANCZOS)
    # a palette with alpha is a third of the size and indistinguishable at these sizes
    r.quantize(colors=255, method=Image.FASTOCTREE).save(path, optimize=True)
    print(path, w, h, os.path.getsize(path))

dark = dark_variant(src)
for name, im in (('jcs-ilearn', src), ('jcs-ilearn-dark', dark)):
    save(im, f'public/brand/{name}.png', 48)
    save(im, f'public/brand/{name}@2x.png', 96)

# the gear-and-checkmark mark: the second block of columns of the lockup
a = src.getchannel('A')
cols = [x for x in range(src.width) if a.crop((x, 0, x + 1, src.height)).getextrema()[1] > 40]
blocks = []; start = prev = cols[0]
for x in cols[1:]:
    if x > prev + 14: blocks.append((start, prev)); start = x
    prev = x
blocks.append((start, prev))
print(blocks)
gear = [b for b in blocks if b[0] > src.width * 0.25 and b[1] < src.width * 0.5]
mark = src.crop((gear[0][0], 0, gear[-1][1] + 1, src.height))
mark = mark.crop(mark.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox())

def square(im, size, pad, bg=None, radius=0):
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    if bg:
        ImageDraw.Draw(canvas).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=bg)
    inner = size - 2 * pad
    r = min(inner / im.width, inner / im.height)
    m = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    canvas.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    return canvas

save(mark, 'public/brand/mark.png', 48)
save(mark, 'public/brand/mark@2x.png', 96)
save(dark_variant(mark), 'public/brand/mark-dark.png', 48)
save(dark_variant(mark), 'public/brand/mark-dark@2x.png', 96)
# favicon and app icons: the light mark on a tile of the logo's navy, the portal's own colour, readable on light and dark chrome
NAVY = (13, 13, 125, 255)
light = dark_variant(mark)
tile = lambda s: square(light, s, max(1, s // 12), NAVY, s // 5)
tile(64).save('public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
tile(32).save('public/brand/favicon-32.png', optimize=True)
square(light, 180, 24, NAVY, 0).convert('RGB').save('public/brand/apple-touch-icon.png', optimize=True)
tile(192).quantize(colors=96, method=Image.FASTOCTREE).save('public/brand/icon-192.png', optimize=True)
square(light, 512, 84, NAVY, 0).convert('RGB').quantize(colors=128).save('public/brand/icon-512.png', optimize=True)
