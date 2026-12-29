/* PST: те же листы, что идут в Excel, но в PDF. А4, шрифт внутри файла, ссылки рабочие. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f(require('./font.js'));
  else root.PSTPdf = f(root.PSTFont);
})(typeof self !== 'undefined' ? self : this, function (FONT) {
  'use strict';
  const INK = '1B1F24',
    COL = 5.5,
    LH = 1.28,
    PAD = 2.5;
  const fonts = {};
  for (const k of ['r', 'b']) {
    const d = FONT[k],
      m = new Map();
    [...d.ch].forEach((c, i) => m.set(c, [d.g[i], d.w[i]]));
    fonts[k] = m;
  }
  const chars = (t) => [...String(t).normalize('NFC').replace(/[\t\u2000-\u200a\u202f]/g, ' ').replace(/[\u200b-\u200f\ufeff\r]/g, '')];
  const g = (k, c) => fonts[k].get(c) || fonts[k].get('?');
  const width = (t, k, z) => chars(t).reduce((a, c) => a + g(k, c)[1], 0) * (z / 1000);
  const N = (x) => String(+x.toFixed(2));
  /* Число так, как его покажет русский Excel */
  const fmt = (v, n) => {
    if (typeof v !== 'number') return String(v ?? '');
    const pct = /%$/.test(n || ''),
      min = (/\.(0+)/.exec(n || '') || ['', ''])[1].length,
      max = (/\.([0#]+)/.exec(n || '') || ['', n ? '' : '######'])[1].length,
      [a, b = ''] = Math.abs(+((pct ? v * 100 : v) + (v < 0 ? -1e-9 : 1e-9)).toFixed(max)).toFixed(max).split('.');
    let d = b;
    while (d.length > min && d.endsWith('0')) d = d.slice(0, -1);
    return (v < 0 ? '-' : '') + a.replace(/\B(?=(\d{3})+$)/g, '\u00a0') + (d ? ',' + d : '') + (pct ? '%' : '');
  };
  const wrap = (t, k, z, w) => {
    const out = [];
    for (const p of String(t).split('\n')) {
      let l = '';
      for (let word of p.split(/ +/)) {
        const j = l ? l + ' ' + word : word;
        if (width(j, k, z) <= w) {
          l = j;
          continue;
        }
        if (l) out.push(l);
        while (width(word, k, z) > w && word.length > 1) {
          let i = 1;
          while (i < word.length && width(word.slice(0, i + 1), k, z) <= w) i++;
          out.push(word.slice(0, i));
          word = word.slice(i);
        }
        l = word;
      }
      out.push(l);
    }
    return out;
  };
  const colNo = (s) => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

  /* Раскладка листа: строки с высотой и готовыми к печати ячейками */
  function layout(s) {
    const W = s.portrait ? 595.28 : 841.89,
      H = s.portrait ? 841.89 : 595.28,
      m = { l: 36, t: 38, b: 44 },
      aw = W - m.l * 2,
      ah = H - m.t - m.b,
      cols = (s.pcols || s.cols).map((w) => w * COL),
      X = cols.reduce((a, w) => (a.push(a[a.length - 1] + w), a), [0]),
      span = {};
    for (const r of s.merge || []) {
      const [, a, n, b] = /^([A-Z]+)(\d+):([A-Z]+)/.exec(r);
      span[n + ':' + colNo(a)] = colNo(b);
    }
    const rows = s.rows.map((r, y) => {
      let h = (s.heights && s.heights[y]) || 14;
      const cells = [];
      (r || []).forEach((q, x) => {
        if (q === null || q === undefined) return;
        const c = typeof q === 'object' ? q : { v: q },
          st = c.s || {},
          end = span[y + 1 + ':' + x] ?? x,
          k = st.b ? 'b' : 'r',
          ind = (st.in || 0) * 7,
          w = X[end + 1] - X[x],
          inner = w - PAD * 2 - ind,
          num = typeof c.v === 'number',
          t = fmt(c.v, st.n);
        let z = st.sz || 10,
          L = t === '' ? [] : [t];
        if (t !== '' && width(t, k, z) > inner) {
          const next = (r || []).slice(end + 1).find((n) => n && n.v !== '' && n.v !== undefined);
          if (num) z *= inner / width(t, k, z);
          else if (st.w || end > x || next) {
            const long = Math.max(...t.split(/\s+/).map((q) => width(q, k, z)));
            if (long > inner) z *= Math.max(0.72, (inner / long) * 0.995); // длинное слово лучше уменьшить, чем рвать
            L = wrap(t, k, z, inner);
          }
        }
        if (L.length > 1) h = Math.max(h, L.length * z * LH + 6);
        cells.push({ x: X[x], w, L, k, z, ind, url: c.url, st, h: st.h || (num ? 'right' : 'left') });
      });
      return { h, cells, title: cells.length > 1 && cells[0].st.v === 'bottom' };
    });
    return { W, H, m, aw, ah, X, rows };
  }

  function write(sheets, o = {}) {
    const objs = [null, null], // 1 каталог, 2 страницы
      add = (v) => objs.push(v),
      used = { r: new Map(), b: new Map() },
      pages = [];
    const hex = (t, k) =>
      chars(t)
        .map((c) => {
          const q = g(k, c);
          used[k].set(q[0], [fonts[k].has(c) ? c : '?', q[1]]);
          return q[0].toString(16).padStart(4, '0');
        })
        .join('');
    const rgb = (c) => [0, 2, 4].map((i) => N(parseInt(c.slice(i, i + 2), 16) / 255)).join(' ');
    for (const s of sheets) {
      const L = layout(s),
        total = L.rows.reduce((a, r) => a + r.h, 0);
      let k = Math.min(1, L.aw / L.X[L.X.length - 1]);
      if (total * k > L.ah && (L.ah / total) * 1.18 > k) k = L.ah / total; // чуть не влезло: ужать на один лист
      const room = L.ah / k,
        rep = s.repeat ? L.rows[s.repeat - 1] : null,
        off = (L.aw - L.X[L.X.length - 1] * k) / 2;
      let page, y;
      const open = () => {
        page = { ops: [], links: [], L, s };
        pages.push(page);
        y = 0;
      };
      const draw = (r) => {
        const px = (v) => L.m.l + off + v * k,
          py = (v) => L.H - L.m.t - v * k,
          O = page.ops;
        for (const c of r.cells) if (c.st.bg) O.push(`${rgb(c.st.bg)} rg ${N(px(c.x))} ${N(py(y + r.h))} ${N(c.w * k)} ${N(r.h * k)} re f`);
        for (const c of r.cells) {
          const line = (b, x0, y0, x1, y1) => b && O.push(`${rgb(b[1])} RG ${b[0] === 'medium' ? 1.1 : 0.5} w ${N(px(x0))} ${N(py(y0))} m ${N(px(x1))} ${N(py(y1))} l S`);
          line(c.st.t, c.x, y, c.x + c.w, y);
          line(c.st.bt, c.x, y + r.h, c.x + c.w, y + r.h);
          line(c.st.l, c.x, y, c.x, y + r.h);
          line(c.st.r, c.x + c.w, y, c.x + c.w, y + r.h);
        }
        for (const c of r.cells) {
          const lh = c.z * LH,
            top = c.st.v === 'top' ? 2 : c.st.v === 'bottom' ? r.h - c.L.length * lh - 3 : (r.h - c.L.length * lh) / 2;
          c.L.forEach((t, i) => {
            const w = width(t, c.k, c.z),
              x = c.h === 'right' ? c.x + c.w - PAD - w - c.ind : c.h === 'center' ? c.x + (c.w - w) / 2 : c.x + PAD + c.ind,
              base = y + top + i * lh + c.z * 0.98;
            O.push(`BT ${rgb(c.st.c || INK)} rg /${c.k} ${N(c.z * k)} Tf ${N(px(x))} ${N(py(base))} Td <${hex(t, c.k)}> Tj ET`);
            if (c.url && /^https?:/i.test(c.url)) {
              O.push(`${rgb(c.st.c || INK)} RG 0.4 w ${N(px(x))} ${N(py(base + 1.6))} m ${N(px(x + w))} ${N(py(base + 1.6))} l S`);
              page.links.push([[px(x), py(base + 3), px(x + w), py(base - c.z)], c.url]);
            }
          });
        }
        y += r.h;
      };
      open();
      const tail = s.tail || Infinity,
        rest = (i) => L.rows.slice(i).reduce((a, r) => a + r.h, 0);
      L.rows.forEach((r, i) => {
        const need = i === tail && rest(i) < room ? rest(i) : r.title && L.rows[i + 1] ? r.h + L.rows[i + 1].h : r.h;
        if (y + need > room + 0.01 && y > 0) {
          open();
          if (rep && i >= s.repeat && i < tail) draw(rep);
        }
        draw(r);
      });
    }
    pages.forEach((p, i) => {
      const { L } = p,
        z = 7.5,
        ft = (t, right) => {
          let u = String(t);
          while (width(u, 'r', z) > L.aw - 90 && u) u = u.slice(0, -1);
          return `BT ${rgb('6B7480')} rg /r ${z} Tf ${N(right ? L.W - L.m.l - width(u, 'r', z) : L.m.l)} 24 Td <${hex(u, 'r')}> Tj ET`;
        };
      p.ops.push(ft(`Страница ${i + 1} из ${pages.length}`, 1));
      if (p.s.footer) p.ops.push(ft(p.s.footer));
    });
    /* шрифты, после всего текста: в файл идут ширины только использованных знаков */
    const F = {};
    for (const k of ['r', 'b']) {
      const bin = atob(FONT[k].f),
        name = k === 'r' ? 'PSTSANS+PSTSans' : 'PSTSANS+PSTSans-Bold';
      const U = [...used[k]].sort((a, b) => a[0] - b[0]),
        file = add({ d: `/Length1 ${bin.length}`, bin }),
        desc = add(`<</Type/FontDescriptor/FontName/${name}/Flags 4/FontBBox[-544 -303 1302 980]/ItalicAngle 0/Ascent 905/Descent -212/CapHeight 729/StemV ${k === 'r' ? 80 : 140}/FontFile2 ${file} 0 R>>`),
        cid = add(`<</Type/Font/Subtype/CIDFontType2/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${desc} 0 R/CIDToGIDMap/Identity/W[${U.map(([i, [, w]]) => `${i}[${w}]`).join('')}]>>`);
      let map = '';
      for (let i = 0; i < U.length; i += 100) {
        const p = U.slice(i, i + 100);
        map += `${p.length} beginbfchar\n${p.map(([i, [c]]) => `<${i.toString(16).padStart(4, '0')}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar\n`;
      }
      const tu = add({ d: '', bin: `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo <</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n${map}endcmap CMapName currentdict /CMap defineresource pop end end` });
      F[k] = add(`<</Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${cid} 0 R]/ToUnicode ${tu} 0 R>>`);
    }
    const ids = pages.map((p) => {
      const st = add({ d: '', bin: p.ops.join('\n') }),
        an = p.links.map(([r, u]) => {
          let v = u;
          try {
            v = new URL(u).href;
          } catch {}
          return add(`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${r.map(N).join(' ')}]/A<</S/URI/URI(${v.replace(/[^\x20-\x7e]/g, encodeURIComponent).replace(/[\\()]/g, '\\$&')})>>>>`);
        });
      return add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${p.L.W} ${p.L.H}]/Resources<</Font<</r ${F.r} 0 R/b ${F.b} 0 R>>>>/Contents ${st} 0 R${an.length ? `/Annots[${an.map((a) => a + ' 0 R').join(' ')}]` : ''}>>`);
    });
    const u16 = (t) => 'FEFF' + [...Array(t.length)].map((_, i) => t.charCodeAt(i).toString(16).padStart(4, '0')).join(''),
      info = add(`<</Title<${u16(o.title || 'PST')}>/Producer(PST)>>`);
    objs[0] = `<</Type/Catalog/Pages 2 0 R/Lang(ru)/ViewerPreferences<</DisplayDocTitle true>>>>`;
    objs[1] = `<</Type/Pages/Count ${ids.length}/Kids[${ids.map((i) => i + ' 0 R').join(' ')}]>>`;
    let out = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
    const at = objs.map((v, i) => {
      const p = out.length;
      out += `${i + 1} 0 obj\n${typeof v === 'string' ? v : `<<${v.d}/Length ${v.bin.length}>>\nstream\n${v.bin}\nendstream`}\nendobj\n`;
      return p;
    });
    const x = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R/Info ${info} 0 R>>\nstartxref\n${x}\n%%EOF\n`;
    return Uint8Array.from(out, (c) => c.charCodeAt(0));
  }
  return { write, fmt };
});
