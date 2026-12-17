/**
 * nuclei-templates → dsh-purge-community knowledge.db 批量导入
 * 14,812 个官方 yaml 模板 → kind=template, source=nuclei-template（ZiDuNet 同款幂等键 code=tpl-<id>）
 * 复用 RedteamStore.savePoc 官方管道（去重/FTS/迁移）。
 * YAML 解析用轻量正则提取（id/info.name/severity/description/tags/cve），不引第三方 yaml 库。
 *
 * 用法：node kb-import-nuclei.mjs [--limit N]
 */
import fs from 'node:fs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const STORE_MOD = 'file:///C:/Users/onemt/.dsh/profiles/desktop/node_modules/dsh-purge-community/lib/redteam/store-core.js';
const ROOT = 'D:/tmp/skills-absorb/nuclei-x/nuclei-templates-main';

const args = process.argv.slice(2);
const limitIdx = args.indexOf('--limit');
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : Infinity;

const { RedteamStore } = await import(STORE_MOD);
const home = process.env.DSH_HOME || 'C:/Users/onemt/.dsh';
const store = new RedteamStore(home + '/redteam');

// 收集全部 yaml
const files = [];
const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(d + '/' + e.name); else if (e.name.endsWith('.yaml')) files.push(d + '/' + e.name); } };
walk(ROOT);

/** 轻量 yaml 头部提取（模板文件结构固定，够用） */
function parseTemplate(text, path) {
  const idM = text.match(/^id:\s*(.+)$/m);
  if (!idM) return null;
  const id = idM[1].trim();
  const nameM = text.match(/^\s{2}name:\s*(.+)$/m);
  const sevM = text.match(/^\s{2}severity:\s*(\w+)/m);
  // description 可能是 | 块或行内
  let desc = '';
  const descBlock = text.match(/^\s{2}description:\s*\|\n((?:\s{4,}.*\n?)+)/m);
  const descInline = text.match(/^\s{2}description:\s*(.+)$/m);
  if (descBlock) desc = descBlock[1].split('\n').map(l => l.replace(/^ {4}/, '')).join(' ').trim();
  else if (descInline) desc = descInline[1].trim();
  const cveM = text.match(/\b(CVE-\d{4}-\d{4,7})\b/i);
  const tagsM = text.match(/^\s{2}tags:\s*(.+)$/m);
  const refM = [...text.matchAll(/^\s{4}-\s*(https?:\/\/\S+)$/gm)].map(m => m[1]).slice(0, 3);
  return { id, name: nameM ? nameM[1].trim() : id, severity: sevM ? sevM[1] : null, desc, cve: cveM ? cveM[1] : null, tags: tagsM ? tagsM[1].trim() : null, refs: refM, path, text };
}

const t0 = Date.now();
let inserted = 0, updated = 0, skipped = 0, errors = 0, errSamples = [];
let n = 0;
for (const path of files) {
  n++;
  if (n > limit) break;
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { skipped++; continue; }
  const tpl = parseTemplate(text, path);
  if (!tpl) { skipped++; continue; }
  const rel = path.slice(ROOT.length + 1);
  const poc = {
    code: 'tpl-' + tpl.id,
    title: (tpl.name || tpl.id).slice(0, 200),
    kind: 'template',
    cve: tpl.cve,
    component: null,
    versions: null,
    severity: tpl.severity,
    language: 'nuclei',
    source: 'nuclei-template',
    source_url: `https://github.com/projectdiscovery/nuclei-templates/blob/main/${rel}`,
    description: `nuclei 模板 ${tpl.id}（${rel}）${tpl.desc ? '\n' + tpl.desc.slice(0, 500) : ''}${tpl.refs.length ? '\n参考: ' + tpl.refs.join(' | ') : ''}`,
    usage: `nuclei -t "${rel}" -u <目标>  （模板目录: D:/tmp/skills-absorb/nuclei-x/nuclei-templates-main 或重新下载官方包）`,
    content: text,          // 模板正文入库（平均几 KB，1.4 万条量级可承受）
    filename: tpl.id + '.yaml',
    verified: 0,
    tags: tpl.tags,
    created_by: 'kb-import-nuclei',
  };
  try {
    const res = store.savePoc(poc);
    if (res.created) inserted++; else updated++;
  } catch (e) {
    errors++;
    if (errSamples.length < 5) errSamples.push(`${tpl.id}: ${e.message}`);
  }
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s — inserted ${inserted}, updated ${updated}, skipped ${skipped}, errors ${errors}`);
if (errSamples.length) console.log('error samples:', errSamples);
