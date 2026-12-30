#!/usr/bin/env node
/* PST: консоль. Нужен только Node 18+.
   node pst.js read спецификация.pdf -o проект.json      разобрать файл в позиции
   node pst.js ask проект.json [--city Алматы] [--n 1,2,3] задание на поиск цен
   node pst.js prices проект.json ответ.json              принять найденные цены и проверить товары
   node pst.js price проект.json прайс.xlsx               взять цены из прайса поставщика
   node pst.js pick проект.json 3 "Поставщик"|2500        сменить поставщика или вписать свою цену
   node pst.js base проект.json база.xlsx                подставить цены из своей базы и дописать в неё новые
   node pst.js report проект.json -o закупка.xlsx [--markup 15] [--vat 16] [--work "Монтаж=30%"] [--rates база.xlsx]     для себя: цены, поставщики, сравнение
   node pst.js offer проект.json -o КП.xlsx [--data реквизиты.json]            для заказчика: без поставщиков и наценки
     имя файла с .pdf вместо .xlsx даст PDF
     поля реквизитов: company bin address phone email post boss client object number valid pay delivery note */
'use strict';
const fs = require('fs'),
  path = require('path'),
  P = require('./src/pst.js'),
  F = require('./src/files.js'),
  X = require('./src/report.js'),
  B = require('./src/base.js');
const pdfLib = async () => {
  /* рисовать не нужно, только текст: хватает пустых заглушек */
  globalThis.DOMMatrix ??= class DOMMatrix {};
  globalThis.Path2D ??= class Path2D {};
  globalThis.ImageData ??= class ImageData {};
  const w = console.warn,
    l = console.log;
  console.warn = console.log = () => {};
  try {
    const L = await import('./vendor/pdf.min.mjs');
    L.GlobalWorkerOptions.workerSrc = require('url').pathToFileURL(path.join(__dirname, 'vendor', 'pdf.worker.min.mjs')).href;
    return L;
  } finally {
    console.warn = w;
    console.log = l;
  }
};
module.exports = { P, F, X, B, pdfLib };
if (require.main !== module) return;
const [cmd, ...a] = process.argv.slice(2),
  opt = (n, d) => {
    const i = a.indexOf(n);
    return i < 0 ? d : a.splice(i, 2)[1];
  };
const day = new Date().toLocaleDateString('ru-RU'),
  js = (f) => JSON.parse(fs.readFileSync(f, 'utf8')),
  put = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const table = (S) => {
  for (const it of S.items) {
    const p = P.priceOf(it),
      o = it.own > 0 ? null : (it.offers || [])[it.pick];
    console.log(`${it.n}. ${it.full} | ${it.qty} ${it.unit} | ${P.status(it)}${p === null ? '' : ` | ${p} ₸ | ${it.own > 0 ? 'своя цена' : o.seller}`}`);
    if (p === null) for (const q of (it.offers || []).filter((x) => x.v === 'doubt').slice(0, 3)) console.log(`     ? ${q.seller}, ${q.price} ₸, ${q.title}: ${q.why.join('; ')}`);
  }
  const t = P.totals(S.items, S);
  console.log(`Закупка: ${t.buy} ₸. С ценой ${t.c['ок'] + t.c['своя']} из ${t.n}, решить самому ${t.c['реши'] + t.c['проверь']}, без цены ${t.c['нет цены']}`);
};
(async () => {
  if (cmd === 'read') {
    const out = opt('-o', 'pst.json'),
      f = a[0],
      r = await F.read(path.basename(f), new Uint8Array(fs.readFileSync(f)), pdfLib);
    if (r.scan) throw new Error('В PDF нет текста, это скан. Перепиши позиции в текст: «название количество единица» в каждой строке');
    if (!r.items.length) throw new Error('Не нашёл позиций. Нужны столбцы «Наименование» и «Кол.» или строки «название 100 м»');
    const S = { title: opt('--title', path.basename(f).replace(/\.\w+$/, '')), city: opt('--city', 'Алматы'), markup: 0, vat: 0, items: r.items, skipped: r.skipped };
    put(out, S);
    r.items.forEach((it) => console.log(`${it.n}. ${it.full} | ${it.qty} ${it.unit}${it.old ? ` | в файле ${it.old} ₸` : ''}`));
    r.skipped.forEach((s) => console.log(`НЕ ПОНЯЛ, строка ${s.row}: ${s.text} (${s.why})`));
    console.log(`Позиций ${r.items.length}. Сохранено: ${out}`);
  } else if (cmd === 'ask') {
    const n = opt('--n', ''),
      city = opt('--city', ''),
      S = js(a[0]),
      L = n ? S.items.filter((it) => n.split(',').map(Number).includes(it.n)) : S.items.filter((it) => P.priceOf(it) === null);
    console.log(L.length ? P.ask(L, { ...S, ...(city ? { city } : {}) }) : 'Цены есть у всех позиций');
  } else if (cmd === 'prices') {
    const S = js(a[0]),
      n = P.applyAnswer(S.items, fs.readFileSync(a[1], 'utf8'), { date: day, keep: true });
    put(a[0], S);
    console.log(`Цены пришли для позиций: ${n}`);
    table(S);
  } else if (cmd === 'price') {
    const S = js(a[0]),
      r = await F.read(path.basename(a[1]), new Uint8Array(fs.readFileSync(a[1])), pdfLib),
      q = P.fromPrice(S.items, r.rows || [], path.basename(a[1]).replace(/\.\w+$/, ''), day);
    put(a[0], S);
    console.log(`В прайсе строк с ценой: ${q.rows}, подошло позиций: ${q.hit}`);
    table(S);
  } else if (cmd === 'base') {
    const S = js(a[0]),
      f = a[1] || 'база.xlsx',
      b = B.fresh(),
      days = P.num(opt('--days', '')),
      had = fs.existsSync(f);
    if (days > 0) b.days = days;
    if (had) {
      const r = await B.open(path.basename(f), new Uint8Array(fs.readFileSync(f)), day);
      B.put(b, r.list);
      if (r.rates && r.rates.length) b.rates = r.rates;
    }
    const hit = B.apply(b, S.items, day),
      n0 = b.list.length;
    B.learn(b, S.items, day);
    S.items.forEach((it) => b.list.some((e) => e.seller === B.OWN && e.price === it.own && P.norm(e.name) === P.norm(it.full)) || B.own(b, it, day));
    put(a[0], S);
    if (!had || b.list.length !== n0 || S.items.some((it) => P.priceOf(it) !== null)) fs.writeFileSync(f, B.save(b));
    table(S);
    console.log(`Цены из базы: ${hit}. В базе цен: ${b.list.length}, было ${n0}. Файл: ${f}`);
  } else if (cmd === 'pick') {
    const S = js(a[0]),
      it = S.items.find((x) => x.n === +a[1]);
    if (!it) throw new Error('Нет позиции ' + a[1]);
    const v = P.num(a[2]);
    if (v > 0) it.own = v;
    else {
      const i = (it.offers || []).findIndex((o) => o.seller.toLowerCase() === String(a[2]).toLowerCase() && o.price !== null);
      if (i < 0) throw new Error(`У позиции ${it.n} нет поставщика «${a[2]}». Есть: ${(it.offers || []).map((o) => o.seller).join(', ') || 'никого'}`);
      it.pick = i;
      it.own = 0;
      it.hand = true;
    }
    put(a[0], S);
    table(S);
  } else if (cmd === 'report' || cmd === 'offer') {
    const out = opt('-o', cmd === 'offer' ? 'КП.xlsx' : 'закупка.xlsx'),
      data = opt('--data', ''),
      mk = P.num(opt('--markup', '')),
      vat = P.num(opt('--vat', '')),
      S = js(a[0]);
    if (mk !== null) S.markup = mk;
    if (vat !== null) S.vat = vat;
    const wk = opt('--work', ''); // «Монтаж=150000; Пусконаладка=10%»
    if (wk)
      S.works = wk.split(';').map((x) => {
        const [n, v = ''] = x.split('='),
          p = P.num(v.replace('%', ''));
        if (!(p > 0)) throw new Error('Работа пишется так: --work "Монтаж=150000" или --work "Монтаж=30%"');
        return { name: n.trim(), unit: v.includes('%') ? '%' : 'усл.', qty: 1, price: p };
      });
    const rf = opt('--rates', '');
    if (rf) {
      const r = (await B.open(path.basename(rf), new Uint8Array(fs.readFileSync(rf)), day)).rates;
      if (!r || !r.some((x) => x.price > 0)) throw new Error('В файле нет расценок с ценой. Нужен лист «Монтаж» со столбцами «Работа», «Ед.», «Цена», «Для чего»');
      const l = B.labor(S.items, r);
      S.works = [...l.works, ...(S.works || []).filter((w) => !w.auto)];
      l.miss.forEach((m) => console.log(`РАБОТА НЕ ПОСЧИТАНА: ${m.n}. ${m.name}: ${m.why}`));
    }
    if (data) S.co = { ...S.co, ...js(data) };
    put(a[0], S);
    fs.writeFileSync(out, X[cmd === 'offer' ? 'offer' : 'purchase'](S.items, { ...S, date: day, pdf: /\.pdf$/i.test(out) }));
    table(S);
    console.log('Сохранено:', out);
  } else if (cmd === 'show') table(js(a[0]));
  else console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].split('\n').slice(1).join('\n'));
})().catch((e) => {
  console.error('ОШИБКА:', e.code === 'ENOENT' ? `нет файла ${e.path}` : e.message);
  process.exit(3);
});
