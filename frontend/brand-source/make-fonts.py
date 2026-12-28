# The interface fonts, cut down to what the product draws: Latin-1, common punctuation and the Rupee sign (docs/design-system.md).
# Source: the pinned @fontsource packages (SIL Open Font License 1.1, copied next to the output). No request leaves the site.
# Run from frontend/ with fonttools and brotli installed:  python brand-source/make-fonts.py
# The Rupee sign is only in the "latin-ext" files, so it is a face of its own (unicode-range) that is fetched only when drawn.
# The script also prints the size-adjust / metric overrides of the fallback faces in src/index.css (no layout shift on swap).
import io, os, shutil
from fontTools import subset
from fontTools.ttLib import TTFont

PACKAGES = 'node_modules/@fontsource/'
OUT = 'src/fonts'
CHARS = (
    list(range(0x20, 0x7F)) + list(range(0xA0, 0x100))
    + [0x131, 0x152, 0x153, 0x2C6, 0x2DA, 0x2DC]
    + list(range(0x2010, 0x2028))
    + [0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x2044, 0x20AC, 0x2122]
    + [0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2215, 0x2264, 0x2265, 0xFEFF, 0xFFFD]
)
RUPEE = [0x20B9]
FEATURES = ['kern', 'liga', 'calt', 'tnum', 'ccmp', 'locl', 'mark', 'mkmk', 'case']
# name, package, weight, the local font the fallback face is made from
FACES = [
    ('source-serif-600', 'source-serif-4', 600, 'georgiab.ttf'),
    ('plex-sans-400', 'ibm-plex-sans', 400, 'arial.ttf'),
    ('plex-sans-500', 'ibm-plex-sans', 500, None),
    ('plex-sans-600', 'ibm-plex-sans', 600, None),
    ('plex-mono-500', 'ibm-plex-mono', 500, 'cour.ttf'),
    ('plex-mono-600', 'ibm-plex-mono', 600, None),
]
# how often each letter appears in English text: the weights of the average width
FREQUENCY = dict(zip(
    'abcdefghijklmnopqrstuvwxyz ',
    [8.2, 1.5, 2.8, 4.3, 12.7, 2.2, 2.0, 6.1, 7.0, 0.15, 0.77, 4.0, 2.4, 6.7, 7.5, 1.9, 0.095, 6.0, 6.3, 9.1, 2.8, 0.98,
     2.4, 0.15, 2.0, 0.074, 18.0],
))


def source(package, subset_name, weight):
    return f'{PACKAGES}{package}/files/{package}-{subset_name}-{weight}-normal.woff2'


def cut(path, chars, target):
    font = TTFont(path)
    options = subset.Options()
    options.layout_features = FEATURES
    options.hinting = False
    options.name_IDs = ['*']
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=chars)
    subsetter.subset(font)
    font.flavor = 'woff2'
    font.save(target)
    print(target, os.path.getsize(target))


def average_width(font):
    cmap = font.getBestCmap()
    metrics = font['hmtx']
    total = sum(metrics[cmap[ord(c)]][0] * f for c, f in FREQUENCY.items())
    return total / sum(FREQUENCY.values()) / font['head'].unitsPerEm


def overrides(name, path, local):
    local_path = os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', local)
    if not os.path.exists(local_path):
        return
    web = TTFont(path)
    adjust = average_width(web) / average_width(TTFont(local_path))
    hhea = web['hhea']
    upm = web['head'].unitsPerEm * adjust
    print(f'{name}: size-adjust {adjust:.2%}; ascent-override {hhea.ascent / upm:.2%}; '
          f'descent-override {-hhea.descent / upm:.2%}; line-gap-override {hhea.lineGap / upm:.2%}')


os.makedirs(OUT, exist_ok=True)
for name, package, weight, local in FACES:
    cut(source(package, 'latin', weight), CHARS, f'{OUT}/{name}.woff2')
    cut(source(package, 'latin-ext', weight), RUPEE, f'{OUT}/{name}-rupee.woff2')
    if local:
        overrides(name, source(package, 'latin', weight), local)
for package in ('source-serif-4', 'ibm-plex-sans', 'ibm-plex-mono'):
    shutil.copyfile(f'{PACKAGES}{package}/LICENSE', f'{OUT}/{package}.LICENSE.txt')
