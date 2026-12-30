/* PST: своя база цен и расценки на монтаж. Хранит окно или файл Excel, здесь только правила. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f(require('./pst.js'), require('./files.js'));
  else root.PSTBase = f(root.PST, root.PSTFiles);
})(typeof self !== 'undefined' ? self : this, function (P, F) {
  'use strict';
  const OWN = 'Своя цена',
    MAX = 5000;
  /* Цены пустые: у каждого свои. find: через запятую, что искать; «до 4» это сечение; берётся первая подходящая строка */
  const RATES = [
    ['Прокладка кабеля до 4 мм²', 'м', 'кабель до 4'],
    ['Прокладка кабеля до 16 мм²', 'м', 'кабель до 16'],
    ['Прокладка кабеля больше 16 мм²', 'м', 'кабель'],
    ['Прокладка гофры и труб', 'м', 'труба, гофра'],
    ['Монтаж кабель-канала и лотка', 'м', 'кабель-канал, лоток'],
    ['Монтаж щита', 'шт', 'щит'],
    ['Установка автомата', 'шт', 'автомат'],
    ['Установка АВДТ и УЗО', 'шт', 'авдт, узо'],
    ['Установка розетки или выключателя', 'шт', 'розетка, выключатель'],
    ['Установка подрозетника или коробки', 'шт', 'подрозетник, коробка'],
    ['Монтаж светильника', 'шт', 'светильник, люстра, прожектор'],
  ];
  const fresh = () => ({ v: 1, on: true, days: 30, list: [], rates: RATES.map(([name, unit, find]) => ({ name, unit, find, price: 0 })) });
  const str = (x, n = 300) => P.clean(typeof x === 'string' || typeof x === 'number' ? x : '').slice(0, n),
    pos = (x) => (typeof x === 'number' ? (x > 0 && Number.isFinite(x) ? x : 0) : Math.max(0, P.num(x) || 0));
  /* что угодно из хранилища или файла приводит к правильному виду */
  function tidy(b) {
    const d = fresh();
    if (!b || typeof b !== 'object') return d;
    return {
      v: 1,
      on: b.on !== false,
      days: Math.min(3650, Math.round(pos(b.days))) || 30,
      list: (Array.isArray(b.list) ? b.list : []).map(entry).filter((e) => e.name && e.price > 0).slice(0, MAX),
      rates: Array.isArray(b.rates) ? b.rates.map(rate) : d.rates,
    };
  }
  const entry = (e) => {
    const x = { name: str(e && e.name), unit: P.unit(str(e && e.unit, 20)) || 'шт', price: P.r2(pos(e && e.price)), seller: str(e && e.seller, 120) || OWN, date: str(e && e.date, 10), url: /^https?:\/\//i.test((e && e.url) || '') ? String(e.url).slice(0, 600) : '' };
    if (e && e.for && str(e.for) !== x.name) x.for = str(e.for);
    if (pos(e && e.min)) x.min = pos(e.min);
    if (pos(e && e.minSum)) x.minSum = pos(e.minSum);
    return x;
  };
  const rate = (r) => ({ name: str(r && r.name, 160), unit: P.unit(str(r && r.unit, 20)) || 'шт', find: str(r && r.find, 200), price: P.r2(pos(r && r.price)) });

  /* ── Даты ── */
  const day = (s) => {
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s || '');
    return m ? Date.UTC(+m[3], m[2] - 1, +m[1]) / 864e5 : null;
  };
  const old = (e, b, today) => {
    const a = day(e.date),
      t = day(today);
    return a === null ? 'в базе нет даты цены' : t !== null && t - a > b.days ? `цена от ${e.date}, старая` : '';
  };

  /* ── База цен ── */
  const key = (e) => P.norm(e.name) + '|' + e.unit + '|' + P.norm(e.seller);
  function put(b, list) {
    const at = new Map(b.list.map((e, i) => [key(e), i]));
    let n = 0;
    for (const q of list) {
      const e = entry(q);
      if (!e.name || !(e.price > 0)) continue;
      const k = key(e),
        i = at.get(k);
      if (i === undefined) at.set(k, b.list.push(e) - 1);
      else if ((day(e.date) ?? 0) < (day(b.list[i].date) ?? 0)) continue;
      else b.list[i] = { ...(b.list[i].for ? { for: b.list[i].for } : {}), ...e };
      n++;
    }
    if (b.list.length > MAX) b.list = [...b.list].sort((x, y) => (day(y.date) ?? 0) - (day(x.date) ?? 0)).slice(0, MAX);
    return n;
  }
  /* запомнить точные цены и то, что человек выбрал сам */
  function learn(b, items, today) {
    const L = [];
    for (const it of items)
      (it.offers || []).forEach((o, i) => {
        if (o.src === 'база' || !(o.price > 0) || !(o.v === 'ok' || (o.v === 'doubt' && it.hand && it.pick === i))) return;
        L.push({ name: o.title || it.full, for: it.full, unit: it.unit, price: o.price, seller: o.seller, url: o.url, date: o.date || today, min: o.min, minSum: o.minSum });
      });
    return put(b, L);
  }
  const own = (b, it, today) => (it.own > 0 ? put(b, [{ name: it.full, unit: it.unit, price: it.own, seller: OWN, date: today }]) : 0);
  /* подставить цены из базы. Старые остаются в вариантах, но сами не выбираются */
  function apply(b, items, today) {
    const memo = b.list.map((e) => [e, P.attrs(e.name), P.norm(e.name), P.norm(e.for || '')]);
    let hit = 0;
    for (const it of items) {
      const a = it.a || (it.a = P.attrs(it.full)),
        me = P.norm(it.full),
        c = [];
      for (const [e, q, n, f] of memo) {
        const same = n === me || f === me;
        if (!same && (q.kind !== a.kind || q.sec !== a.sec || q.cores !== a.cores || q.amp !== a.amp)) continue;
        const m = P.match(it, e.name, q);
        if (n !== me && (m.v === 'no' || (m.v !== 'ok' && !same))) continue;
        c.push({ seller: e.seller, title: e.name, url: e.url, date: e.date, price: e.price, unit: e.unit, min: e.min, minSum: e.minSum, src: 'база', same: n === me, stale: old(e, b, today) });
      }
      if (!c.length) continue;
      c.sort((x, y) => !!x.stale - !!y.stale || x.price - y.price);
      P.setOffers(it, c.slice(0, 8), true);
    }
    P.copper(items);
    for (const it of items) if (!(it.own > 0) && it.pick >= 0 && it.offers[it.pick].src === 'база') hit++;
    return hit;
  }
  /* база поменялась: убрать прежние цены из базы и подставить заново, выбор человека сохранить */
  function refresh(b, items, today) {
    const hand = new Map();
    for (const it of items) {
      const p = it.hand && it.pick >= 0 ? it.offers[it.pick] : null;
      if (!(it.offers || []).some((o) => o.src === 'база')) continue;
      if (p && p.src === 'база') hand.set(it, p);
      it.offers = it.offers.filter((o) => o.src !== 'база');
      it.pick = p && p.src !== 'база' ? it.offers.indexOf(p) : -1;
      if (hand.has(it)) it.hand = false;
      if (it.pick < 0) P.repick(it);
    }
    const n = b.on ? apply(b, items, today) : 0;
    for (const [it, p] of hand) {
      const i = (it.offers || []).findIndex((o) => o.src === 'база' && o.seller === p.seller && o.title === p.title);
      if (i >= 0) (it.pick = i), (it.hand = true);
    }
    return n;
  }

  /* ── Монтаж ── */
  const glue = (s) => P.norm(s).replace(/кабель\s*-?\s*канал/g, 'кабельканал'),
    toks = (s) => s.match(/[а-яa-z0-9]+(?:\.\d+)?/g) || [],
    KIND = { кабель: 'кабель', провод: 'кабель', автомат: 'автомат', авдт: 'авдт', дифавтомат: 'авдт', узо: 'узо', щит: 'щит' },
    WEAK = /^(utp|ftp|кспв|ксрв|кпс)/,
    root1 = (w) => (/^[а-я]{6,}$/.test(w) ? w.slice(0, -1) : w);
  function fits(it, find) {
    const a = it.a || P.attrs(it.full),
      text = glue(it.full),
      have = toks(a.kind && a.kind !== 'кабель' ? text.replace(/(выключател|автомат|щит)[а-я]*/g, ' ') : text);
    if (a.poles) have.push(a.poles + 'p');
    return find.split(',').some((ph) => {
      let s = glue(ph).trim();
      if (!s) return false;
      const m = /(?:^|\s)до\s+(\d+(?:\.\d+)?)/.exec(s);
      if (m) s = s.replace(m[0], ' ');
      const w = toks(s);
      if (!w.length) return false;
      if (w.some((x) => KIND[x] === 'кабель') && a.kind === 'кабель' && a.sec === undefined && !(m && WEAK.test(a.mark || ''))) return false; // сечения нет, расценку не угадать
      if (m && !(a.sec === undefined ? WEAK.test(a.mark || '') : a.sec <= +m[1])) return false;
      return w.every((x) => (KIND[x] ? a.kind === KIND[x] : have.some((h) => h.startsWith(root1(x)))));
    });
  }
  const qtyIn = (it, u) => {
    const pcs = ['шт', 'компл'];
    if (it.unit === u || (pcs.includes(it.unit) && pcs.includes(u))) return it.qty;
    if (it.unit === 'км' && u === 'м') return it.qty * 1000;
    if (it.unit === 'м' && u === 'км') return it.qty / 1000;
    return null;
  };
  /* количество из спецификации × расценка */
  function labor(items, rates) {
    const sum = rates.map(() => 0),
      miss = [];
    for (const it of items) {
      const i = rates.findIndex((r) => fits(it, r.find)),
        q = i < 0 ? null : qtyIn(it, rates[i].unit);
      if (q === null || !(rates[i].price > 0)) {
        if (it.qty > 0) miss.push({ n: it.n, name: it.full, why: i < 0 ? ((it.a || {}).kind === 'кабель' && it.a.sec === undefined ? 'в названии нет сечения' : 'нет подходящей расценки') : q === null ? `в списке «${it.unit}», а расценка за «${rates[i].unit}»` : `не указана цена: ${rates[i].name}` });
      } else sum[i] += q;
    }
    return { works: rates.map((r, i) => ({ name: r.name || 'Монтаж', unit: r.unit, qty: +sum[i].toPrecision(12), price: r.price, auto: true })).filter((w) => w.qty > 0), miss };
  }

  /* ── Excel ── */
  const HB = ['Наименование', 'Ед.', 'Цена, ₸', 'Поставщик', 'Дата', 'Ссылка', 'Мин. кол.', 'Мин. сумма, ₸', 'Для позиции'],
    HR = ['Работа', 'Ед.', 'Цена, ₸', 'Для чего'];
  function save(b) {
    const h = (L) => L.map((v) => ({ v, s: { b: 1, bg: 'F3F5F7', w: 1, bt: ['thin', 'DDE1E6'] } })),
      t = (v) => ({ v, s: { w: 1 } }),
      m = (v) => ({ v: v || '', s: { n: '#,##0.00', h: 'right' } });
    return F.write([
      { name: 'Цены', cols: [54, 8, 13, 24, 12, 40, 10, 14, 40], freeze: 1, repeat: 1, rows: [h(HB), ...b.list.map((e) => [t(e.name), t(e.unit), m(e.price), t(e.seller), t(e.date), t(e.url), m(e.min), m(e.minSum), t(e.for || '')])] },
      { name: 'Монтаж', cols: [44, 8, 13, 44], freeze: 1, repeat: 1, rows: [h(HR), ...b.rates.map((r) => [t(r.name), t(r.unit), m(r.price), t(r.find)])] },
    ]);
  }
  const col = (row, re) => row.findIndex((c) => re.test(P.norm(c)));
  /* свой файл базы или обычный прайс. Возвращает, что прочитано; в базу кладёт put() */
  function rows(sheets, seller, today) {
    const list = [];
    let rates = null;
    for (const s of sheets) {
      const R = s.rows.map((r) => r.map((c) => c ?? '')),
        i = R.findIndex((r) => col(r, /^работа$/) >= 0 && col(r, /^для чего$/) >= 0);
      if (i >= 0) {
        const h = [/^работа$/, /^ед/, /^цена/, /^для чего$/].map((q) => col(R[i], q));
        rates = R.slice(i + 1).map((r) => rate({ name: r[h[0]], unit: r[h[1]], price: r[h[2]], find: r[h[3]] })).filter((r) => r.name || r.find);
        continue;
      }
      const j = R.findIndex((r) => col(r, /^наименование$/) >= 0 && col(r, /^поставщик$/) >= 0 && col(r, /^дата$/) >= 0 && col(r, /^цена/) >= 0);
      if (j >= 0) {
        const h = [/^наименование$/, /^ед/, /^цена/, /^поставщик$/, /^дата$/, /^ссылка$/, /^мин.* кол/, /^мин.* сумм/, /^для позиции$/].map((q) => col(R[j], q));
        const dt = (x) => (typeof x === 'number' && x > 30000 && x < 80000 ? new Date((x - 25569) * 864e5).toISOString().slice(0, 10).split('-').reverse().join('.') : x);
        for (const r of R.slice(j + 1)) list.push(entry({ name: r[h[0]], unit: r[h[1]], price: r[h[2]], seller: r[h[3]], date: dt(r[h[4]]), url: r[h[5]], min: r[h[6]], minSum: r[h[7]], for: r[h[8]] }));
        continue;
      }
      for (const x of P.fromRows(R).items) if (x.old > 0) list.push(entry({ name: x.full, unit: x.unit, price: x.old, seller: x.vendor || seller, date: today }));
    }
    return { list: list.filter((e) => e.name && e.price > 0), rates };
  }
  async function open(name, u8, today) {
    const s = u8[0] === 0x50 && u8[1] === 0x4b ? (await F.xlsx(u8)).filter((x) => !x.hidden) : [{ rows: F.csv(F.decode(u8)) }];
    return rows(s, name.replace(/\.\w+$/, ''), today);
  }
  return { fresh, tidy, entry, rate, put, learn, own, apply, refresh, labor, fits, save, open, day, OWN };
});
