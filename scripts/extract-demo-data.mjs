// 기존 단일 HTML 데모(build/group-portal/_src)의 데이터를 읽어 seed-data.json 으로 추출한다.
// 사용법: node scripts/extract-demo-data.mjs   (저장소 루트 기준 경로를 상대로 찾음)
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(here, "../../../build/group-portal/_src");
const outFile = path.resolve(here, "../seed-data.json");

const ctx = { console };
vm.createContext(ctx);
for (const f of ["04_data1.js", "05_data2.js", "06_data3.js", "09_app3.js"]) {
  vm.runInContext(fs.readFileSync(path.join(srcDir, f), "utf8"), ctx, { filename: f });
}
const data = vm.runInContext(
  "JSON.parse(JSON.stringify({MEMBERS,GATES,PATROL_ZONES,ACCESS_MIX,WEEK_PATROL,SCHEDULE,NOTIFS,POSTS,PAT}))",
  ctx
);
fs.writeFileSync(outFile, JSON.stringify(data, null, 1));
console.log("wrote", outFile, {
  posts: data.POSTS.length, members: data.MEMBERS.length, gates: data.GATES.length
});
