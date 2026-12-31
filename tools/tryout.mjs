// Builds the whole game into one html file for trying out: node tools/tryout.mjs out.html [first level]
// The file keeps its progress under another name and writes no cookies, so it can never touch anyone's real progress.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const [, , out, first = '1'] = process.argv;
const root = new URL('../', import.meta.url);
const read = (path, encoding = 'utf8') => readFileSync(new URL(path, root), encoding);

function swap(text, from, to) {
  if (!text.includes(from)) throw new Error(`not found: ${from}`);
  return text.replace(from, () => to);
}

const changes = {
  main(source) {
    let text = swap(source, "'bus-sort-save-v1'", "'bus-sort-tryout-onetake'");
    text = swap(text, 'const fresh = { number: 1,', `const fresh = { number: ${Number(first)},`);
    text = swap(text, "new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })", 'new Worker(URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" })))');
    text = swap(text, "navigator.serviceWorker?.getRegistration().then((registration) => registration?.update()).catch(() => {})", 'void 0');
    return text.slice(0, text.indexOf("if ('serviceWorker' in navigator)"));
  },
  backup(source) {
    const text = swap(source, "if (navigator.standalone !== false) return;", 'return;');
    return swap(text, '(navigator.standalone ? decodeProgress(document.cookie) : null)', 'null');
  },
};

const IMPORT = /^import \{([^}]*)\} from '\.\/(\w+)\.js';\n/gm;

function bundle(entry) {
  const done = new Set();
  const parts = [];
  const visit = (name) => {
    if (done.has(name)) return;
    done.add(name);
    const source = (changes[name] ?? ((text) => text))(read(`src/${name}.js`));
    for (const [, , from] of source.matchAll(IMPORT)) visit(from);
    const names = [...source.matchAll(/^export (?:const|let|function|class|async function) (\w+)/gm)].map((match) => match[1]);
    const body = source.replace(IMPORT, (_, list, from) => `const {${list.replace(/\n/g, ' ')}} = $${from};\n`).replace(/^export /gm, '');
    if (/^(import|export) /m.test(body)) throw new Error(`cannot bundle ${name}`);
    parts.push(`const $${name} = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();\n`);
  };
  visit(entry);
  return parts.join('');
}

const icon = `data:image/png;base64,${read('icons/icon-192.png', 'base64')}`;
const script = `const WORKER = ${JSON.stringify(bundle('worker'))};\n${bundle('main')}`.replace(/<\/(script)/gi, '<\\/$1');
let page = read('index.html');
page = page.replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>\n/g, '');
page = swap(page, '<title>巴士疏運</title>', '<title>巴士疏運 試玩版</title>');
page = swap(page, '<link rel="stylesheet" href="style.css">', `<style>\n${read('style.css')}\n#backup { display: none }\n#tryout-note { margin: 0; font-size: 14px; font-weight: 700; color: #24405e; text-align: center }\n.wide #tryout-note { grid-column: 2 }\n</style>`);
page = page.replaceAll('icons/icon-192.png', icon);
page = swap(page, '<button id="home-sound">', '<button id="home-sound">').replace(/(<button id="backup">[^\n]*\n)/, '$1  <p id="tryout-note">試玩版，進度另外存，不會動到你原本的進度</p>\n');
page = swap(page, '<script type="module" src="src/main.js"></script>', `<script type="module">\n${script}</script>`);
if (/bus-sort-save-v1|document\.cookie = `[^]*?return;/.test(script.replace(/return;\n[^}]*}/g, ''))) throw new Error('the try-out still knows the real save');
writeFileSync(out, page);
console.log(basename(out), page.length);
