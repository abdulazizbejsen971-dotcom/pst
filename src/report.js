/* PST: два документа, Excel или PDF (o.pdf). offer() уходит заказчику, purchase() остаётся у себя. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f(require('./pst.js'), require('./files.js'), require('./pdf.js'));
  else root.PSTReport = f(root.PST, root.PSTFiles, root.PSTPdf);
})(typeof self !== 'undefined' ? self : this, function (P, F, D) {
  'use strict';
  const INK = '1B1F24',
    DIM = '6B7480',
    HAIR = ['thin', 'DDE1E6'],
    RULE = ['medium', INK],
    HEAD = 'F3F5F7',
    WARN = 'FFF6E0',
    BLUE = '0000FF',
    SUM = '#,##0.00',
    QTY = '#,##0.###',
    PCT = '0.0%';
  const out = (sheets, o, title) => (o.pdf ? D.write(sheets, { title }) : F.write(sheets));
  const cell = (v, s) => ({ v, s }),
    row = (n, s) => Array.from({ length: n }, () => ({ v: '', s })),
    lines = (t, w) => String(t || '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / w)), 0),
    ht = (n) => Math.max(19, n * 13 + 6);
  const th = (v, h = 'left', x = 0) => cell(v, { in: x, b: 1, sz: 9, c: DIM, bg: HEAD, h, w: 1, t: RULE, bt: HAIR });
  const sections = (items) => {
    const L = [];
    for (const it of items) {
      const k = it.sec || '';
      if (!L.length || L[L.length - 1].name !== k) L.push({ name: k, items: [] });
      L[L.length - 1].items.push(it);
    }
    return L;
  };

  /* Коммерческое предложение, А4 книжная. Наценки и поставщиков в файле нет */
  function offer(items, o = {}) {
    const c = o.co || {},
      mk = 1 + (o.markup || 0) / 100,
      t = P.totals(items, o),
      R = [],
      H = [],
      merge = [],
      put = (r, h) => {
        R.push(r);
        H[R.length - 1] = h;
        return R.length;
      },
      two = (l, r, h) => {
        const n = put([l, null, null, r], h);
        merge.push(`A${n}:C${n}`, `D${n}:F${n}`);
      };
    const left = [c.bin && `БИН ${c.bin}`, c.address, [c.phone, c.email].filter(Boolean).join(', ')].filter(Boolean),
      right = [[c.number && `№ ${c.number}`, o.date && `от ${o.date}`].filter(Boolean).join(' '), c.valid && `Действует ${c.valid}`].filter(Boolean);
    two(cell(c.company || '', { b: 1, sz: 15 }), cell('Коммерческое предложение', { b: 1, sz: 13, h: 'right' }), 26);
    for (let i = 0; i < Math.max(left.length, right.length, 1); i++) two(cell(left[i] || '', { sz: 9, c: DIM }), cell(right[i] || '', { sz: 9, c: DIM, h: 'right' }), 15);
    put(row(6, { bt: RULE }), 8);
    put([], 12);
    const who = [['Заказчик', c.client], ['Объект', c.object || o.title]].filter((x) => x[1]);
    if (who.length) {
      const pair = (f, h) => {
        const n = put([f(who[0]), null, who[1] ? f(who[1]) : null], h);
        merge.push(`A${n}:B${n}`, `C${n}:F${n}`);
      };
      pair((x) => cell(x[0], { sz: 9, c: DIM }), 15);
      pair((x) => cell(x[1], { b: 1, w: 1, v: 'top' }), Math.max(...who.map((x) => lines(x[1], 48))) * 13 + 5);
    }
    put([], 10);
    const head = put([th('№', 'center'), th('Наименование'), th('Ед.', 'center'), th('Кол.', 'right'), th('Цена, ₸', 'right'), th('Сумма, ₸', 'right')], 24),
      G = sections(items),
      many = G.filter((g) => g.name).length > 1,
      first = head + 1;
    const td = { bt: HAIR };
    for (const g of G) {
      if (g.name) {
        const n = put([cell(g.name, { b: 1, bt: HAIR, v: 'bottom' }), ...row(5, { bt: HAIR })], 27);
        merge.push(`A${n}:F${n}`);
      }
      const a = R.length + 1;
      let sub = 0;
      for (const it of g.items) {
        const p = P.priceOf(it),
          q = p === null ? null : P.r2(p * mk),
          n = R.length + 1;
        if (q !== null) sub = P.r2(sub + P.r2(q * it.qty));
        put(
          [cell(it.n, { ...td, c: DIM, h: 'center' }), cell(it.full, { ...td, w: 1 }), cell(it.unit, { ...td, h: 'center' }), cell(it.qty, { ...td, h: 'right', n: QTY }), q === null ? cell('по запросу', { ...td, h: 'right', c: DIM }) : cell(q, { ...td, h: 'right', n: SUM }), q === null ? cell('', td) : { f: `ROUND(D${n}*E${n},2)`, v: P.r2(q * it.qty), s: { ...td, h: 'right', n: SUM } }],
          ht(lines(it.full, 54)),
        );
      }
      if (many && g.name) {
        const s = { b: 1, h: 'right', bt: HAIR };
        const n = put([cell('Итого по разделу', { ...s, c: DIM, b: 0 }), ...row(4, s), { f: `SUBTOTAL(9,F${a}:F${R.length})`, v: sub, s: { ...s, n: SUM } }], 21);
        merge.push(`A${n}:E${n}`);
      }
    }
    const last = R.length,
      W = P.works(o, t.sell);
    if (W.length) {
      merge.push(`A${put([cell('Работы', { b: 1, bt: HAIR, v: 'bottom' }), ...row(5, { bt: HAIR })], 27)}:F${R.length}`);
      W.forEach((w, i) => {
        const n = R.length + 1,
          s = { ...td, h: 'right', n: SUM };
        put([cell(items.length + i + 1, { ...td, c: DIM, h: 'center' }), cell(w.name, { ...td, w: 1 }), cell(w.unit, { ...td, h: 'center' }), cell(w.qty, { ...td, h: 'right', n: QTY }), w.pct ? { f: `ROUND(SUBTOTAL(9,F${first}:F${last})*${w.pct}/100,2)`, v: w.price, s } : cell(w.price, s), { f: `ROUND(D${n}*E${n},2)`, v: w.sum, s }], ht(lines(w.name, 54)));
      });
    }
    const wEnd = R.length;
    put([], 10);
    const tot = (label, f, v, s = {}, rate) => {
      const n = put([null, null, null, cell(label, { h: 'left', ...s }), rate === undefined ? cell('', s) : cell(rate, { ...s, h: 'right', n: PCT, c: DIM }), { f, v, s: { h: 'right', n: SUM, ...s } }], s.sz ? 28 : 20);
      return n;
    };
    const big = { b: 1, sz: 12, t: RULE };
    const mat = `SUBTOTAL(9,F${first}:F${last})`;
    let net = [mat, t.sell];
    if (W.length) {
      const a = tot('Материалы', mat, t.sell),
        b = tot('Работы', `SUBTOTAL(9,F${last + 2}:F${wEnd})`, t.work);
      net = [`F${a}+F${b}`, t.net];
    }
    if (o.vat) {
      const a = tot('Сумма', ...net),
        b = tot('НДС', `ROUND(F${a}*E${a + 1},2)`, t.vat, {}, o.vat / 100);
      const n = tot('Итого с НДС', `F${a}+F${b}`, t.all, big);
      merge.push(`D${n}:E${n}`);
    } else {
      const n = tot('Итого', ...net, big);
      merge.push(`D${n}:E${n}`);
    }
    const no = t.c['реши'] + t.c['нет цены'],
      terms = [no ? `Цены на позиции с пометкой «по запросу» уточняются, в итог они не вошли. Таких позиций: ${no}.` : '', c.pay && `Оплата: ${c.pay}.`, c.delivery && `Поставка: ${c.delivery}.`, c.note].filter(Boolean).map((x) => x.replace(/\.\.$/, '.'));
    if (terms.length) {
      put([], 12);
      merge.push(`A${put([cell('Условия', { b: 1 })], 20)}:F${R.length}`);
      for (const x of terms) {
        const n = put([cell(x, { w: 1, v: 'top' })], lines(x, 96) * 13 + 4);
        merge.push(`A${n}:F${n}`);
      }
    }
    put([], 26);
    const n = put([cell(c.post || 'Руководитель', {}), null, ...row(2, { bt: ['thin', INK] }), cell(c.boss || '', { in: 1 })], 20);
    merge.push(`A${n}:B${n}`, `C${n}:D${n}`, `E${n}:F${n}`);
    return out([{ name: 'КП', tail: wEnd, rows: R, heights: H, merge, cols: [6, 50, 8, 11, 15, 17], repeat: head, portrait: 1, one: R.reduce((a, _, i) => a + (H[i] || 14), 0) < 1050, footer: [c.company, c.number && `КП № ${c.number}`].filter(Boolean).join(', ') }], o, ['Коммерческое предложение', c.number && `№ ${c.number}`].filter(Boolean).join(' '));
  }

  /* Закупка: для себя */
  function purchase(items, o = {}) {
    const t = P.totals(items, o),
      IN = o.pdf ? INK : BLUE,
      inp = { c: IN, bg: 'FFFFFF', h: 'right', n: PCT, bt: HAIR, t: HAIR, l: HAIR, r: HAIR };
    const sub = `Составлено ${o.date || ''}${o.city ? ', ' + o.city : ''}`.replace(/ $/, '') + '. Дата каждой цены в таблице. Перед оплатой подтверди у продавца цену, НДС и наличие.';
    const top = (title, n) => [[cell(title, { b: 1, sz: 15 })], [cell(sub, { sz: 9, c: DIM })], row(n, { bt: RULE }), []],
      hs = () => [26, 16, 8, 10];
    /* лист 1 */
    const A = [...top(o.title || 'Закупка', 12)],
      ha = hs(),
      ma = [],
      lab = (v) => cell(v, { sz: 9, c: DIM }),
      big = { b: 1, sz: 12, h: 'left', n: SUM },
      bigI = { ...big, in: 1 };
    A.push([null, lab('Закупка, ₸'), null, null, lab('Наценка'), lab('НДС'), cell('Заказчику без НДС, ₸', { sz: 9, c: DIM, h: 'left', in: 1 }), lab('Заказчику с НДС, ₸'), null, lab('Разница, ₸')]);
    ha.push(15);
    const q = A.length + 1; // строка итогов
    A.push([]);
    ha.push(22, 12);
    A.push([]);
    const head = A.length + 1;
    A.push([th('№', 'center'), th('Наименование'), th('Ед.', 'center'), th('Кол.', 'right'), th('Цена, ₸', 'right'), th('Сумма, ₸', 'right'), th('Поставщик', 'left', 1), th('Сайт'), th('Дата', 'center'), th('Цена заказчику, ₸', 'right'), th('Сумма заказчику, ₸', 'right'), th('Что проверить', 'left', 1)]);
    ha.push(30);
    const mk = 1 + (o.markup || 0) / 100,
      first = head + 1;
    let sec = '';
    for (const it of items) {
      if (it.sec && it.sec !== sec) {
        A.push([cell((sec = it.sec), { b: 1, bt: HAIR, v: 'bottom' }), ...row(11, { bt: HAIR })]);
        ha.push(25);
        ma.push(`A${A.length}:L${A.length}`);
      }
      const p = P.priceOf(it),
        f = it.own > 0 ? null : (it.offers || [])[it.pick],
        st = P.status(it),
        n = A.length + 1,
        need = st === 'реши' || st === 'нет цены',
        why = st === 'реши' ? 'Точного совпадения нет. Похожие цены на листе «Все предложения».' : st === 'нет цены' ? 'Цена не найдена.' : f ? f.why.join('; ') : '',
        d = { bt: HAIR, ...(need ? { bg: WARN } : {}) },
        m = (x) => ({ ...d, h: 'right', n: SUM, ...x });
      A.push([
        cell(it.n, { ...d, c: DIM, h: 'center' }),
        cell(it.full, { ...d, w: 1 }),
        cell(it.unit, { ...d, h: 'center' }),
        cell(it.qty, { ...d, h: 'right', n: QTY, c: IN }),
        p === null ? cell('', d) : cell(p, m({ c: IN })),
        p === null ? cell('', d) : { f: `ROUND(D${n}*E${n},2)`, v: P.r2(p * it.qty), s: m() },
        cell(it.own > 0 ? 'Своя цена' : f ? f.seller : '', { ...d, w: 1, in: 1, h: 'left' }),
        f && f.url ? { v: P.host(f.url), url: f.url, s: { ...d, u: 1, c: '1F4FD8' } } : cell('', d),
        cell(f ? f.date : '', { ...d, h: 'center' }),
        p === null ? cell('', d) : { f: `ROUND(E${n}*(1+$E$${q}),2)`, v: P.r2(p * mk), s: m() },
        p === null ? cell('', d) : { f: `ROUND(D${n}*J${n},2)`, v: P.r2(P.r2(p * mk) * it.qty), s: m() },
        cell(why, { ...d, w: 1, sz: 9, in: 1, h: 'left' }),
      ]);
      ha.push(ht(Math.max(lines(it.full, 50), lines(why, 34), lines(f ? f.seller : '', 20))));
    }
    const e = A.length,
      z = { b: 1, t: RULE };
    A.push([cell('', z), cell('Итого', z), ...row(3, z), { f: `SUM(F${first}:F${e})`, v: t.buy, s: { ...z, h: 'right', n: SUM } }, ...row(4, z), { f: `SUM(K${first}:K${e})`, v: t.sell, s: { ...z, h: 'right', n: SUM } }, cell('', z)]);
    ha.push(24);
    const W = P.works(o, t.sell),
      w0 = A.length + 1,
      wl = w0 + W.length;
    let net = `K${e + 1}`;
    if (W.length) {
      const d = { bt: HAIR };
      for (const w of W) {
        const n = A.length + 1,
          m = { ...d, h: 'right', n: SUM };
        A.push([cell('', d), cell(w.name, { ...d, w: 1 }), cell(w.unit, { ...d, h: 'center' }), cell(w.qty, { ...d, h: 'right', n: QTY, c: IN }), ...row(5, d), w.pct ? { f: `ROUND(K${e + 1}*${w.pct}/100,2)`, v: w.price, s: m } : cell(w.price, { ...m, c: IN }), { f: `ROUND(D${n}*J${n},2)`, v: w.sum, s: m }, cell(w.pct ? `Работы, ${String(w.pct).replace('.', ',')}% от материалов` : 'Работы', { ...d, w: 1, sz: 9, in: 1, h: 'left' })]);
        ha.push(ht(lines(w.name, 50)));
      }
      A.push([cell('', z), cell('Материалы и работы', z), ...row(8, z), { f: `SUM(K${e + 1}:K${wl - 1})`, v: t.net, s: { ...z, h: 'right', n: SUM } }, cell('', z)]);
      ha.push(24);
      net = `K${wl}`;
    }
    A[q - 1] = [null, { f: `F${e + 1}`, v: t.buy, s: big }, null, null, cell((o.markup || 0) / 100, inp), cell((o.vat || 0) / 100, inp), { f: net, v: t.net, s: bigI }, { f: `ROUND(G${q}*(1+F${q}),2)`, v: t.all, s: big }, null, { f: `G${q}-B${q}`, v: P.r2(t.net - t.buy), s: big }];
    const no = t.c['реши'] + t.c['нет цены'];
    A.push([], o.pdf ? [] : [null, cell('Синим отмечены числа, которые можно менять. Остальное посчитает Excel.', { sz: 9, c: DIM })]);
    ha.push(8, o.pdf ? 1 : 15);
    if (no) A.push([null, cell(`Без цены позиций: ${no}. Они отмечены цветом и в итог не вошли.`, { sz: 9, c: DIM })]);
    /* лист 2: сравнение */
    const C = [...top('Сравнение цен', 10)],
      hc = hs(),
      hC = C.length + 1;
    C.push([th('№', 'center'), th('Наименование'), th('Кол.', 'right'), ...[1, 2, 3].flatMap((i) => [th(`Поставщик ${i}`, 'left', 1), th('Цена, ₸', 'right')]), th('Разброс', 'right')]);
    hc.push(24);
    for (const it of items) {
      const L = (it.offers || []).filter((x) => x.v !== 'no' && x.price).slice(0, 3),
        n = C.length + 1,
        d = { bt: HAIR };
      C.push([
        cell(it.n, { ...d, c: DIM, h: 'center' }),
        cell(it.full, { ...d, w: 1 }),
        cell(it.qty, { ...d, h: 'right', n: QTY }),
        ...[0, 1, 2].flatMap((i) => {
          const x = L[i],
            s = { ...d, ...(x && x.v === 'doubt' ? { c: '8A5A00' } : {}), ...(x && it.offers[it.pick] === x && !(it.own > 0) ? { b: 1 } : {}) };
          return x ? [x.url ? { v: x.seller, url: x.url, s: { ...s, w: 1, in: 1, h: 'left' } } : cell(x.seller, { ...s, w: 1, in: 1, h: 'left' }), cell(x.price, { ...s, h: 'right', n: SUM })] : [cell('', d), cell('', d)];
        }),
        L.length > 1 ? { f: `MAX(E${n},G${n},I${n})/MIN(E${n},G${n},I${n})-1`, v: Math.max(...L.map((x) => x.price)) / Math.min(...L.map((x) => x.price)) - 1, s: { ...d, h: 'right', n: '0%' } } : cell('', d),
      ]);
      hc.push(ht(Math.max(lines(it.full, 50), ...L.map((x) => lines(x.seller, 20)))));
    }
    C.push([], [null, cell('Жирным отмечен выбранный поставщик. Коричневым отмечены цены, которые надо проверить.', { sz: 9, c: DIM })]);
    /* лист 3: всё найденное */
    const D = [...top('Все предложения', 8)],
      hd = hs(),
      hD = D.length + 1;
    D.push([th('№', 'center'), th('Нужно'), th('Поставщик'), th('Название у продавца'), th('Цена за ед., ₸', 'right'), th('Подходит', 'center'), th('Причина', 'left', 1), th('Сайт')]);
    hd.push(24);
    for (const it of items)
      for (const x of it.offers || []) {
        const d = { bt: HAIR, ...(x.v === 'no' ? { c: DIM } : {}) },
          why = x.why.join('; ');
        D.push([cell(it.n, { ...d, h: 'center' }), cell(it.full, { ...d, w: 1 }), cell(x.seller, { ...d, w: 1 }), cell(x.title, { ...d, w: 1 }), x.price === null ? cell('', d) : cell(x.price, { ...d, h: 'right', n: SUM }), cell({ ok: 'да', doubt: 'проверить', no: 'нет' }[x.v], { ...d, h: 'center' }), cell(why, { ...d, w: 1, in: 1, h: 'left' }), x.url ? { v: P.host(x.url), url: x.url, s: { ...d, u: 1, c: '1F4FD8' } } : cell('', d)]);
        hd.push(ht(Math.max(lines(it.full, 38), lines(x.title, 44), lines(why, 38), lines(x.seller, 20))));
      }
    const ft = o.title || '';
    return out([
      { name: 'Закупка', rows: A, heights: ha, merge: ma, cols: [5, 46, 7, 10, 13, 15, 25, 21, 12, 16, 17, 40], pcols: [4, 34, 5, 8, 11, 13, 20, 18, 11, 12, 14, 22], tail: e, freeze: head, repeat: head, footer: ft },
      { name: 'Сравнение цен', rows: C, heights: hc, cols: [5, 46, 10, 22, 13, 22, 13, 22, 13, 11], pcols: [4, 36, 8, 18, 11, 18, 11, 18, 11, 10], freeze: hC, repeat: hC, footer: ft },
      { name: 'Все предложения', rows: D, heights: hd, cols: [5, 40, 22, 46, 15, 13, 40, 22], pcols: [4, 32, 18, 36, 11, 11, 28, 18], freeze: hD, repeat: hD, footer: ft },
    ], o, o.title || 'Закупка');
  }
  return { offer, purchase };
});
