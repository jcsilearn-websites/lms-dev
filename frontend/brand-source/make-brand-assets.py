from PIL import Image, ImageDraw
import os
# THE LOGO IS NEVER RECOLOURED. Every file below is the original artwork (brand-source/jcs-ilearn-logo-transparent.png: dark blue lettering,
# grey gear, checkmark) cropped to its edges and resized: same colours, no tint, no inversion, no palette reduction. On a dark surface the app puts
# the logo on a white plate in CSS (.logo-plate); there is no light variant.
src = Image.open('brand-source/jcs-ilearn-logo-transparent.png').convert('RGBA')
src = src.crop(src.getchannel('A').point(lambda a: 255 if a > 12 else 0).getbbox())
os.makedirs('public/brand', exist_ok=True)

def save(im, path, h):
    w = round(im.width * h / im.height)
    r = im.resize((w, h), Image.LANCZOS)
    r.save(path, optimize=True)
    print(path, w, h, os.path.getsize(path))

save(src, 'public/brand/jcs-ilearn.png', 56)
save(src, 'public/brand/jcs-ilearn@2x.png', 112)

# the gear-and-checkmark mark: the second block of columns of the lockup
a = src.getchannel('A')
cols = [x for x in range(src.width) if a.crop((x, 0, x + 1, src.height)).getextrema()[1] > 40]
blocks = []; start = prev = cols[0]
for x in cols[1:]:
    if x > prev + 14: blocks.append((start, prev)); start = x
    prev = x
blocks.append((start, prev))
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
# favicon and app icons: the mark in its original colours on a white tile (readable on light and dark browser chrome)
WHITE = (255, 255, 255, 255)
tile = lambda s: square(mark, s, max(1, s // 10), WHITE, s // 5)
tile(64).save('public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
tile(32).save('public/brand/favicon-32.png', optimize=True)
square(mark, 180, 26, WHITE, 0).convert('RGB').save('public/brand/apple-touch-icon.png', optimize=True)
tile(192).save('public/brand/icon-192.png', optimize=True)
square(mark, 512, 92, WHITE, 0).convert('RGB').save('public/brand/icon-512.png', optimize=True)
