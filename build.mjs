// src/ 조각들을 합쳐 public/index.html 한 파일로 만든다.
// 사용법: node build.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, "src");
const OUT = path.join(here, "public", "index.html");
const rd = f => fs.readFileSync(path.join(SRC, f), "utf8");

const head = rd("01_head.html");
// 화면 스타일: 기존 층(02_appcss) 맨 뒤에 v40 층(02b_v40.css)을 얹는다 — 같은 선택자면 뒤에 온 규칙이 이긴다.
const css = rd("02_appcss.html").replace(/<\/style>\s*<\/head>\s*$/, m => rd("02b_v40.css") + m);
const shell = rd("03_shell.html");
const data = rd("04_data.js");
let app = ["07_app1.js", "08_app2.js", "09_app3.js", "09b_inbox.js", "09c_duties.js", "10_app4.js"].map(rd).join("\n");
app = app.replaceAll("<script>\n", "").replaceAll("<script>", "").replace("</script>\n</body>\n</html>", "");

const html = head + css + shell +
  "<script>\n" + data.trim() + "\n</script>\n" +
  "<script>\n" + app.trim() + "\n</script>\n</body>\n</html>\n";

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html, "utf8");

// 구조 검사: 스크립트 블록 2개, 스크립트 안에 태그 누출 없음
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (blocks.length !== 2) throw new Error("script blocks: " + blocks.length);
for (const [i, b] of blocks.entries()) {
  if (b.includes("<style") || b.includes("<script")) throw new Error(`tag leaked into script ${i}`);
}
console.log(`wrote ${OUT} (${html.length.toLocaleString()} bytes, scripts ${blocks.map(b => b.length).join(" + ")})`);
