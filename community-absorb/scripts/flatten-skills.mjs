import fs from 'node:fs';
import { join, basename } from 'node:path';

const SRC = [
  ['D:/tmp/skills-absorb/hack-skills-x/hack-skills-main/skills', 'hack'],
  ['D:/tmp/skills-absorb/yak-skills-x/yak-skills-main/skills', 'yak'],
];
// community 装载只认 skills/redteam 顶层 *.md，frontmatter 里的 name 保持原名（与宿主技能 id 不冲突即可）
const OUT = 'D:/tmp/skills-absorb/flattened';
fs.mkdirSync(OUT, { recursive: true });

// host 半装载的是 frontmatter（name/description/whenToUse），保留原 frontmatter + 技能正文。
// 处理点：
// 1) 相对路由链接 ../xx/SKILL.md 在平铺后失效 → 重写成同目录 hack-xx.md / yak-xx.md
// 2) 正文里 og:image / site 资产是示例文本，非真引用，不动
// 3) 目录名做前缀（hack-*/yak-*），frontmatter name 同步加前缀，避免与宿主其它技能 id 撞
const names = new Map(); // old dir name -> prefixed
const allDirs = [];
for (const [root, pfx] of SRC) {
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (d.isDirectory() && fs.existsSync(join(root, d.name, 'SKILL.md'))) {
      allDirs.push({ root, pfx, dir: d.name });
    }
  }
}
for (const it of allDirs) names.set(it.dir, `${it.pfx}-${it.dir}`);

let written = 0, skipped = [];
for (const { root, dir } of allDirs) {
  const raw = fs.readFileSync(join(root, dir, 'SKILL.md'), 'utf8');
  const newId = names.get(dir);
  // 先并入伴随文档（RED_TEAM.md / SCENARIOS.md 等），再统一做 frontmatter 与链接重写
  const extras = [];
  const dirPath = join(root, dir);
  for (const f of fs.readdirSync(dirPath)) {
    if (f.endsWith('.md') && f !== 'SKILL.md') {
      extras.push(`\n\n---\n\n## 附: ${f}\n\n` + fs.readFileSync(join(dirPath, f), 'utf8'));
    }
  }
  let text = raw + extras.join('');
  // frontmatter name 替换（第一处 name: 行）
  text = text.replace(/^name:\s*(.+)$/m, `name: ${newId}`);
  // 相对路由 ../<dir>/SKILL.md -> ./<pfx>-<dir>.md；同名 <dir>/SKILL.md（罕见）也处理
  text = text.replace(/\]\((?:\.\.\/)?([a-zA-Z0-9_-]+)\/SKILL\.md\)/g, (m, id) => {
    const mapped = names.get(id);
    return mapped ? `](${mapped}.md)` : m;
  });
  fs.writeFileSync(join(OUT, `${newId}.md`), text);
  written++;
}
console.log(`written ${written} skills -> ${OUT}`);
console.log('prefix map sample:', [...names.entries()].slice(0, 3));
// 自检：不再有失配的相对链接
const bad = [];
for (const f of fs.readdirSync(OUT)) {
  const t = fs.readFileSync(join(OUT, f), 'utf8');
  const m = t.match(/\]\((?:\.\.\/)?([a-zA-Z0-9_-]+)\/SKILL\.md\)/g);
  if (m) bad.push(`${f}: ${m.length} unmapped links`);
}
console.log('unmapped relative links:', bad.length ? bad : 'none');
