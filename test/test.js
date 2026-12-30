/* node test/test.js */
'use strict';
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  { execFileSync } = require('child_process'),
  { P, F, X, B, pdfLib } = require('../pst.js');
let ok = 0,
  bad = 0;
const T = async (n, f) => {
  try {
    await f();
    ok++;
  } catch (e) {
    bad++;
    console.log('✗', n + ':', e.message);
  }
};
const eq = (a, b) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} вместо ${JSON.stringify(b)}`);
};
const file = (f) => F.read(f, new Uint8Array(fs.readFileSync(path.join(__dirname, 'files', f))), pdfLib);
const QTY = [1, 1, 3, 4, 9, 118, 187.5, 20, 25, 14, 1200, 12];
(async () => {
  for (const [a, b, w] of require('./pairs.js')) await T(`«${a}» и «${b}»`, () => eq(P.match({ full: a }, b).v, w));
  for (const f of ['spec.xlsx', 'spec.docx', 'k1251.csv', 'spec.pdf'])
    await T('файл ' + f, async () => {
      const r = await file(f);
      eq(r.items.map((x) => x.qty), QTY);
      eq(r.items.map((x) => x.unit).join(' '), 'шт шт шт шт шт м м м м шт м шт');
      eq([r.items[6].a.sec, r.items[7].a.cores, r.items[3].a.amp, r.items[3].a.poles], [2.5, 5, 16, 1]); // «То же»
      eq(r.items[8].sec, '2. Кабели и провода');
    });
  await T('КП с ценами', async () => eq((await file('kp.xlsx')).items.map((x) => [x.qty, x.old]), [[100, 1250.5], [5, 950]]));
  await T('строки текстом', () =>
    eq(P.fromText('Кабель ВВГнг 3х2,5 100 м\nТруба ПВХ 20 100 м\nГофра 20 мм, 1 200 м\nКабель 5х4 - 12,5 м\nЩит IP41 1 шт\nТруба d20: 3 000 м\nАвтомат 1P, C16, 6 кА 4 шт\nГвозди 5 кг').items.map((x) => [x.name, x.qty]), [['Кабель ВВГнг 3х2,5', 100], ['Труба ПВХ 20', 100], ['Гофра 20 мм', 1200], ['Кабель 5х4', 12.5], ['Щит IP41', 1], ['Труба d20', 3000], ['Автомат 1P, C16, 6 кА', 4], ['Гвозди', 5]]));
  await T('числа', () => eq(['1 250,50 ₸', '1.250.000,5', '12,500', '3,5', '10 000 тг', 'по запросу', ''].map(P.num), [1250.5, 1250000.5, 12500, 3.5, 10000, null, null]));
  await T('цена за бухту и километр', () => {
    const it = P.fromText('Кабель ВВГнг(А)-LS 3х2,5 100 м').items[0],
      o = (x) => P.offer(it, { seller: 'А', title: 'Кабель ВВГнг(А)-LS 3х2,5', ...x });
    eq([o({ price: 70000, unit: 'бухта', pack: 100 }).price, o({ price: 700000, unit: 'км' }).price], [700, 700]);
    eq(o({ price: 70000, unit: 'бухта' }).v, 'doubt');
    eq(o({ price: 90, unit: 'м', currency: 'RUB' }).v, 'no');
    eq(o({ price: 0, unit: 'м' }), null);
  });
  await T('ссылка не из поиска под вопросом', () => {
    const items = P.fromText('Кабель ВВГнг(А)-LS 3х2,5 100 м').items,
      a = JSON.stringify({ items: [{ n: 1, offers: [{ seller: 'А', title: 'Кабель ВВГнг(А)-LS 3х2,5', price: 700, unit: 'м', url: 'https://fake.kz/1' }] }] });
    P.applyAnswer(items, a, { sources: [{ url: 'https://real.kz/' }] });
    eq([items[0].offers[0].v, items[0].pick], ['doubt', -1]);
  });
  await T('итог, поставщик, своя цена', () => {
    const items = P.fromText('Кабель ВВГнг(А)-LS 3х2,5 100 м\nАвтомат 1P C16 6кА 3 шт').items;
    P.applyAnswer(items, `текст {не то} {"items":[{"n":1,"offers":[{"seller":"А","title":"Кабель ВВГнг(А)-LS 3х2,5","price":700.35,"unit":"м"},{"seller":"Б","title":"Кабель ВВГнг(А)-LS 3х2,5","price":800,"unit":"м"}]}]}`);
    eq(P.totals(items).buy, 70035);
    items[0].pick = 1;
    items[1].own = 1500.5;
    eq(P.totals(items, { markup: 10, vat: 16 }), { buy: 84501.5, sell: 92951.65, work: 0, net: 92951.65, vat: 14872.26, all: 107823.91, c: { ок: 1, своя: 1, проверь: 0, реши: 0, 'нет цены': 0 }, n: 2 });
    eq((() => { try { P.readAnswer('нет ничего'); } catch (e) { return e.message; } })(), 'В ответе нет цен в нужном виде');
  });
  await T('прайс поставщика', () => {
    const items = P.fromText('Кабель ВВГнг(А)-LS 3х2,5 100 м\nТруба медная 15 мм 5 м').items;
    eq(P.fromPrice(items, [['Наименование', 'Ед.', 'Цена'], ['ВВГнг(А)-LS 3х2,5', 'м', '690'], ['ВВГнг(А)-LS 3х1,5', 'м', '400']], 'Прайс'), { rows: 2, hit: 1 });
    eq(P.priceOf(items[0]), 690);
  });
  await T('отчёт читается обратно, опасный текст безвреден', async () => {
    const items = P.fromText('Кабель <b>&"ВВГнг(А)-LS 3х2,5 100 м').items;
    items[0].own = 700;
    const o = { title: '=1+1 <x>', markup: 10, vat: 16, co: { company: 'ТОО <А>' } },
      s = await F.xlsx(X.purchase(items, o)),
      k = await F.xlsx(X.offer(items, o)),
      line = (a) => a.rows.find((r) => r[0] === 1).slice(0, 6);
    eq(s.map((x) => x.name), ['Закупка', 'Сравнение цен', 'Все предложения']);
    eq(line(s[0]), [1, 'Кабель <b>&"ВВГнг(А)-LS 3х2,5', 'м', 100, 700, 70000]);
    eq(k.length, 1);
    eq(line(k[0]), [1, 'Кабель <b>&"ВВГнг(А)-LS 3х2,5', 'м', 100, 770, 77000]);
    eq(k[0].rows.find((r) => r[3] === 'Итого с НДС')[5], 89320);
  });
  await T('в КП нет поставщиков, наценки и ссылок', async () => {
    const items = P.fromText(fs.readFileSync(path.join(__dirname, '..', 'examples', 'spec.txt'), 'utf8')).items;
    P.applyAnswer(items, fs.readFileSync(path.join(__dirname, '..', 'examples', 'offers-2026-12-30.json'), 'utf8'));
    const raw = new TextDecoder().decode(X.offer(items, { markup: 17, vat: 16 }));
    for (const w of ['<hyperlink', '.kz', 'аценк', '0.17', '17%', ...P.sellers(items).map((q) => q.seller)]) if (raw.includes(w)) throw new Error('в КП попало: ' + w);
    if (!new TextDecoder().decode(X.purchase(items, { markup: 17 })).includes('Energy Project')) throw new Error('в закупке нет поставщика');
  });
  await T('PDF: те же числа, знаки ₸ и №, без поставщиков в КП', async () => {
    const items = P.fromText(fs.readFileSync(path.join(__dirname, '..', 'examples', 'spec.txt'), 'utf8')).items;
    P.applyAnswer(items, fs.readFileSync(path.join(__dirname, '..', 'examples', 'offers-2026-12-30.json'), 'utf8'));
    const o = { title: 'Проба', markup: 15, vat: 16, pdf: 1, co: { company: 'ТОО «Қазақ (Ә)»', number: '1' } },
      text = async (u8) => {
        const d = await (await pdfLib()).getDocument({ data: u8, verbosity: 0 }).promise;
        let t = '';
        for (let i = 1; i <= d.numPages; i++) t += (await (await d.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ') + '\n';
        return t.replace(/\u00a0/g, ' ');
      },
      k = await text(X.offer(items, o)),
      z = await text(X.purchase(items, o));
    for (const w of ['843 677,63', 'Цена, ₸', '№ 1', 'ТОО «Қазақ (Ә)»', 'по запросу']) if (!k.includes(w)) throw new Error('нет в КП: ' + w);
    for (const w of ['аценк', '15%', ...P.sellers(items).map((q) => q.seller)]) if (k.includes(w)) throw new Error('в КП попало: ' + w);
    for (const w of ['632 442,00', 'Energy Project', 'Все предложения']) if (!z.includes(w)) throw new Error('нет в закупке: ' + w);
    const big = Array.from({ length: 300 }, (_, i) => ({ ...items[0], n: i + 1 }));
    if (!(await text(X.offer(big, o))).includes('300')) throw new Error('большой список обрезан');
  });
  await T('округление половины тиына вверх', () => eq([1.005, 1.075, 8.345, 100.115 * 3, 70.35 * 1.15, -1.005, 0].map(P.r2), [1.01, 1.08, 8.35, 300.35, 80.9, -1.01, 0]));
  await T('монтаж и НДС: сумма, процент, Excel', async () => {
    const items = P.fromText('Кабель ВВГнг(А)-LS 3х2,5 100 м').items;
    items[0].own = 1000;
    const o = { markup: 10, vat: 16, works: [{ name: 'Прокладка', unit: 'м', qty: 100, price: 500 }, { name: 'Пусконаладка', unit: '%', qty: 1, price: 30 }, { name: 'Пустая', unit: 'усл.', qty: 1, price: 0 }] },
      t = P.totals(items, o);
    eq([t.buy, t.sell, t.work, t.net, t.vat, t.all], [100000, 110000, 83000, 193000, 30880, 223880]);
    const k = (await F.xlsx(X.offer(items, o)))[0].rows,
      z = (await F.xlsx(X.purchase(items, o)))[0].rows,
      v = (n) => k.find((r) => r[3] === n)[5];
    eq([v('Материалы'), v('Работы'), v('Сумма'), v('НДС'), v('Итого с НДС')], [110000, 83000, 193000, 30880, 223880]);
    if (k.some((r) => r.includes('Пустая'))) throw new Error('работа без цены попала в КП');
    eq(z.find((r) => r[1] === 'Материалы и работы')[10], 193000);
  });
  const real = () => {
    const items = P.fromText(fs.readFileSync(path.join(__dirname, '..', 'examples', 'spec.txt'), 'utf8')).items;
    P.applyAnswer(items, fs.readFileSync(path.join(__dirname, '..', 'examples', 'offers-2026-12-30.json'), 'utf8'), { date: '30.12.2026' });
    return items;
  };
  const bare = () => real().map((it) => ({ ...it, offers: [], pick: -1 }));
  await T('база: новый список получает те же цены, старые сами не выбираются', () => {
    const a = real(),
      b = B.fresh(),
      c = bare(),
      d = bare();
    eq(B.learn(b, a, '30.12.2026'), b.list.length);
    eq(B.learn(b, c, '31.12.2026'), 0);
    B.apply(b, c, '29.01.2027');
    eq(c.map(P.priceOf), a.map(P.priceOf));
    eq(B.apply(b, d, '30.01.2027'), 0);
    eq(P.totals(d).buy, 0);
    if (!d[0].offers[0].why.some((w) => w.includes('30.12.2026, старая'))) throw new Error('старая цена не помечена');
    eq(B.learn(b, c, '29.01.2027'), 0); // цена из базы не становится свежей сама
  });
  await T('база: своя цена, похожий товар, свежая вместо старой', () => {
    const b = B.fresh(),
      it = (t) => P.fromText(t).items,
      x = it('Кабель ВВГнг(А)-LS 3х2,5 100 м');
    x[0].own = 510;
    B.own(b, x[0], '01.12.2026');
    const y = it('Кабель ВВГнг(А)-LS 3х2,5 40 м\nКабель ВВГнг(А)-FRLS 3х2,5 40 м\nКабель ВВГнг(А)-LS 3х1,5 40 м');
    eq(B.apply(b, y, '05.12.2026'), 1);
    eq(y.map(P.priceOf), [510, null, null]);
    B.put(b, [{ name: 'Кабель ВВГнг(А)-LS 3х2,5', unit: 'м', price: 400, seller: 'А', date: '01.10.2026' }]);
    B.put(b, [{ name: 'Кабель ВВГнг(А)-LS 3х2,5', unit: 'м', price: 480, seller: 'А', date: '04.12.2026' }]);
    B.put(b, [{ name: 'Кабель ВВГнг(А)-LS 3х2,5', unit: 'м', price: 300, seller: 'А', date: '01.09.2026' }]);
    eq(b.list.map((e) => e.price), [510, 480]);
    B.refresh(b, y, '05.12.2026');
    eq(P.priceOf(y[0]), 480);
    P.setOffers(y[0], [{ seller: 'А', title: 'Кабель ВВГнг(А)-LS 3х2,5', price: 530, unit: 'м' }], true);
    eq(y[0].offers.map((o) => [o.seller, o.price]), [['Своя цена', 510], ['А', 530]]);
  });
  await T('база: выбор человека не сбивается, наименьший заказ помнится', () => {
    const b = B.fresh(),
      n = 'Автомат 1P C16 6 кА',
      it = P.fromText(n + ' 4 шт').items;
    B.put(b, [{ name: n, unit: 'шт', price: 900, seller: 'А', date: '01.12.2026' }, { name: n, unit: 'шт', price: 1000, seller: 'Б', date: '01.12.2026' }, { name: n, unit: 'шт', price: 500, seller: 'В', date: '01.12.2026', min: 10 }]);
    B.apply(b, it, '02.12.2026');
    eq(P.priceOf(it[0]), 900);
    it[0].pick = it[0].offers.findIndex((o) => o.seller === 'Б');
    it[0].hand = true;
    b.list[1].price = 1100;
    B.refresh(b, it, '02.12.2026');
    eq(P.priceOf(it[0]), 1100);
    b.list.splice(1, 1);
    B.refresh(b, it, '02.12.2026');
    eq(P.priceOf(it[0]), 900);
    b.on = false;
    B.refresh(b, it, '02.12.2026');
    eq([it[0].offers.length, P.priceOf(it[0])], [0, null]);
  });
  await T('монтаж по расценкам: каждый товар к своей работе', () => {
    const r = B.fresh().rates;
    r.forEach((x, i) => (x.price = i + 1));
    const of = (t) => {
      const l = B.labor(P.fromText(t).items, r);
      return l.works.length ? [l.works[0].price, l.works[0].qty] : l.miss[0].why;
    };
    eq(of('Кабель ВВГнг(А)-LS 3х4 10 м'), [1, 10]);
    eq(of('Кабель ВВГнг(А)-LS 5х6 0,2 км'), [2, 200]);
    eq(of('Кабель ВВГнг(А)-LS 5х25 10 м'), [3, 10]);
    eq(of('Кабель ВВГнг 10 м'), 'в названии нет сечения');
    eq(of('Кабель-канал 40х25 10 м'), [5, 10]);
    eq(of('Щит распределительный навесной 12 модулей IP41 1 шт'), [6, 1]);
    eq(of('Выключатель автоматический 1P C16 6 кА 4 шт'), [7, 4]);
    eq(of('Автомат дифференциальный (АВДТ) 1P+N, C16, 30 мА 2 шт'), [8, 2]);
    eq(of('Выключатель одноклавишный белый 3 шт'), [9, 3]);
    eq(of('Подрозетник 68х45 мм 5 шт'), [10, 5]);
    eq(of('Наконечник кабельный ТМЛ 16 10 шт'), 'нет подходящей расценки');
    eq(of('Труба ПВХ 20 1 уп'), 'в списке «уп», а расценка за «м»');
    r.unshift({ name: 'Трёхполюсный', unit: 'шт', price: 99, find: 'автомат 3P' });
    eq(of('Автомат 3P C25 2 шт'), [99, 2]);
    eq(of('Автомат 1P C25 2 шт'), [7, 2]);
    r[0].price = 0;
    eq(of('Автомат 3P C25 2 шт'), 'не указана цена: Трёхполюсный');
  });
  await T('база в Excel туда и обратно, обычный прайс, мусор в хранилище', async () => {
    const b = B.fresh();
    B.learn(b, real(), '30.12.2026');
    B.put(b, [{ name: '=1+1 <x> & "y"', unit: 'м', price: 1.05, seller: 'А', date: '01.01.2027', min: 5, minSum: 1000 }]);
    b.rates[0].price = 450.5;
    const o = await B.open('база.xlsx', B.save(b), '01.01.2027');
    eq(o.list, b.list);
    eq(o.rates, b.rates);
    const c = await B.open('Склад.csv', new TextEncoder().encode('Наименование;Ед.;Цена\nКабель ВВГнг(А)-LS 3х2,5;м;500'), '01.01.2027');
    eq(c.list, [{ name: 'Кабель ВВГнг(А)-LS 3х2,5', unit: 'м', price: 500, seller: 'Склад', date: '01.01.2027', url: '' }]);
    for (const x of [null, 5, [], { list: 7, rates: [null, 3], days: -1 }, { list: [null, { name: 'а' }, { price: 5 }, { name: 'б', price: '12,5', url: 'javascript:alert(1)' }] }]) B.tidy(x);
    eq(B.tidy({ list: [{ name: 'б', price: '12,5', url: 'javascript:1' }] }).list[0], { name: 'б', unit: 'шт', price: 12.5, seller: 'Своя цена', date: '', url: '' });
  });
  await T('испорченные файлы дают понятную ошибку', async () => {
    const b = fs.readFileSync(path.join(__dirname, 'files', 'spec.xlsx'));
    let n = 0;
    for (let i = 0; i < 120; i++) {
      const c = new Uint8Array(b);
      for (let k = 0; k < 6; k++) c[(i * 7919 + k * 104729) % c.length] ^= 1 + ((i * 31 + k) % 255);
      try {
        await F.read('a.xlsx', c, pdfLib);
      } catch (e) {
        if (!e.message) n++;
      }
    }
    eq(n, 0);
  });
  await T('консоль от файла до отчёта', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pst')),
      R = (...a) => execFileSync(process.execPath, [path.join(__dirname, '..', 'pst.js'), ...a], { cwd: d }).toString(),
      ex = (f) => path.join(__dirname, '..', 'examples', f);
    if (!R('read', ex('spec.txt'), '-o', 'p.json').includes('Позиций 20')) throw new Error('read');
    if (!R('prices', 'p.json', ex('offers-2026-12-30.json')).includes('Закупка: 632442 ₸. С ценой 13 из 20')) throw new Error('prices');
    if (!R('pick', 'p.json', '8', 'Volt Way').includes('Закупка: 653012 ₸')) throw new Error('pick');
    if (!R('pick', 'p.json', '20', '95').includes('С ценой 14 из 20')) throw new Error('own');
    R('report', 'p.json', '-o', 'r.xlsx', '--markup', '15');
    fs.writeFileSync(path.join(d, 'c.json'), JSON.stringify({ company: 'ТОО Проба', number: '7' }));
    R('base', 'p.json', 'b.xlsx');
    if (!(await F.xlsx(new Uint8Array(fs.readFileSync(path.join(d, 'b.xlsx'))))).some((x) => x.name === 'Монтаж')) throw new Error('нет листа расценок');
    R('offer', 'p.json', '-o', 'k.xlsx', '--data', 'c.json');
    eq((await F.xlsx(new Uint8Array(fs.readFileSync(path.join(d, 'k.xlsx')))))[0].rows[0][0], 'ТОО Проба');
    eq((await F.xlsx(new Uint8Array(fs.readFileSync(path.join(d, 'r.xlsx'))))).length, 3);
  });
  console.log(`Тестов прошло ${ok}, упало ${bad}`);
  process.exit(bad ? 1 : 0);
})();
