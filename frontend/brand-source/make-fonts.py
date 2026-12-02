# The two interface fonts, cut down to what the product draws: Latin-1 and common punctuation, weights 400-700.
# Source: the pinned @fontsource-variable packages (SIL Open Font License 1.1, copied next to the output).
# Run from frontend/ with fonttools and brotli installed:  python brand-source/make-fonts.py
# Why: with the whole Latin files (48 KB + 27 KB) the learner pages missed the mobile performance budget.
import io, os, shutil
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

PACKAGES = 'node_modules/@fontsource-variable/'
OUT = 'src/fonts'
CHARS = (
    list(range(0x20, 0x7F)) + list(range(0xA0, 0x100))
    + [0x131, 0x152, 0x153, 0x2C6, 0x2DA, 0x2DC]
    + list(range(0x2010, 0x2028))
    + [0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x2044, 0x20AC, 0x20B9, 0x2122]
    + [0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2215, 0x2264, 0x2265, 0xFEFF, 0xFFFD]
)
FEATURES = ['kern', 'liga', 'calt', 'tnum', 'ccmp', 'locl', 'mark', 'mkmk', 'case']


def make(package, name):
    font = TTFont(f'{PACKAGES}{package}/files/{package}-latin-wght-normal.woff2')
    font = instancer.instantiateVariableFont(font, {'wght': (400, 400, 700)})
    buffer = io.BytesIO()
    font.flavor = None
    font.save(buffer)
    buffer.seek(0)
    font = TTFont(buffer)
    options = subset.Options()
    options.layout_features = FEATURES
    options.hinting = False
    options.name_IDs = ['*']
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=CHARS)
    subsetter.subset(font)
    font.flavor = 'woff2'
    path = f'{OUT}/{name}.woff2'
    font.save(path)
    shutil.copyfile(f'{PACKAGES}{package}/LICENSE', f'{OUT}/{name}.LICENSE.txt')
    print(path, os.path.getsize(path))


os.makedirs(OUT, exist_ok=True)
make('inter', 'inter')
make('plus-jakarta-sans', 'plus-jakarta-sans')
