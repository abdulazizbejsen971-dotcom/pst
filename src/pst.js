/* PST: разбор позиций, сличение товаров, выбор поставщика, итоги. Без сети и без зависимостей. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f();
  else root.PST = f();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const version = '1.4.0';
  /* ── Текст ── */
  const clean = (s) => String(s ?? '').replace(/[\u00a0\u2007\u202f\s]+/g, ' ').trim();
  const LOOK = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
  /* norm: строчные, ё как е, 3×2,5 / 3х2.5 / 3*2,5 как 3x2.5 */
  const norm = (s) =>
    clean(s)
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[«»"“”„']/g, ' ')
      .replace(/(\d),(?=\d)/g, '$1.')
      .replace(/(\d)\s*[×хx*]\s*(?=\d)/g, '$1x')
      .replace(/[–—−]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  const cyr = (s) => s.replace(/[abcehkmoptxy]/g, (c) => LOOK[c]);
  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    let s = clean(v).replace(/[₸$€₽]|тенге|тнг|тг\.?|kzt|руб\.?/gi, '').replace(/\s/g, '');
    if (!s) return null;
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^\d{1,3}(\.\d{3}){2,}(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  };
  const UNITS = [
    ['м', /^(м|m|п\.?\s?м\.?|пог\.?\s?м\.?|м\.?\s?п\.?|метр(ов|а)?|mtr|м\.)$/i, 1],
    ['км', /^(км|km)\.?$/i, 1],
    ['шт', /^(шт|штук[аи]?|pcs|ea|ед|шт\.)\.?$/i, 1],
    ['компл', /^(к-?т|компл(ект)?(ов|а)?|set)\.?$/i, 1],
    ['уп', /^(уп|упак(овка|овок)?|пачка|пач|кор(обка)?)\.?$/i, 1],
    ['бухта', /^(бухт[аы]?|рул(он)?|барабан)\.?$/i, 1],
    ['кг', /^(кг|kg)\.?$/i, 1],
    ['т', /^(т|тн|тонн[аы]?)\.?$/i, 1],
    ['м²', /^(м2|м²|кв\.?\s?м\.?|m2)\.?$/i, 1],
    ['м³', /^(м3|м³|куб\.?\s?м?\.?)\.?$/i, 1],
    ['л', /^(л|литр(ов|а)?)\.?$/i, 1],
  ];
  const unit = (s) => {
    const t = clean(s).replace(/^[₸/\s]+/, '');
    if (!t) return '';
    for (const [n, re] of UNITS) if (re.test(t)) return n;
    return t.toLowerCase().replace(/\.$/, '');
  };

  /* ── Признаки товара ── */
  const L = '(?<![а-яa-z0-9])',
    R = '(?![а-яa-z0-9])';
  const BRANDS = 'iek|ekf|abb|schneider|legrand|chint|tdm|dkc|дкс|eaton|siemens|hager|hyundai|andeli|кэаз|contactor|контактор|armat|karat|generica|resi9|easy9|acti9|domovoy|amparo|ostec|wago|philips|gauss|navigator|werkel|makel|viko|systeme'.split('|');
  const FAMILY = { schneider: 'schneider', resi9: 'schneider', easy9: 'schneider', acti9: 'schneider', domovoy: 'schneider', systeme: 'schneider', iek: 'iek', armat: 'iek', karat: 'iek', generica: 'iek', dkc: 'dkc', дкс: 'dkc' };
  const CAB = '(аввгз?|ввгз?|а?вбшвз?|а?вббшвз?|ппгз?|кввгз?|квббшв|nym|нум|пвс|пугв|пугвв|пугнп|пунп|пув|пв-?[13]|шввп|сип-?\\d?|кгтп|кг|кспв|ксрв|кпсэ?|utp|ftp|f/utp|u/utp)';
  function attrs(text) {
    const s = norm(text),
      c = cyr(s),
      a = {};
    let m;
    const brand = BRANDS.filter((b) => new RegExp(L + b + R).test(s) || (b === 'schneider' && /(^|\W)se r9f|r9f\d/.test(s))).map((b) => FAMILY[b] || b);
    if (brand.length) a.brand = brand[0];
    /* кабель: марка, исполнение, жилы × сечение */
    const cm = new RegExp(L + cyr(CAB) + '(?=[^а-я]|нг|п|$)').exec(c) || new RegExp(L + '(nym|utp|ftp)').exec(s);
    const dims = [...s.matchAll(/(?<![\d.])(\d{1,2})x(\d+(?:\.\d+)?)(?:x(\d+(?:\.\d+)?))?(?!\d)/g)];
    if (cm && !/наконечник|зажим|муфта|сальник|гильза|стяжк|скоба/.test(s)) {
      a.kind = 'кабель';
      const tail = c.slice(cm.index, cm.index + 34),
        lat = s.slice(cm.index, cm.index + 34);
      a.mark = cm[1].replace('вббшв', 'вбшв').replace(/^нум$|^nум$/, 'nym').replace('-', '').replace('пв3', 'пугв').replace('пв1', 'пув'); // ПВ-3 это старое имя ПуГВ
      a.ng = /нг/.test(tail);
      a.fire = /fr-?\s?(ls|hf)/.test(lat) ? 'fr' + (/hf/.test(lat) ? 'hf' : 'ls') : /hf/.test(lat) ? 'hf' : /ls-?ltx|ltx/.test(lat) ? 'ltx' : /ls/.test(lat) ? 'ls' : '';
      a.flat = /ввгз?-?п(?![а-я])|l?[ls]s?-п(?![а-я])|нг-?п(?![а-я])|-пнг|нг\(а\)-?п(?![а-я])|плоск/.test(c);
      const d = dims.find((q) => +q[1] <= 61 && +q[2] <= 400 && +q[2] >= 0.2);
      if (d) {
        a.cores = d[3] ? `${+d[1]}x${+d[2]}` : +d[1];
        a.sec = +(d[3] || d[2]);
        const pl = /^\s*\+\s*(\d)x(\d+(?:\.\d+)?)/.exec(s.slice(d.index + d[0].length));
        if (pl) a.plus = +pl[1] + 'x' + +pl[2];
      }
      return a;
    }
    const isBox = new RegExp(L + '(щит|щиток|щрн|щрв|щру|щурн|щурв|бокс|кмпн|щмп|шкаф|корпус)').test(s) && !/связи|телеком|сервер|пожарн|\d+u(?![a-z])|коллектор|шкаф управл|для одежд/.test(s) && !(/корпус/.test(s) && !/модул|щит|бокс|щр/.test(s));
    const dif = /выключател\S* с узо|защит\S* от сверхток|авдт|дифавтомат|диф(ференциальн\S*|\.)?\s*(ток\S* )?автомат|автомат\S*\s*(выключател\S*\s*)?диф|rcbo|(^|\W)ад-?1[24]|дпн|dpn/.test(s) || (/дифференциальн/.test(s) && /автомат/.test(s));
    const uzo = !dif && (new RegExp(L + 'узо' + R).test(s) || /вд1-?63|устройство защитного отключения|выключател\S* дифференциальн|дифференциальн\S* выключател/.test(s));
    const mcb = !dif && !uzo && (/автомат(ич|\s|$|\.)|автомат\./.test(s) || /(^|\W)(ва|ba)\s?-?\s?(47|57|88|63)/.test(s) || /armat/.test(s) || /mva\d|r9f1|ez9f3|(^|\W)nxb/.test(s)) && !/розетк|ввод резерв|авр|защиты двигател|топочн|нагрузки/.test(s);
    if (isBox && !mcb) {
      a.kind = 'щит';
      m = /(\d{1,3})\s*-?\s*(?:модул|мод(?![а-я]))/.exec(s) || /щру?[нв]-?п?-?\s?(\d{1,3})/.exec(s) || /кмпн\s*\d?\/?(\d{1,2})/.exec(s);
      if (m) a.mod = +m[1];
      m = /ip\s?-?(\d{2})/.exec(s);
      if (m) a.ip = +m[1];
      if (/навесн|накладн|щрн|щурн/.test(s)) a.mount = 'навесной';
      else if (/встраив|встроен|щрв|щурв|скрыт/.test(s)) a.mount = 'встроенный';
      return a;
    }
    if (dif || uzo || mcb) {
      a.kind = dif ? 'авдт' : uzo ? 'узо' : 'автомат';
      m = /([1-4])\s*[pрп]?\s*\+\s*[nн](?![а-яa-z]*[а-яa-z]{2})/.exec(s);
      if (m) a.poles = +m[1] + 1;
      else if ((m = /(?<![\d.])([1-4])\s*-?\s*[pрп](?![а-яa-z0-9])/.exec(s) || /(?<![\d.])([1-4])\s*-?\s*(?:пол|ф(?![а-я]))/.exec(s) || /(?:полюс\S*|полюсов)[:\s]+([1-4])(?!\d)/.exec(s))) a.poles = +m[1];
      else if ((m = /(одно|двух|трех|четырех)полюсн/.exec(s))) a.poles = { одно: 1, двух: 2, трех: 3, четырех: 4 }[m[1]];
      else if (/однофазн/.test(s) && dif) a.poles = 2;
      if (dif || uzo) {
        m = /(?<![\d.])(\d{2,3})\s*[мm][аa](?![а-яa-z])/.exec(s) || /0\.(\d{2,3})\s*[аa](?![а-яa-z])/.exec(s);
        if (m) a.ma = m[0].startsWith('0.') ? Math.round(+('0.' + m[1]) * 1000) : +m[1];
        m = /тип\s*[:\-]?\s*(ас|ac|а|a|s)(?![а-яa-z0-9])/.exec(s) || /\d\s*[мm][аa]\s*[\/,;-]\s*(ас|ac|а|a)(?![а-яa-z0-9])/.exec(s) || /(?<![а-яa-z0-9])(ас|ac)(?![а-яa-z0-9])/.exec(s);
        if (m) a.wave = /^(ас|ac)$/.test(m[1]) ? 'AC' : m[1] === 's' ? 'S' : 'A';
      }
      m = /(\d+(?:\.\d+)?)\s*[кk][аa](?![а-яa-z])/.exec(s) || /(4500|6000|10000)\s*[аa]?(?![\d.])/.exec(s);
      if (m) a.ka = +m[1] > 100 ? +m[1] / 1000 : +m[1];
      const t = s.replace(/(4500|6000|10000)\s*[аa]?(?![\d.])/g, ' ').replace(/\d+(?:\.\d+)?\s*[кkмm][аa](?![а-яa-z])/g, ' ').replace(/0\.\d+\s*[аa](?![а-яa-z])/g, ' ');
      if (!uzo) {
        m = /(?<![а-яa-z0-9])([bcdвс])\s?-?\s?(\d{1,3})(?![\d.])\s*[аa]?(?![а-яa-z0-9])/.exec(t);
        if (m && +m[2] <= 125) {
          a.curve = { b: 'B', в: 'B', c: 'C', с: 'C', d: 'D' }[m[1]];
          a.amp = +m[2];
        } else if ((m = /(?:х-?ка|хар(?:-ка|актеристика)?\.?|тип|кривая)\s*[:(]?\s*([bcdвс])(?![а-яa-z0-9])/.exec(t) || /(?<![а-яa-z0-9])\(?([bcdвс])\)?(?![а-яa-z0-9])/.exec(t))) a.curve = { b: 'B', в: 'B', c: 'C', с: 'C', d: 'D' }[m[1]];
      }
      if (!a.amp && (m = /(?<![\d.x-])(\d{1,3}(?:\.\d)?)\s*(?:[аa](?![а-яa-z0-9])|ампер)/.exec(t))) a.amp = +m[1];
      return a;
    }
    /* прочее: слова и все размеры */
    a.kind = '';
    a.nums = numbers(s);
    a.words = words(s.replace(/(?<![а-я])для\s+[а-я]+(?:\s*[,и]\s*[а-я]+)?/g, ' ')); // «коронка для подрозетников» это не подрозетник
    a.put = /переносн|кабельн/.test(s) ? 'переносной' : /скрыт|встраив|встроен|внутрен|утопл/.test(s) ? 'скрытый' : /открыт|накладн|настенн|наружн/.test(s) ? 'накладной' : '';
    a.earth = /без заземл|б\/з(?![а-я])/.test(s) ? 'без заземления' : /заземл|с\/з(?![а-я])|2p\s*\+\s*(pe|e|т)/.test(s) ? 'с заземлением' : '';
    m = /ip\s?-?(\d{2})/.exec(s);
    if (m) a.ip = +m[1];
    return a;
  }
  /* размеры и коды прочих товаров */
  function numbers(s) {
    const o = new Set();
    for (const m of s.matchAll(/(?<![а-яa-z\d.])(\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)*)/g)) o.add(m[1]);
    for (const m of s.matchAll(/(?:ip|dn|ду|d|ø|м|m|pn)\s?-?(\d+(?:\.\d+)?)/g)) o.add(m[1]);
    return [...o];
  }
  const STOP = new Set('для под над при без или его она они это тип марка сечение размер длина ширина высота цвет белый черный шт штук упак гост ту наш вес кг мм см комплект комплекте состав сторон купить цена алматы казахстан'.split(' '));
  const stem = (w) => (w.length > 5 ? w.slice(0, Math.max(4, w.length - 3)) : w);
  const words = (s) => [...new Set((s.match(/[а-яa-z]{3,}/g) || []).filter((w) => !STOP.has(w)).map(stem))];

  /* сличение: то же самое, сомнительно или другое */
  function match(item, title, ready) {
    const a = item.a || attrs(item.full || item.name),
      b = ready || attrs(title),
      why = [];
    let no = false;
    const bad = (t) => {
        no = true;
        why.push(t);
      },
      q = (t) => why.push('? ' + t);
    const same = (k, t, fmt = (x) => x) => {
      if (a[k] === undefined) return;
      if (b[k] === undefined) q(`${t}: в предложении не указано`);
      else if (a[k] !== b[k]) bad(`${t}: нужно ${fmt(a[k])}, предлагают ${fmt(b[k])}`);
    };
    if (a.kind && a.kind !== b.kind) bad(b.kind ? `другой товар: ${b.kind}` : `не похоже на товар «${a.kind}»`);
    else if (a.kind === 'кабель') {
      same('mark', 'марка', (x) => x.toUpperCase());
      const F = { '': 'обычный', ls: 'LS', frls: 'FRLS', hf: 'HF', frhf: 'FRHF', ltx: 'LSLTx' };
      if (a.fire !== b.fire) bad(`исполнение: нужно ${F[a.fire]}, предлагают ${F[b.fire]}`);
      if (a.ng && !b.ng) bad('нужен «нг», предлагают обычный');
      if (!a.ng && b.ng) q('предлагают «нг», в задании обычный');
      same('cores', 'число жил');
      same('sec', 'сечение', (x) => String(x).replace('.', ',') + ' мм²');
      if ((a.plus || '') !== (b.plus || '')) bad('другая добавочная жила');
      if (!a.flat && b.flat) q('кабель плоский');
      if (/(^|\s)ту(\s|$|\d)/.test(norm(title)) && !/гост/.test(norm(title))) q('кабель по ТУ, сечение может быть занижено');
    } else if (a.kind === 'щит') {
      if (a.mod && b.mod && b.mod < a.mod) bad(`мест ${b.mod}, а нужно ${a.mod}`);
      else if (a.mod && b.mod && b.mod > a.mod) (b.mod > a.mod * 1.5 ? bad : q)(`мест больше: ${b.mod} вместо ${a.mod}`);
      else if (a.mod && !b.mod) q('число модулей в предложении не указано');
      if (a.ip && b.ip && b.ip < a.ip) bad(`защита IP${b.ip}, а нужно IP${a.ip}`);
      else if (a.ip && !b.ip) q('IP в предложении не указано');
      if (a.mount && b.mount && a.mount !== b.mount) bad(`нужен ${a.mount}, предлагают ${b.mount}`);
    } else if (a.kind) {
      same('poles', 'полюса');
      same('amp', 'ток', (x) => x + ' А');
      same('curve', 'характеристика');
      same('ma', 'ток утечки', (x) => x + ' мА');
      if (a.wave && b.wave && a.wave === 'A' && b.wave === 'AC') bad('нужен тип A, предлагают AC');
      else if (a.wave && !b.wave) q('тип A или AC не указан');
      if (a.ka && b.ka && b.ka < a.ka) bad(`отключает ${String(b.ka).replace('.', ',')} кА, а нужно ${String(a.ka).replace('.', ',')}`);
      else if (a.ka && !b.ka) q('кА в предложении не указано');
    } else {
      const bw = new Set(b.words || words(norm(title))),
        bn = new Set(b.nums || numbers(norm(title))),
        hit = a.words.filter((w) => bw.has(w)).length,
        share = a.words.length ? hit / a.words.length : 0,
        miss = a.nums.filter((n) => !bn.has(n));
      const head = a.words[0];
      if (b.kind) bad(`другой товар: ${b.kind}`);
      else if (head && !bw.has(head) && ![...bw].some((w) => w.startsWith(head.slice(0, 5)))) bad('другой товар');
      else if (a.put && b.put && a.put !== b.put) bad(`нужен ${a.put}, предлагают ${b.put}`);
      else if (a.earth && b.earth && a.earth !== b.earth) bad(`нужно ${a.earth}, предлагают ${b.earth}`);
      else if (a.ip && b.ip && b.ip < a.ip) bad(`защита IP${b.ip}, а нужно IP${a.ip}`);
      else if (share < 0.34) bad('название не совпадает');
      else {
        if (share < 0.67) q('название совпало частично');
        if (miss.length) q(`нет в названии: ${miss.slice(0, 4).join(', ').replace(/\./g, ',')}`);
      }
    }
    /* в самом задании чего-то не хватает: уверенно сказать «то же» нельзя */
    const NEED = { кабель: ['cores', 'sec'], автомат: ['poles', 'amp', 'curve'], авдт: ['poles', 'amp', 'curve', 'ma'], узо: ['poles', 'amp', 'ma'], щит: ['mod'] },
      NM = { cores: 'число жил', sec: 'сечение', poles: 'полюса', amp: 'ток', curve: 'характеристика', ma: 'ток утечки', mod: 'число модулей' };
    if (!no && a.kind && a.kind === b.kind) {
      const m = NEED[a.kind].filter((k) => a[k] === undefined);
      if (m.length) q('в задании не указано: ' + m.map((k) => NM[k]).join(', '));
    }
    if (!no && a.brand && b.brand !== a.brand) q(b.brand ? `другой производитель: ${b.brand.toUpperCase()}` : 'производитель не указан');
    return { v: no ? 'no' : why.length ? 'doubt' : 'ok', why: why.map((w) => w.replace(/^\? /, '')).filter((w, i) => !no || !why[i].startsWith('? ')) };
  }

  /* ── Таблица в позиции ── */
  const HEAD = [
    ['name', /наименован|^название|номенклатур|^товар|^материал|^описание|атауы/],
    ['qty', /^кол(-|ич|\.|во|$| )|количеств|саны/],
    ['unit', /^ед(\.|ин|\s|$)|изм/],
    ['sum', /сумма|^стоимость|всего/],
    ['price', /цена|^прайс|багасы/],
    ['type', /тип|марка|обозначен|артикул|^код|модель/],
    ['vendor', /завод|производител|изготовител|поставщик|бренд/],
    ['pos', /^(№|n|no|поз|п\/п|#)/],
    ['note', /примечан/],
    ['mass', /масса/],
  ];
  const headOf = (row) => {
    const h = {};
    row.forEach((c, i) => {
      const t = norm(c);
      if (!t || t.length > 70) return;
      for (const [k, re] of HEAD)
        if (h[k] === undefined && re.test(t)) {
          h[k] = i;
          break;
        }
    });
    return h.name !== undefined && (h.qty !== undefined || h.price !== undefined) ? h : null;
  };
  const TOTAL = /^(итого|всего|в том числе|ндс|сумма|total|жиыны|наценк|скидк)/;
  const SAME = /^(то же|тоже|та же|тот же)(?![а-я])[,\s]*/i;
  function finish(items) {
    let prev = null;
    items.forEach((it, i) => {
      it.n = i + 1;
      it.full = clean([it.name, it.type].filter(Boolean).join(' '));
      if (SAME.test(it.name) && prev) {
        const rest = it.name.replace(SAME, ''),
          b = attrs(rest),
          p = prev.a;
        let base = prev.full;
        if (p.kind === 'кабель' && b.kind !== 'кабель') base = base.replace(/\d{1,2}\s*[×хx*]\s*\d+(?:[.,]\d+)?/i, '').replace(/\s+,/g, ',');
        else if (p.kind) {
          if (b.poles || /(?<![а-яa-z0-9])[1-4]\s*[pрп](?![а-яa-z])/i.test(rest)) base = base.replace(/,?\s*(?<![а-яa-z0-9])[1-4]\s*[PРП](\s*\+\s*N)?(?![а-яa-z0-9])/gi, '');
          if (/(?<![а-яa-z0-9])[bcdвс]\s?\d|\d\s*[аa](?![а-яa-z])/i.test(rest)) base = base.replace(/,?\s*(?<![а-яa-z0-9])[BCDВС]\s?\d{1,3}(\s*[АA])?(?![а-яa-z0-9])/g, '');
        }
        it.name = clean(`${base} ${rest}`);
        it.full = clean([it.name, it.type].filter(Boolean).join(' '));
        it.a = attrs(it.full);
        it.same = true;
      } else it.a = attrs(it.full);
      prev = it;
    });
    return items;
  }
  /* rows: массив строк таблицы. Находит шапку, разделы, пропускает итоги */
  function fromRows(rows) {
    const out = [],
      skipped = [];
    let h = null,
      sec = '',
      last = null;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r].map((c) => (typeof c === 'number' ? c : clean(c)));
      if (!row.some((c) => c !== '')) {
        last = null;
        continue;
      }
      const q = headOf(row);
      if (q) {
        h = q;
        /* шапка в две строки */
        const nx = rows[r + 1];
        if (nx && !headOf(nx.map(clean)) && !nx.some((c) => num(c) !== null))
          nx.forEach((c, i) => {
            const t = norm(c);
            for (const [k, re] of HEAD) if (t && h[k] === undefined && re.test(t) && !Object.values(h).includes(i)) h[k] = i;
          });
        last = null;
        continue;
      }
      if (!h) continue;
      const g = (k) => (h[k] === undefined ? '' : (row[h[k]] ?? ''));
      const name = clean(g('name')),
        qty = num(g('qty')),
        filled = row.filter((c) => c !== '');
      if (filled.length > 3 && filled.every((c, i) => num(c) === i + 1 || num(c) === num(filled[0]) + i)) continue; // строка номеров граф
      const any = clean(filled.find((c) => typeof c === 'string' && /[а-яa-z]{3}/i.test(c)) || '');
      if (TOTAL.test(norm(name || any))) {
        last = null;
        continue;
      }
      if (!name && qty === null) {
        if (any && filled.length === 1) sec = any;
        continue;
      }
      if (qty === null && !(h.qty === undefined && num(g('price')) !== null)) {
        const cont = last && !clean(g('unit')) && !clean(g('pos')) && (rows.lines || /^[а-яa-z(,;]/.test(name)) && !rows.lines;
        if (cont) last.name = clean(last.name + ' ' + name);
        else if (!clean(g('unit')) && num(g('price')) === null) {
          sec = name.replace(/:$/, '');
          last = null;
        } else skipped.push({ row: r + 1, text: name, why: 'не понял количество' });
        continue;
      }
      if (!name) {
        skipped.push({ row: r + 1, text: filled.join(' | '), why: 'нет названия' });
        continue;
      }
      last = {
        pos: clean(g('pos')),
        name,
        type: clean(g('type')).replace(/^[-–—]$/, ''),
        unit: unit(g('unit')) || 'шт',
        qty: qty ?? 1,
        note: clean(g('note')),
        sec,
        old: num(g('price')),
        vendor: clean(g('vendor')),
      };
      out.push(last);
    }
    return { items: finish(out), skipped, head: !!h };
  }
  /* просто текст: «Кабель ВВГнг 3х2,5 100 м» */
  function fromText(text) {
    const ls = String(text).split(/\r?\n/);
    const tab = ls.filter((l) => (l.match(/\t|;/g) || []).length >= 2);
    if (tab.length > 1) {
      const d = tab.filter((l) => l.includes('\t')).length >= tab.length / 2 ? '\t' : ';',
        r = fromRows(ls.map((l) => l.split(d)));
      if (r.items.length) return r;
    }
    const out = [],
      skipped = [];
    let sec = '';
    const U = 'п\\.?\\s?м|пог\\.?\\s?м|метр\\S*|км|кг|м²|м2|м³|м3|м|шт\\S*|компл\\S*|к-т|уп\\S*|бухт\\S*|рул\\S*|тн|т|л';
    ls.forEach((l, i) => {
      const t = clean(l).replace(/^\s*(\d{1,3}[.)]\s+|[-•*–—]\s+)/, '');
      if (!t || TOTAL.test(norm(t))) return;
/* «1 200 м» с пробелом внутри числа берём только после тире, двоеточия или запятой: иначе «ПВХ 20 100 м» станет 20100 */
      const m =
        new RegExp(`^(.*[а-яa-z)0-9"»])(?:\\s*[;:=|–—]\\s*|\\s+-\\s*|,\\s+)(\\d{1,3}(?:\\s\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?)\\s*(${U})\\.?$`, 'i').exec(t) ||
        new RegExp(`^(.*[а-яa-z)0-9"»,.])\\s+(\\d+(?:[.,]\\d+)?)\\s*(${U})\\.?$`, 'i').exec(t);
      if (m) out.push({ pos: '', name: clean(m[1]).replace(/[,.;]$/, ''), type: '', unit: unit(m[3]), qty: num(m[2]), note: '', sec, old: null, vendor: '' });
      else if (/:$/.test(t) || !/\d/.test(t)) sec = t.replace(/:$/, '');
      else skipped.push({ row: i + 1, text: t, why: 'не нашёл количество' });
    });
    return { items: finish(out), skipped, head: true };
  }

  /* ── Цены ── */
  /* приводит предложение к единице позиции */
  function offer(item, o) {
    const x = {
      seller: clean(o.seller) || (host(o.url) || 'поставщик'),
      title: clean(o.title),
      url: /^https?:\/\//i.test(o.url || '') ? o.url : '',
      date: clean(o.date),
      city: clean(o.city),
      price0: num(o.price),
      unit0: unit(o.unit),
      pack: num(o.pack) || 1,
      min: num(o.min) || 0,
      minSum: num(o.minSum) || 0,
      from: !!o.from,
      stock: o.stock === false ? false : o.stock === true ? true : null,
      vat: o.vat === true || o.vat === false ? o.vat : null,
      src: o.src || 'поиск',
      ...(o.stale ? { stale: o.stale } : {}),
      ...(o.same ? { same: true } : {}),
    };
    const w = [];
    if (x.price0 === null || x.price0 <= 0) return null;
    if (o.currency && !/^(kzt|₸|тг|тенге|тнг)$/i.test(clean(o.currency))) return { ...x, price: null, v: 'no', why: [`цена в ${clean(o.currency)}, не в тенге`] };
    let p = x.price0 / x.pack,
      u = x.unit0;
    if (u === 'км' && item.unit === 'м') p /= 1000;
    else if (u === 'м' && item.unit === 'км') p *= 1000;
    else if (u === 'т' && item.unit === 'кг') p /= 1000;
    else if (u === 'бухта' || u === 'уп') {
      if (x.pack <= 1 && u !== item.unit) w.push(`цена за «${u}», сколько там «${item.unit}», не указано`);
    } else if (u && u !== item.unit && !(['шт', 'компл'].includes(u) && ['шт', 'компл'].includes(item.unit)) && !(x.pack > 1)) w.push(`цена за «${u}», а нужно за «${item.unit}»`);
    else if (!u) w.push(`не указано, за что цена: за «${item.unit}»?`);
    x.price = Math.round(p * 100) / 100;
    const m = x.same && norm(x.title) === norm(item.full) ? { v: 'ok', why: [] } : match(item, x.title || '');
    if (m.v !== 'no') {
      if (x.from) w.push('цена «от», точная у продавца');
      if (x.min && x.min > item.qty) w.push(`продают от ${x.min} ${item.unit}, а нужно ${item.qty}`);
      if (x.minSum && x.minSum > x.price * item.qty) w.push(`у продавца заказ от ${x.minSum.toLocaleString('ru-RU')} ₸`);
      if (x.stock === false) w.push('нет в наличии');
      if (x.stale) w.push(x.stale);
      if (o.seen === false) w.push('ссылку поиск не подтвердил, открой и проверь');
    }
    x.v = m.v === 'no' ? 'no' : m.v === 'doubt' || w.length ? 'doubt' : 'ok';
    x.why = m.v === 'no' ? m.why : [...m.why, ...w];
    return x;
  }
  const host = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };
  /* цены, которые сильно выбиваются из ряда */
  function outliers(of) {
    const good = of.filter((o) => o.v !== 'no' && o.price).map((o) => o.price).sort((a, b) => a - b);
    if (good.length < 3) return of;
    const md = good.length % 2 ? good[(good.length - 1) / 2] : (good[good.length / 2 - 1] + good[good.length / 2]) / 2;
    for (const o of of)
      if (o.v !== 'no' && !o.why.some((w) => /дешевле других|дороже других/.test(w))) {
        if (o.price < md * 0.5) (o.v = 'doubt'), o.why.push('сильно дешевле других, проверь');
        else if (o.price > md * 2.5) (o.v = 'doubt'), o.why.push('сильно дороже других');
      }
    return of;
  }
  function setOffers(item, list, keep) {
    const seen = new Set(),
      got = list.map((o) => offer(item, o)).filter(Boolean),
      who = (o) => norm(o.seller) + '|' + norm(o.title),
      now = new Set(got.filter((o) => o.src !== 'база').map(who)),
      /* свежая цена того же продавца заменяет цену из базы */
      add = [...(keep ? (item.offers || []).filter((o) => o.src !== 'база' || !now.has(who(o))) : []), ...got].filter((o) => {
        const k = (o.url || o.seller) + '|' + o.price0 + '|' + (o.url ? '' : o.title);
        return seen.has(k) ? false : seen.add(k);
      });
    const old = keep && item.offers && item.pick >= 0 ? item.offers[item.pick] : null;
    item.offers = outliers(add).sort((a, b) => rank[a.v] - rank[b.v] || (a.price || 1e15) - (b.price || 1e15));
    if (old && item.hand) {
      item.pick = item.offers.findIndex((o) => o === old || (o.url === old.url && o.seller === old.seller && o.price === old.price));
      if (item.pick < 0) item.pick = item.offers.findIndex((o) => who(o) === who(old));
    }
    else item.pick = item.offers.length && item.offers[0].v === 'ok' ? 0 : -1;
    return item;
  }
  /* цена меди: сравнивает ₸ за мм² меди по всем кабелям сразу, старые цены выпадают из ряда */
  function copper(items) {
    const per = (it, o) => {
      const a = it.a;
      if (a.kind !== 'кабель' || typeof a.cores !== 'number' || !a.sec || a.plus || !o.price || o.v === 'no' || /^(ав|сип|кспв|ксрв|кпс|utp|ftp|шввп)/.test(a.mark)) return null;
      return o.price / (a.cores * a.sec);
    };
    const all = items.flatMap((it) => (it.offers || []).map((o) => per(it, o)).filter(Boolean)).sort((a, b) => a - b);
    if (all.length < 5) return items;
    const md = all[all.length >> 1];
    for (const it of items) {
      let hit = false;
      for (const o of it.offers || []) {
        const p = per(it, o);
        if (p && p < md * 0.55 && !o.why.some((w) => w.startsWith('подозрительно дёшево'))) {
          o.v = 'doubt';
          o.why.push('подозрительно дёшево для меди, похоже на старую цену');
          hit = true;
        }
      }
      if (hit) repick(it);
    }
    return items;
  }
  const rank = { ok: 0, doubt: 1, no: 2 };
  function repick(item) {
    const old = item.hand && item.pick >= 0 ? item.offers[item.pick] : null;
    item.offers.sort((a, b) => rank[a.v] - rank[b.v] || (a.price || 1e15) - (b.price || 1e15));
    item.pick = old ? item.offers.indexOf(old) : item.offers.length && item.offers[0].v === 'ok' ? 0 : -1;
  }
  const priceOf = (it) => (it.own > 0 ? it.own : it.pick >= 0 && it.offers && it.offers[it.pick] ? it.offers[it.pick].price : null);
  const status = (it) =>
    it.own > 0 ? 'своя' : it.pick >= 0 ? (it.offers[it.pick].v === 'ok' ? 'ок' : 'проверь') : (it.offers || []).some((o) => o.v === 'doubt') ? 'реши' : 'нет цены';
  /* До тиына, половина вверх, как в Excel: 15 значащих цифр убирают двоичный хвост вида 1,00499999 */
  const r2 = (x) => (Math.sign(x) * Math.round(+(Math.abs(x) * 100).toPrecision(15))) / 100;
  /* Работы: { name, unit, qty, price }. unit «%» значит процент от материалов для заказчика. Без цены строка не считается */
  function works(o, sell) {
    return (o.works || [])
      .filter((w) => w && w.price > 0 && (w.unit === '%' || w.qty > 0))
      .map((w) => {
        const pct = w.unit === '%',
          price = pct ? r2((sell * w.price) / 100) : w.price,
          qty = pct ? 1 : w.qty;
        return { name: (w.name || '').trim() || 'Монтаж', unit: pct ? 'усл.' : w.unit || 'усл.', qty, price, pct: pct ? w.price : 0, sum: r2(price * qty) };
      });
  }
  function totals(items, o = {}) {
    const mk = 1 + (o.markup || 0) / 100;
    let buy = 0,
      sell = 0;
    const c = { ок: 0, своя: 0, проверь: 0, реши: 0, 'нет цены': 0 };
    for (const it of items) {
      const p = priceOf(it);
      c[status(it)]++;
      if (p === null) continue;
      buy = r2(buy + r2(p * it.qty));
      sell = r2(sell + r2(r2(p * mk) * it.qty));
    }
    const work = works(o, sell).reduce((a, w) => r2(a + w.sum), 0),
      net = r2(sell + work),
      vat = r2((net * (o.vat || 0)) / 100);
    return { buy, sell, work, net, vat, all: r2(net + vat), c, n: items.length };
  }
  /* кто закрывает больше всего позиций */
  function sellers(items) {
    const m = new Map();
    items.forEach((it) => {
      const best = new Map();
      (it.offers || []).forEach((o) => o.v !== 'no' && (!best.has(o.seller) || best.get(o.seller).price > o.price) && best.set(o.seller, o));
      for (const [s, o] of best) {
        const q = m.get(s) || { seller: s, n: 0, sum: 0 };
        q.n++;
        q.sum = r2(q.sum + r2(o.price * it.qty));
        m.set(s, q);
      }
    });
    return [...m.values()].sort((a, b) => b.n - a.n || a.sum - b.sum);
  }
  /* прайс поставщика: ищет в нём каждую позицию */
  function fromPrice(items, rows, seller, date) {
    const p = fromRows(rows).items.filter((x) => x.old > 0);
    let hit = 0;
    for (const it of items) {
      const f = p
        .map((x) => ({ seller, title: x.full, price: x.old, unit: x.unit, date, src: 'прайс' }))
        .filter((o) => match(it, o.title).v !== 'no')
        .slice(0, 6);
      if (f.length) hit++, setOffers(it, f, true);
    }
    copper(items);
    return { rows: p.length, hit };
  }

  /* ── Задание для нейронки и её ответ ── */
  const ask = (items, o = {}) => `Найди в интернете действующие цены на товары. Место: ${o.city || 'Алматы'}, Казахстан. Цены только в тенге, у продавцов из Казахстана.
Товары:
${items.map((it) => `${it.n}. ${it.full}, нужно ${String(it.qty).replace('.', ',')} ${it.unit}`).join('\n')}

Правила:
- На каждый товар 3-4 разных продавца. Смотри страницы магазинов, а не догадывайся.
- title это точное название со страницы продавца, слово в слово, вместе с маркой, сечением, полюсами, током и кА. По нему программа проверит, тот ли это товар.
- price это число со страницы. Не нашёл цену: не пиши это предложение. Ничего не выдумывай и не пересчитывай.
- unit за что цена: м, шт, бухта, уп, км. pack сколько метров или штук в этой единице, если цена за бухту или упаковку, иначе 1.
- from true, если написано «от». min наименьшее количество, minSum наименьшая сумма заказа в тенге, если указаны. stock true или false, если указано.
- url полный адрес страницы товара.
Ответь только JSON без пояснений:
{"items":[{"n":1,"offers":[{"seller":"","title":"","price":0,"unit":"м","pack":1,"from":false,"min":0,"minSum":0,"stock":true,"url":"https://"}]}]}`;
  function readAnswer(text) {
    const s = String(text);
    let best = null;
    for (let i = s.indexOf('{'); i >= 0 && !best; i = s.indexOf('{', i + 1)) {
      let d = 0,
        q = false;
      for (let k = i; k < s.length; k++) {
        const c = s[k];
        if (q) {
          if (c === '\\') k++;
          else if (c === '"') q = false;
        } else if (c === '"') q = true;
        else if (c === '{' || c === '[') d++;
        else if ((c === '}' || c === ']') && --d === 0) {
          try {
            const j = JSON.parse(s.slice(i, k + 1));
            if (j && Array.isArray(j.items)) best = j;
          } catch {}
          break;
        }
      }
    }
    if (!best) throw new Error('В ответе нет цен в нужном виде');
    return best.items.filter((x) => x && Number.isFinite(+x.n) && Array.isArray(x.offers)).map((x) => ({ n: +x.n, offers: x.offers.filter((o) => o && typeof o === 'object') }));
  }
  /* sources: адреса, которые поиск правда открывал */
  function applyAnswer(items, text, o = {}) {
    const src = o.sources && o.sources.length ? new Set(o.sources.map((s) => host(typeof s === 'string' ? s : s.url))) : null;
    let n = 0;
    for (const x of readAnswer(text)) {
      const it = items.find((q) => q.n === x.n && (!o.only || o.only.includes(q)));
      if (!it) continue;
      n++;
      setOffers(it, x.offers.map((f) => ({ ...f, date: o.date || f.date || '', ...(src ? { seen: src.has(host(f.url)) } : {}) })), o.keep);
    }
    copper(items);
    return n;
  }
  const letter = (items) => `Здравствуйте! Просим сообщить цену с НДС, наличие и срок поставки:\n${items.map((it, i) => `${i + 1}. ${it.full}: ${String(it.qty).replace('.', ',')} ${it.unit}`).join('\n')}\nСпасибо!`;

  return { version, clean, norm, num, unit, attrs, match, fromRows, fromText, offer, setOffers, copper, repick, priceOf, status, works, totals, sellers, fromPrice, ask, readAnswer, applyAnswer, letter, host, r2 };
});
