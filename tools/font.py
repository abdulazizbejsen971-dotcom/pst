"""Шрифт для PDF: Liberation Sans (SIL OFL 1.1), только нужные знаки, плюс нарисованный ₸.
Запуск: python3 tools/font.py, результат в src/font.js"""
import base64, io, json
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools import subset
D = '/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf'
U = [*range(32, 127), *range(0xA0, 0x180), *range(0x391, 0x3CA), *range(0x400, 0x530), *range(0x2010, 0x2027), 0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x2070, *range(0x2074, 0x208A), 0x20AC, 0x20BD, 0x2103, 0x2116, 0x2122, 0x2126, *range(0x2190, 0x2194), 0x2205, 0x2206, 0x2212, 0x221A, 0x221E, 0x2248, 0x2260, 0x2264, 0x2265, 0x25A0, 0x25CF]
out = {}
for k, name in (('r', 'Regular'), ('b', 'Bold')):
    f = TTFont(D % name)
    w, t = (1251, 170) if k == 'r' else (1251, 270)
    p = TTGlyphPen(None)
    def box(x0, y0, x1, y1):
        p.moveTo((x0, y0)); p.lineTo((x0, y1)); p.lineTo((x1, y1)); p.lineTo((x1, y0)); p.closePath()
    top, gap = 1409, 130 if k == 'r' else 110
    box(60, top - t, w - 60, top)
    y = top - t - gap
    box(60, y - t, w - 60, y)
    box((w - t) // 2, 0, (w + t) // 2, y - t)
    f.setGlyphOrder(f.getGlyphOrder() + ['tenge'])
    f['glyf']['tenge'] = p.glyph()
    f['hmtx']['tenge'] = (w, 60)
    for c in f['cmap'].tables:
        if c.isUnicode(): c.cmap[0x20B8] = 'tenge'
    o = subset.Options(); o.hinting = False; o.layout_features = []; o.name_IDs = [0, 13, 14]; o.notdef_outline = True
    o.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'FFTM', 'kern', 'DSIG']
    s = subset.Subsetter(o); s.populate(unicodes=U + [0x20B8]); s.subset(f)
    b = io.BytesIO(); f.save(b)
    f = TTFont(io.BytesIO(b.getvalue())); c = f.getBestCmap(); u = f['head'].unitsPerEm
    out[k] = dict(ch=''.join(map(chr, sorted(c))), g=[f.getGlyphID(c[x]) for x in sorted(c)], w=[round(f['hmtx'][c[x]][0] * 1000 / u) for x in sorted(c)], f=base64.b64encode(b.getvalue()).decode())
    print(name, len(b.getvalue()), len(c))
open('src/font.js', 'w').write("/* Собрано командой python3 tools/font.py. Liberation Sans, SIL Open Font License 1.1, набор знаков сокращён, добавлен знак тенге. */\n(function (r, d) {\n  if (typeof module === 'object' && module.exports) module.exports = d;\n  else r.PSTFont = d;\n})(typeof self !== 'undefined' ? self : this, " + json.dumps(out, ensure_ascii=False) + ");\n")
