/* PST: чтение xlsx, docx, csv, pdf и запись xlsx. Работает в браузере и в Node. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f(require('./pst.js'), (b) => require('zlib').inflateRawSync(b));
  else
    root.PSTFiles = f(root.PST, async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
})(typeof self !== 'undefined' ? self : this, function (PST, inflate) {
  'use strict';
  const LIM = 60e6;
  const utf = (b) => new TextDecoder('utf-8').decode(b);
  const ent = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]));
  async function unzip(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = u8.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Файл повреждён');
    const n = v.getUint16(e + 10, true),
      out = {};
    let p = v.getUint32(e + 16, true),
      total = 0;
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Файл повреждён');
      const how = v.getUint16(p + 10, true),
        cs = v.getUint32(p + 20, true),
        us = v.getUint32(p + 24, true),
        nl = v.getUint16(p + 28, true),
        at = v.getUint32(p + 42, true),
        name = utf(u8.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (!/\.(xml|rels)$/i.test(name)) continue;
      if ((total += us) > LIM) throw new Error('Файл слишком большой');
      const st = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true),
        raw = u8.subarray(st, st + cs);
      out[name] = async () => utf(how ? await inflate(raw) : raw);
    }
    return out;
  }
  const col = (r) => [...r.replace(/\d+/g, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const txt = (x) => ent([...x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(''));
  async function xlsx(u8) {
    const z = await unzip(u8);
    if (!z['xl/workbook.xml']) throw new Error('Это не таблица Excel');
    const wb = await z['xl/workbook.xml'](),
      rel = z['xl/_rels/workbook.xml.rels'] ? await z['xl/_rels/workbook.xml.rels']() : '',
      ss = z['xl/sharedStrings.xml'] ? [...(await z['xl/sharedStrings.xml']()).matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\s*\/>/g)].map((m) => (m[1] ? txt(m[1]) : '')) : [];
    const sheets = [];
    for (const m of wb.matchAll(/<(?:\w+:)?sheet\s([^>]*)\/?>/g)) {
      const at = (k) => (new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(m[1]) || [])[1];
      const id = at('r:id') || (/\w+:id="([^"]*)"/.exec(m[1]) || [])[1],
        r = [...rel.matchAll(/<Relationship\s([^>]*)\/?>/g)].find((q) => q[1].includes(`Id="${id}"`)),
        t = r ? (/Target="([^"]*)"/.exec(r[1]) || [])[1] : '',
        f = t ? (t.startsWith('/') ? t.slice(1) : 'xl/' + t) : '';
      if (!z[f]) continue;
      const x = await z[f](),
        rows = [];
      let rn = 0;
      for (const rm of x.matchAll(/<(?:\w+:)?row(\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
        const nr = (/\sr="(\d+)"/.exec(rm[1] || '') || [])[1];
        rn = nr ? +nr : rn + 1;
        if (rn > 50000) break;
        const row = [];
        let cn = -1;
        for (const cm of rm[2].matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const a = cm[1] || '',
            ref = (/\sr="([A-Z]+)\d+"/.exec(a) || [])[1],
            ty = (/\st="(\w+)"/.exec(a) || [])[1],
            b = cm[2] || '';
          cn = ref ? col(ref) : cn + 1;
          if (cn > 200) break;
          const val = (/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(b) || [])[1];
          let q = '';
          if (ty === 's') q = ss[+val] ?? '';
          else if (ty === 'inlineStr') q = txt(b);
          else if (ty === 'str') q = ent(val || '');
          else if (ty === 'e') q = '';
          else if (val !== undefined) q = Number(val);
          row[cn] = q;
        }
        while (rows.length < rn - 1) rows.push([]);
        rows[rn - 1] = Array.from(row, (c) => c ?? '');
      }
      sheets.push({ name: ent(at('name') || ''), hidden: /hidden/i.test(at('state') || ''), rows });
    }
    return sheets;
  }
  async function docx(u8) {
    const z = await unzip(u8);
    if (!z['word/document.xml']) throw new Error('Это не документ Word');
    const x = await z['word/document.xml'](),
      para = (s) => [...s.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) => txt(m[0].replace(/<w:(tab|br)\s*\/>/g, '<w:t> </w:t>'))),
      tables = [];
    const rest = x.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (t) => {
      tables.push([...t.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((r) =>
        [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].flatMap((c) => {
          const g = +(/<w:gridSpan w:val="(\d+)"/.exec(c[0]) || [0, 1])[1];
          return [para(c[0]).join(' ').trim(), ...Array(Math.max(0, g - 1)).fill('')];
        }),
      ));
      return '';
    });
    return { tables, text: para(rest).join('\n') };
  }
  function decode(u8) {
    if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\ufeff/, '');
    } catch {
      return new TextDecoder('windows-1251').decode(u8);
    }
  }
  function csv(s) {
    const first = s.split(/\r?\n/).slice(0, 12).join('\n').replace(/"[^"]*"/g, ''),
      d = [';', '\t', ','].map((c) => [first.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1],
      rows = [[]];
    let c = '',
      q = false;
    for (let i = 0; i < s.length; i++) {
      const k = s[i];
      if (q) {
        if (k === '"') s[i + 1] === '"' ? ((c += '"'), i++) : (q = false);
        else c += k;
      } else if (k === '"' && c === '') q = true;
      else if (k === d) rows[rows.length - 1].push(c), (c = '');
      else if (k === '\n') rows[rows.length - 1].push(c.replace(/\r$/, '')), (c = ''), rows.push([]);
      else c += k;
    }
    rows[rows.length - 1].push(c);
    return rows;
  }

  /* ── PDF: из кусков текста с координатами собирает таблицу ── */
  function pdfRows(pages) {
    const all = [];
    let cols = null; // шапка переходит на следующие листы
    for (const its of pages) {
      const rules = its.rules || [];
      const T = its.filter((t) => t.s.trim() && !t.rot).map((t) => ({ ...t, s: t.s.trim() }));
      if (!T.length) continue;
      const hs = T.map((t) => t.h).sort((a, b) => a - b),
        H = hs[hs.length >> 1] || 8;
      /* строки по высоте */
      T.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const t of T) {
        const l = lines.find((q) => Math.abs(q.y - t.y) < H * 0.45);
        if (l) l.t.push(t);
        else lines.push({ y: t.y, t: [t] });
      }
      lines.sort((a, b) => b.y - a.y);
      lines.forEach((l) => l.t.sort((a, b) => a.x - b.x));
      /* шапка: слова «наименование» и «кол» недалеко по высоте */
      const nm = T.filter((t) => /наименован|^название|номенклатур|^товар$|^материал/i.test(t.s)),
        qt = T.filter((t) => /^кол(\.|-|ич|во|$|\s)/i.test(t.s));
      let hd = null;
      for (const a of nm) for (const b of qt) if (Math.abs(a.y - b.y) < H * 4 && b.x > a.x && !hd) hd = [a, b];
      let top = Infinity;
      if (hd) {
        const y1 = Math.max(hd[0].y, hd[1].y) + H * 2.6,
          y0 = Math.min(hd[0].y, hd[1].y) - H * 2.6;
        let head = T.filter((t) => t.y <= y1 && t.y >= y0 && !/\d{2,}/.test(t.s));
        /* тело ниже шапки: берём сверху вниз, пока слова похожи на шапку */
        const isH = (s) => /наимен|назван|номенкл|товар|матер|характер|технич|кол|ед|изм|цена|сумма|стоим|тип|марка|обознач|артик|код|завод|изгот|постав|произв|примеч|масса|№|п\/п|поз|докум|опрос|лист|оборуд|издел|един|кг|тенге|тг|₸|шт\b|ниц|рен/i.test(s) && s.length < 60;
        head = head.filter((t) => isH(t.s) && (Math.abs(t.y - hd[0].y) < H * 1.9 || Math.abs(t.y - hd[1].y) < H * 1.9 || t.y > hd[0].y));
        top = Math.min(...head.map((t) => t.y)) - H * 0.45;
        /* столбцы: слепить куски шапки, которые стоят друг под другом */
        const g = [];
        for (const t of head.sort((a, b) => a.x - b.x)) {
          const c = g.find((q) => t.x < q.x1 + H * 0.6 && t.x + t.w > q.x0 - H * 0.6);
          if (c) (c.x0 = Math.min(c.x0, t.x)), (c.x1 = Math.max(c.x1, t.x + t.w)), c.t.push(t);
          else g.push({ x0: t.x, x1: t.x + t.w, t: [t] });
        }
        cols = g.map((c) => ({ x0: c.x0, x1: c.x1, s: c.t.sort((a, b) => b.y - a.y || a.x - b.x).map((t) => t.s).join(' ') }));
      }
      if (!cols) continue;
      let body = lines.filter((l) => l.y < top);
      /* границы столбцов: пустые вертикальные полосы между шапками */
      const cut = [];
      for (let i = 0; i + 1 < cols.length; i++) {
        const a = cols[i].x1,
          b = cols[i + 1].x0;
        let best = null;
        const lo = (cols[i].x0 + cols[i].x1) / 2,
          hi = (cols[i + 1].x0 + cols[i + 1].x1) / 2;
        for (let x = lo; x <= hi; x += H * 0.12) {
          const n = body.reduce((s, l) => s + l.t.filter((t) => t.x < x - 0.1 && t.x + t.w > x + 0.1).length, 0),
            far = x < a ? a - x : x > b ? x - b : 0;
          const left = body.reduce((s, l) => s + l.t.filter((t) => t.x + t.w <= x && t.x + t.w > x - H * 0.25).length, 0);
          const k = [n * 100 + far * 0.02 + left * 0.001, x];
          if (!best || k[0] < best[0] - 1e-9) best = [...k, x];
          else if (Math.abs(k[0] - best[0]) < 1e-9) best[2] = x;
        }
        cut.push(best ? (best[1] + best[2]) / 2 : (a + b) / 2);
      }
      const ci = (t) => {
        const x = t.x + Math.min(t.w / 2, H * 1.2);
        let i = 0;
        while (i < cut.length && x > cut[i]) i++;
        return i;
      };
      if (hd) all.push(cols.map((c) => c.s));
      const find = (re) => cols.findIndex((c) => re.test(c.s)),
        qi = find(/^кол/i),
        ni = find(/наимен|назван|номенкл|товар|матер/i);
      const R = body.map((l) => {
        const r = cols.map(() => '');
        for (const t of l.t) {
          const i = ci(t);
          r[i] = (r[i] + ' ' + t.s).trim();
        }
        return { y: l.y, r, q: PST.num(r[qi]) !== null && PST.num(r[qi]) >= 0 };
      });
      /* в таблице есть линейки: всё между двумя линейками это одна строка */
      const nx = (cols[ni].x0 + cols[ni].x1) / 2,
        ry = [...new Set(rules.filter((q) => q.x0 < nx && q.x1 > nx).map((q) => Math.round(q.y * 2) / 2))].sort((a, b) => b - a).filter((y, i, a) => !i || a[i - 1] - y > H * 0.6),
        band = (y) => ry.findIndex((r, i) => y < r && (ry[i + 1] === undefined || y >= ry[i + 1] - 0.5)),
        used = new Set(R.map((x) => band(x.y)));
      if (ry.length > 3 && R.length && used.size >= Math.min(3, R.length) && Math.max(...[...used].map((b) => R.filter((x) => band(x.y) === b && x.q).length)) <= 1) {
        for (const b of [...used].sort((p, q) => p - q)) {
          if (b < 0 || b >= ry.length - 1) continue;
          const g = R.filter((x) => band(x.y) === b);
          all.push(cols.map((_, k) => g.map((x) => x.r[k]).filter(Boolean).join(' ').replace(/(\S)- (?!(?:и|или|на|с|по)\s)(?=[а-яa-z])/g, (m, c) => (/[а-яa-z]/i.test(c) ? c : m))));
        }
        continue;
      }
      /* строки без количества: продолжение названия или раздел */
      const anchors = R.filter((x) => x.q);
      const gap = [];
      for (let i = 1; i < R.length; i++) gap.push(R[i - 1].y - R[i].y);
      const minGap = gap.length ? Math.min(...gap) : 0;
      for (const x of R) {
        if (x.q || !x.r[ni]) continue;
        const i = R.indexOf(x),
          only = x.r.every((c, k) => !c || k === ni);
        const near = [];
        /* соседние строки вплотную (шаг как внутри ячейки) */
        for (const dir of [-1, 1]) {
          let k = i,
            y = x.y;
          while (R[k + dir] && Math.abs(R[k + dir].y - y) <= Math.min(H * 1.75, minGap * 1.25)) {
            k += dir;
            y = R[k].y;
            if (R[k].q) {
              near.push([Math.abs(R[k].y - x.y), R[k]]);
              break;
            }
          }
        }
        if (near.length && anchors.length) {
          const cont = near.sort((a, b) => a[0] - b[0])[0][1];
          /* все строки таблицы через один шаг: переноса не видно, решает текст */
          const even = gap.every((g) => g < minGap * 1.3) && gap.length > 3;
          if (!even || (only && /^[а-яa-z(,;0-9]/.test(x.r[ni]) && R[i - 1] && R[i - 1].q)) x.to = even ? R[i - 1] : cont;
        }
      }
      for (const a of anchors) {
        const g = R.filter((x) => x.to === a || x === a).sort((p, q) => q.y - p.y);
        if (g.length > 1) a.r = a.r.map((_, k) => g.map((x) => x.r[k]).filter(Boolean).join(' '));
      }
      R.filter((x) => !x.to).forEach((x) => all.push(x.r));
    }
    return all;
  }
  /* горизонтальные линейки листа в координатах текста */
  async function rulesOf(p, vp, lib) {
    const ol = await p.getOperatorList(),
      O = lib.OPS,
      out = [],
      st = [];
    let m = [1, 0, 0, 1, 0, 0];
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]],
      pt = (x, y) => {
        const v = vp.convertToViewportPoint(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
        return [v[0], -v[1]];
      },
      seg = (a, b) => Math.abs(a[1] - b[1]) < 0.6 && Math.abs(a[0] - b[0]) > 8 && out.push({ y: (a[1] + b[1]) / 2, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) });
    for (let i = 0; i < ol.fnArray.length; i++) {
      const f = ol.fnArray[i],
        a = ol.argsArray[i];
      if (f === O.save) st.push(m);
      else if (f === O.restore) m = st.pop() || m;
      else if (f === O.transform) m = mul(m, a);
      else if (f === O.constructPath) {
        for (const d of Array.isArray(a[1]) ? a[1] : [a[1]]) {
          if (!d || typeof d.length !== 'number') continue;
          let c = null,
            s0 = null;
          for (let k = 0; k < d.length; ) {
            const op = d[k++];
            if (op === 0) (c = s0 = pt(d[k], d[k + 1])), (k += 2);
            else if (op === 1) {
              const q = pt(d[k], d[k + 1]);
              if (c) seg(c, q);
              c = q;
              k += 2;
            } else if (op === 2) (c = pt(d[k + 4], d[k + 5])), (k += 6);
            else if (op === 3) (c = pt(d[k + 2], d[k + 3])), (k += 4);
            else if (op === 4) {
              if (c && s0) seg(c, s0);
              c = s0;
            } else break;
          }
        }
      }
      if (out.length > 20000) break;
    }
    return out;
  }
  async function pdf(u8, lib) {
    const doc = await lib.getDocument({ data: u8.slice(), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise,
      pages = [];
    let plain = '';
    for (let i = 1; i <= Math.min(doc.numPages, 200); i++) {
      const p = await doc.getPage(i),
        c = await p.getTextContent(),
        vp = p.getViewport({ scale: 1 });
      const its = c.items
        .filter((t) => t.str && t.str.trim())
        .map((t) => {
          const m = t.transform,
            v = vp.convertToViewportPoint(m[4], m[5]),
            e = vp.convertToViewportPoint(m[4] + m[0], m[5] + m[1]),
            h = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1]);
          return { s: t.str, x: v[0], y: -v[1], w: t.width, h, rot: Math.abs(e[1] - v[1]) > Math.abs(e[0] - v[0]) };
        });
      its.rules = await rulesOf(p, vp, lib).catch(() => []);
      pages.push(its);
      const g = new Map();
      its.forEach((t) => {
        const k = [...g.keys()].find((y) => Math.abs(y - t.y) < t.h * 0.45) ?? t.y;
        g.set(k, [...(g.get(k) || []), t]);
      });
      plain += [...g].sort((a, b) => b[0] - a[0]).map(([, a]) => a.sort((p, q) => p.x - q.x).map((t) => t.s).join('  ')).join('\n') + '\n';
    }
    return { rows: pdfRows(pages), text: plain, pages: doc.numPages };
  }
  /* любой файл в позиции. pdfLib даёт вызывающий */
  async function read(name, u8, pdfLib) {
    const ext = (/\.(\w+)$/.exec(name) || [])[1]?.toLowerCase() || '',
      zip = u8[0] === 0x50 && u8[1] === 0x4b,
      join = (a) => {
        const items = a.flatMap((x) => x.items);
        items.forEach((it, i) => (it.n = i + 1));
        return { items, skipped: a.flatMap((x) => x.skipped) };
      };
    if (u8[0] === 0xd0 && u8[1] === 0xcf) throw new Error('Это старый формат Office. Открой файл и сохрани как .xlsx или .docx');
    if (ext === 'pdf' || utf(u8.subarray(0, 5)) === '%PDF-') {
      const r = await pdf(u8, await pdfLib());
      if (!r.text.trim()) return { items: [], skipped: [], text: '', scan: true };
      const a = PST.fromRows(Object.assign(r.rows, { lines: true }));
      return { ...(a.items.length ? a : PST.fromText(r.text)), text: r.text };
    }
    if (zip && (ext === 'docx' || ext === 'docm')) {
      const d = await docx(u8),
        a = d.tables.map(PST.fromRows).filter((x) => x.items.length),
        text = [...d.tables.map((t) => t.map((r) => r.join(' | ')).join('\n')), d.text].join('\n');
      return { ...(a.length ? join(a) : PST.fromText(d.text)), text };
    }
    if (zip) {
      const sh = (await xlsx(u8)).filter((s) => !s.hidden),
        a = sh.map((s) => PST.fromRows(s.rows)).filter((x) => x.items.length),
        text = sh.map((s) => s.name + '\n' + s.rows.map((r) => r.join(' | ')).join('\n')).join('\n');
      return { ...(a.length ? join(a) : { items: [], skipped: [] }), text, rows: sh.flatMap((s) => s.rows) };
    }
    const s = decode(u8);
    if (ext === 'csv' || ext === 'tsv') {
      const rows = csv(s),
        a = PST.fromRows(rows);
      return { ...(a.items.length ? a : PST.fromText(s)), text: s, rows };
    }
    return { ...PST.fromText(s), text: s };
  }

  /* ── Запись xlsx ── */
  const crcT = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n >>> 0;
  });
  const crc = (b) => {
    let c = ~0;
    for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  };
  function zip(files) {
    const E = new TextEncoder(),
      P = [],
      D = [];
    let off = 0;
    for (const [n, s] of Object.entries(files)) {
      const nm = E.encode(n),
        d = typeof s === 'string' ? E.encode(s) : s,
        h = new DataView(new ArrayBuffer(30)),
        c = new DataView(new ArrayBuffer(46)),
        k = crc(d);
      h.setUint32(0, 0x04034b50, true);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      for (const [v, o] of [[h, 4], [c, 6]]) {
        v.setUint16(o, 20, true);
        v.setUint16(o + 2, 0x800, true);
        v.setUint16(o + 8, 0x21, true);
        v.setUint32(o + 10, k, true);
        v.setUint32(o + 14, d.length, true);
        v.setUint32(o + 18, d.length, true);
        v.setUint16(o + 22, nm.length, true);
      }
      c.setUint32(42, off, true);
      P.push(new Uint8Array(h.buffer), nm, d);
      D.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + d.length;
    }
    const ds = D.reduce((a, b) => a + b.length, 0),
      e = new DataView(new ArrayBuffer(22)),
      n = Object.keys(files).length;
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, n, true);
    e.setUint16(10, n, true);
    e.setUint32(12, ds, true);
    e.setUint32(16, off, true);
    const all = [...P, ...D, new Uint8Array(e.buffer)],
      out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0;
    for (const a of all) out.set(a, p), (p += a.length);
    return out;
  }
  const X = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cn = (i) => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
  /* Стиль ячейки это объект: { b, i, u, sz, c цвет, bg заливка, n формат, h left|center|right, v top|center|bottom, w перенос, t|r|bt|l линия: [толщина, цвет] } */
  function book() {
    const reg = (first = []) => {
        const L = [...first];
        return { L, id: (x) => (L.indexOf(x) < 0 ? L.push(x) - 1 : L.indexOf(x)) };
      },
      fonts = reg(['<font><sz val="10"/><color rgb="FF1B1F24"/><name val="Arial"/><family val="2"/></font>']),
      fills = reg(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']),
      borders = reg(['<border><left/><right/><top/><bottom/><diagonal/></border>']),
      nums = reg(),
      xfs = reg(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);
    const id = (s) => {
      if (!s) return 0;
      const side = (n, v) => (v ? `<${n} style="${v[0]}"><color rgb="FF${v[1]}"/></${n}>` : `<${n}/>`);
      const f = fonts.id(`<font>${s.b ? '<b/>' : ''}${s.i ? '<i/>' : ''}${s.u ? '<u/>' : ''}<sz val="${s.sz || 10}"/><color rgb="FF${s.c || '1B1F24'}"/><name val="Arial"/><family val="2"/></font>`),
        l = s.bg ? fills.id(`<fill><patternFill patternType="solid"><fgColor rgb="FF${s.bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0,
        b = borders.id(`<border>${side('left', s.l)}${side('right', s.r)}${side('top', s.t)}${side('bottom', s.bt)}<diagonal/></border>`),
        n = s.n ? 164 + nums.id(s.n) : 0;
      return xfs.id(`<xf numFmtId="${n}" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${s.h || 'general'}" vertical="${s.v || 'center'}"${s.w ? ' wrapText="1"' : ''}${s.in ? ` indent="${s.in}"` : ''}/></xf>`);
    };
    const xml = () =>
      `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${nums.L.length ? `<numFmts count="${nums.L.length}">${nums.L.map((n, i) => `<numFmt numFmtId="${164 + i}" formatCode="${X(n)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.L.length}">${fonts.L.join('')}</fonts><fills count="${fills.L.length}">${fills.L.join('')}</fills><borders count="${borders.L.length}">${borders.L.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.L.length}">${xfs.L.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Обычный" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    return { id, xml };
  }
  /* sheets: { name, rows: [[ячейка]], cols: [ширина], heights, merge, freeze, repeat: строка шапки, portrait, footer } */
  function write(sheets) {
    const B = book(),
      R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      H = '<?xml version="1.0" encoding="UTF-8"?>',
      f = {};
    f['[Content_Types].xml'] = `${H}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`;
    f['_rels/.rels'] = `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    const names = sheets.map((s, i) => (s.repeat ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${X(s.name)}'!$${s.repeat}:$${s.repeat}</definedName>` : '')).join('');
    f['xl/workbook.xml'] = `${H}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${X(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names ? `<definedNames>${names}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    f['xl/_rels/workbook.xml.rels'] = `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId99" Type="${R}/styles" Target="styles.xml"/></Relationships>`;
    sheets.forEach((s, i) => {
      const links = [],
        body = s.rows
          .map((r, y) => {
            const c = (r || [])
              .map((v, x) => {
                if (v === null || v === undefined) return '';
                const o = typeof v === 'object' ? v : { v },
                  ref = cn(x) + (y + 1),
                  st = B.id(o.s);
                if (o.url) links.push([ref, o.url]);
                if (o.f) return `<c r="${ref}" s="${st}"><f>${X(o.f)}</f><v>${o.v ?? 0}</v></c>`;
                if (typeof o.v === 'number') return `<c r="${ref}" s="${st}"><v>${o.v}</v></c>`;
                if (o.v === undefined || o.v === '') return `<c r="${ref}" s="${st}"/>`;
                return `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${X(o.v)}</t></is></c>`;
              })
              .join('');
            return `<row r="${y + 1}"${s.heights && s.heights[y] ? ` ht="${s.heights[y]}" customHeight="1"` : ''}>${c}</row>`;
          })
          .join('');
      f[`xl/worksheets/sheet${i + 1}.xml`] = `${H}<worksheet xmlns="${M}" xmlns:r="${R}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${i ? '' : ' tabSelected="1"'} workbookViewId="0">${s.freeze ? `<pane ySplit="${s.freeze}" topLeftCell="A${s.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="14"/><cols>${s.cols.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${s.merge && s.merge.length ? `<mergeCells count="${s.merge.length}">${s.merge.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}${links.length ? `<hyperlinks>${links.map(([r], k) => `<hyperlink ref="${r}" r:id="rId${k + 1}"/>`).join('')}</hyperlinks>` : ''}<pageMargins left="0.5" right="0.5" top="0.55" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${s.portrait ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="${s.one ? 1 : 0}"/><headerFooter><oddFooter>${X(`&L&8${(s.footer || '').replace(/&/g, '&&')}&R&8Страница &P из &N`)}</oddFooter></headerFooter></worksheet>`;
      if (links.length)
        f[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([, u], k) => `<Relationship Id="rId${k + 1}" Type="${R}/hyperlink" Target="${X(u)}" TargetMode="External"/>`).join('')}</Relationships>`;
    });
    f['xl/styles.xml'] = B.xml();
    return zip(f);
  }
  return { read, xlsx, docx, csv, decode, pdf, pdfRows, write, unzip, zip };
});
