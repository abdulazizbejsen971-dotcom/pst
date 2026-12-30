/* Сборка: node build.js
   app/demo.js      пример с настоящими ценами
   dist/site/       окно одной папкой
   dist/pst.skill   скилл для Claude */
'use strict';
const fs = require('fs'),
  path = require('path'),
  P = require('./src/pst.js'),
  F = require('./src/files.js'),
  R = (...p) => fs.readFileSync(path.join(__dirname, ...p)),
  D = path.join(__dirname, 'dist');
const items = P.fromText(R('examples', 'spec.txt').toString()).items;
P.applyAnswer(items, R('examples', 'offers-2026-12-30.json').toString(), { date: '30.12.2026' });
const demo = `/* Собрано командой node build.js из папки examples */\nself.PSTDemo = ${JSON.stringify({ title: 'Щит дома 10×10 м', city: 'Алматы', markup: 0, vat: 0, items })};\n`;
fs.writeFileSync(path.join(__dirname, 'app', 'demo.js'), demo);
const put = (f, d) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, d);
};
fs.rmSync(D, { recursive: true, force: true });
const site = {
  'index.html': R('app', 'index.html').toString().replaceAll('src="../src/', 'src="'),
  'app.js': R('app', 'app.js'),
  'demo.js': demo,
  'pst.js': R('src', 'pst.js'),
  'files.js': R('src', 'files.js'),
  'report.js': R('src', 'report.js'),
  'base.js': R('src', 'base.js'),
  'pdf.js': R('src', 'pdf.js'),
  'font.js': R('src', 'font.js'),
  'vendor/pdf.min.js': R('vendor', 'pdf.min.mjs'),
  'vendor/pdf.worker.min.js': R('vendor', 'pdf.worker.min.mjs'),
};
for (const [n, d] of Object.entries(site)) put(path.join(D, 'site', n), d);
const sk = { 'SKILL.md': R('skill', 'SKILL.md'), LICENSE: R('LICENSE'), 'scripts/pst.js': R('pst.js'), 'scripts/src/pst.js': R('src', 'pst.js'), 'scripts/src/files.js': R('src', 'files.js'), 'scripts/src/report.js': R('src', 'report.js'), 'scripts/src/base.js': R('src', 'base.js'), 'scripts/src/pdf.js': R('src', 'pdf.js'), 'scripts/src/font.js': R('src', 'font.js'), 'scripts/vendor/LICENSE-liberation.txt': R('vendor', 'LICENSE-liberation.txt'), 'scripts/vendor/pdf.min.mjs': R('vendor', 'pdf.min.mjs'), 'scripts/vendor/pdf.worker.min.mjs': R('vendor', 'pdf.worker.min.mjs'), 'scripts/vendor/LICENSE-pdfjs.txt': R('vendor', 'LICENSE-pdfjs.txt'), 'examples/spec.txt': R('examples', 'spec.txt'), 'examples/offers-2026-12-30.json': R('examples', 'offers-2026-12-30.json') };
put(path.join(D, 'pst.skill'), F.zip(sk));
console.log('Готово: app/demo.js, dist/site, dist/pst.skill');
