/**
 * 技能重放脚本（community-absorb 版）：把 community-absorb/skills-flat/ 的 115 个扁平化技能
 * 写回两个落点。幂等（内容相同跳过）。
 *   1. community 插件包内 skills/redteam/（bundled 源，插件 tgz 升级会覆盖 → 靠本脚本恢复）
 *   2. $DSH_HOME/redteam/skills/（宿主技能目录，正常不被冲；installBundledSkills 的主目标）
 * 用法：node community-absorb/scripts/purge-community-restore-skills.mjs
 *      （在本仓库根目录跑；DSH_HOME 可用环境变量覆盖）
 */
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(REPO, 'skills-flat');
const PKG = 'C:/Users/onemt/.dsh/profiles/desktop/node_modules/dsh-purge-community/skills/redteam';
const HOME = (process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME, '.dsh'));
const HOST = join(HOME, 'redteam', 'skills');

function syncOne(srcDir, destDir, label) {
  fs.mkdirSync(destDir, { recursive: true });
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.md'));
  let copied = 0;
  for (const f of files) {
    const wanted = fs.readFileSync(join(srcDir, f));
    const dest = join(destDir, f);
    let same = false;
    try { same = fs.readFileSync(dest).equals(wanted); } catch { same = false; }
    if (!same) { fs.writeFileSync(dest, wanted); copied++; }
  }
  console.log(`${label}: ${files.length} files, copied ${copied}`);
  return copied;
}

const c1 = syncOne(SRC, PKG, 'package skills/redteam');
const c2 = syncOne(SRC, HOST, 'host redteam/skills');
console.log(c1 + c2 === 0 ? 'ALL-ALREADY (幂等重放无事可做)' : `restored ${c1 + c2} files`);
