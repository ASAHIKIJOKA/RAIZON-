// 記事ファイル(content/articles/*.html)を、サイトが読む api/_posts-static.json に変換する
// 使い方: node scripts/build-posts.js [--strict]
//   --strict : 警告もエラー扱いにする(自動投稿で使用。危険な表現・短すぎる記事を通さない)
//   --dry    : 検証だけ行い、書き出さない  /  --dir=PATH : 記事フォルダを指定(下書きの検証用)
// 記事ファイルの先頭に <!--meta ... --> で id / title / category / publishAt(YYYY-MM-DD, 日本時間10:00公開)を書く。
const fs = require('fs');
const path = require('path');

const strict = process.argv.includes('--strict');
const dry = process.argv.includes('--dry'); // 検証だけ行い、書き出さない(下書きの確認用)
const dirArg = process.argv.find(a => a.startsWith('--dir='));
const dir = dirArg ? path.resolve(dirArg.slice(6)) : path.join(__dirname, '..', 'content', 'articles');
const out = path.join(__dirname, '..', 'api', '_posts-static.json');
const CATEGORIES = ['お知らせ', 'AI活用', 'DX支援', 'LINE構築', '制作実績'];
// 根拠のない断定・数字の効果表現を防ぐ簡易チェック
const RISKY = [/\d+\s*[%％]/, /\d+倍/, /No\.?\s*1/i, /ナンバー\s*1/, /必ず(成功|売上|増)/, /絶対/, /100\s*%/, /確実に(売上|集客|増)/, /業界(最安|最高)/, /日本一|県内一|沖縄一/];

const files = fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort();
const metaOf = f => { const m = fs.readFileSync(path.join(dir, f), 'utf8').match(/^<!--meta\r?\n([\s\S]*?)-->/); const o = {}; if (m) for (const l of m[1].split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); } return o; };
// 内部リンクの確認には、公開用フォルダ(content/articles)の記事も含める(下書きフォルダを検証するとき用)
const mainDir = path.join(__dirname, '..', 'content', 'articles');
const metaIn = (d, f) => { const m = fs.readFileSync(path.join(d, f), 'utf8').match(/^<!--meta\r?\n([\s\S]*?)-->/); const o = {}; if (m) for (const l of m[1].split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); } return o; };
const allIds = new Set([...files.map(f => metaOf(f).id), ...fs.readdirSync(mainDir).filter(f => f.endsWith('.html')).map(f => metaIn(mainDir, f).id)].filter(Boolean));

const posts = [], errors = [], warnings = [], seen = new Set();
for (const f of files) {
  const raw = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
  const m = raw.match(/^<!--meta\n([\s\S]*?)-->\n?/);
  if (!m) { errors.push(`${f}: 先頭の <!--meta ... --> がありません`); continue; }
  const meta = metaOf(f);
  const body = raw.slice(m[0].length).trim();
  const plain = body.replace(/<[^>]*>/g, '');

  if (!meta.id || !/^[A-Za-z0-9_-]{1,64}$/.test(meta.id)) errors.push(`${f}: id は必須(英数字・-・_ の64文字まで)`);
  else if (seen.has(meta.id)) errors.push(`${f}: id が重複しています (${meta.id})`); else seen.add(meta.id);
  if (!meta.title) errors.push(`${f}: title がありません`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.publishAt || '')) errors.push(`${f}: publishAt は YYYY-MM-DD 形式`);
  if (!CATEGORIES.includes(meta.category)) errors.push(`${f}: category は ${CATEGORIES.join('/')} のいずれか`);
  if (meta.thumbnail && !/^https:\/\//.test(meta.thumbnail)) errors.push(`${f}: thumbnail は https:// から始まるURL`);
  for (const src of body.match(/<img [^>]*src="([^"]+)"/g) || []) { const u = src.match(/src="([^"]+)"/)[1]; if (u.startsWith('/') && !fs.existsSync(path.join(__dirname, '..', u.slice(1)))) errors.push(`${f}: 画像ファイルがありません (${u})`); if (!/alt="[^"]+"/.test(body.slice(body.indexOf(src), body.indexOf(src) + 400))) warnings.push(`${f}: 画像に alt がありません (${u})`); }
  if (plain.length < 900) warnings.push(`${f}: 本文が短めです(${plain.length}文字)`);
  const intro = ((body.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '').replace(/<[^>]*>/g, '');
  if (intro.length < 60 || intro.length > 130) warnings.push(`${f}: 冒頭の段落が${intro.length}文字です(目安は60〜120文字。検索結果の説明文になる)`);
  if (meta.title && meta.title.length > 45) warnings.push(`${f}: タイトルが${meta.title.length}文字です(目安は30〜40文字)`);
  if (!/よくある質問/.test(body)) warnings.push(`${f}: 「よくある質問」の見出しがありません`);
  if (!/href="\/#contact"/.test(body)) warnings.push(`${f}: お問い合わせフォームへのリンク(/#contact)がありません`);
  if (/blog-post\?id=/.test(body)) warnings.push(`${f}: 古い形式の内部リンク(blog-post?id=)があります。/blog/ID を使う`);
  for (const re of RISKY) if (re.test(plain)) warnings.push(`${f}: 根拠が必要な表現の可能性 (${re})`);
  for (const l of body.match(/href="\/blog\/[^"]+"/g) || []) {
    const id = l.match(/blog\/([^"]+)"/)[1];
    if (!allIds.has(id)) errors.push(`${f}: 内部リンク先の記事がありません (${id})`);
  }
  posts.__links = posts.__links || []; for (const l of body.match(/href="\/blog\/[^"]+"/g) || []) posts.__links.push({ from: meta.id, fromDate: (/^\d{4}-\d{2}-\d{2}$/.test(meta.updatedAt || '') && meta.updatedAt > meta.publishAt ? meta.updatedAt : meta.publishAt), to: l.match(/blog\/([^"]+)"/)[1], file: f });
  posts.push({ id: meta.id, title: meta.title, category: meta.category, createdAt: new Date(meta.publishAt + 'T10:00:00+09:00').toISOString(), updatedAt: new Date(((/^\d{4}-\d{2}-\d{2}$/.test(meta.updatedAt || '') ? meta.updatedAt : meta.publishAt)) + 'T10:00:00+09:00').toISOString(), body, source: 'file', ...(meta.thumbnail ? { thumbnail: meta.thumbnail } : {}) });
}

// 内部リンク先が、リンク元より後に公開される場合は、公開直後にリンク切れ(404)になるため、エラーにする
const dateOf = Object.fromEntries(posts.map(p => [p.id, p.createdAt.slice(0, 10)]));
for (const l of posts.__links || []) {
  if (dateOf[l.to] && dateOf[l.to] > l.fromDate) errors.push(`${l.file}: リンク先 ${l.to} の公開日(${dateOf[l.to]})が、この記事(${l.fromDate})より後です。公開直後にリンク切れになります`);
}
warnings.forEach(w => console.log((strict ? 'エラー(strict): ' : '警告: ') + w));
if (errors.length || (strict && warnings.length)) { errors.forEach(e => console.error('エラー: ' + e)); process.exit(1); }
if (dry) { console.log(`検証OK(--dry): ${posts.length}件`); process.exit(0); }
// 非表示にする記事id(DB側の旧記事など)。content/hidden-ids.json → api/_hidden-ids.json
const hiddenSrc = path.join(__dirname, '..', 'content', 'hidden-ids.json');
if (fs.existsSync(hiddenSrc)) fs.copyFileSync(hiddenSrc, path.join(__dirname, '..', 'api', '_hidden-ids.json'));
posts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
fs.writeFileSync(out, JSON.stringify(posts, null, 1) + '\n', 'utf8');
const now = Date.now();
// トップページ(index.html)に、新着記事のリンク一覧を埋め込む(JavaScriptを使わないクローラーにも、記事へのリンクが見えるようにする)
const THUMB_BY_CAT = { 'LINE構築': 'cat-line', 'DX支援': 'cat-dx', '制作実績': 'cat-case', 'お知らせ': 'cat-news', 'AI活用': 'cat-ai' };
const excerptOf = body => { const m = body.match(/<p>([\s\S]*?)<\/p>/); const t = (m ? m[1] : '').replace(/<[^>]*>/g, ''); return t.length > 72 ? t.slice(0, 72) + '…' : t; };
for (const [file, count, withHeading, cards] of [['index.html', 12, true, true], ['links.html', 3, false, false]]) {
  const idx = path.join(__dirname, '..', file);
  if (!fs.existsSync(idx)) continue;
  let html = fs.readFileSync(idx, 'utf8');
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const published = posts.filter(p => new Date(p.createdAt) <= now).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // 導入事例(制作実績)は資産として常にホームページに残す。残りの枠を新着順で埋める
  const cases = published.filter(p => p.category === '制作実績');
  const rest = published.filter(p => p.category !== '制作実績');
  const latest = cards
    ? [...cases, ...rest].slice(0, count).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : published.slice(0, count);
  let block;
  if (cards) {
    // カテゴリボタンで絞り込んだときに表示する記事も埋め込む(カテゴリごとに最新6件)。初期表示は latest のみ
    const homeIds = new Set(latest.map(p => p.id));
    const perCat = CATEGORIES.flatMap(c => published.filter(p => p.category === c).slice(0, count));
    const shown = [...latest, ...perCat.filter(p => !homeIds.has(p.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))];
    const gridItems = shown.map(p => {
      const thumb = (p.thumbnail && /^https?:\/\//.test(p.thumbnail)) ? p.thumbnail : `/assets-v3/blog/${THUMB_BY_CAT[p.category] || 'cat-news'}.svg`;
      const dateStr = p.createdAt.slice(0, 10).replace(/-/g, '.');
      const home = homeIds.has(p.id);
      return `<a class="rz3-blog-card" data-cat="${esc(p.category)}"${home ? ' data-home="1"' : ' style="display:none"'} href="/blog/${p.id}"><div class="rz3-blog-thumb"><img src="${esc(thumb)}" alt="${esc(p.title)}" loading="lazy"></div><div class="rz3-blog-body"><div class="rz3-blog-meta"><span class="rz3-blog-cat">${esc(p.category)}</span><span class="rz3-blog-date">${dateStr}</span></div><h3>${esc(p.title)}</h3><p>${esc(excerptOf(p.body))}</p></div></a>`;
    }).join('');
    block = latest.length ? `<div id="rz3-blog-grid" class="rz3-blog-track">${gridItems}</div>` : '';
  } else {
    const list = latest.map(p => `<li><time datetime="${p.createdAt.slice(0, 10)}">${p.createdAt.slice(0, 10).replace(/-/g, '.')}</time><a href="/blog/${p.id}">${esc(p.title)}</a></li>`).join('');
    block = latest.length ? `${withHeading ? '<h3>新着記事</h3>' : ''}<ul>${list}</ul>` : '';
  }
  const re = /<!--LATEST_POSTS_START-->[\s\S]*?<!--LATEST_POSTS_END-->/;
  if (re.test(html)) {
    const updated = html.replace(re, `<!--LATEST_POSTS_START-->${block}<!--LATEST_POSTS_END-->`);
    if (updated !== html) fs.writeFileSync(idx, updated, 'utf8');
  } else {
    console.log(`警告: ${file} に LATEST_POSTS のマーカーがありません`);
  }
}
// トップページ「コラム記事」の3枚(サムネイル付き)を、公開済みの新しい記事に差し替える(HOME_COLUMN マーカーの間)
{
  const idx = path.join(__dirname, '..', 'index.html');
  if (fs.existsSync(idx)) {
    let html = fs.readFileSync(idx, 'utf8');
    const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const top3 = posts.filter(p => new Date(p.createdAt) <= now && p.category !== '制作実績').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
    const card = p => {
      const thumb = (p.thumbnail && /^https?:\/\//.test(p.thumbnail)) ? p.thumbnail : `/assets-v3/blog/${THUMB_BY_CAT[p.category] || 'cat-news'}.svg`;
      const ex = excerptOf(p.body).replace(/…$/, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      return `<a class="cl" href="/blog/${p.id}"><div class="th"><img src="${esc(thumb)}" alt="" width="1200" height="630" loading="lazy" decoding="async"></div><div class="mt"><time>${p.createdAt.slice(0, 10).replace(/-/g, '.')}</time><span class="gt">${esc(p.category)}</span></div><h3>${esc(p.title)}</h3><p>${esc(ex)}</p><span class="rm">READ MORE ›</span></a>`;
    };
    const re = /<!--HOME_COLUMN_START-->[\s\S]*?<!--HOME_COLUMN_END-->/;
    if (re.test(html) && top3.length) {
      const updated = html.replace(re, `<!--HOME_COLUMN_START--><div class="col3">${top3.map(card).join('')}</div><!--HOME_COLUMN_END-->`);
      if (updated !== html) fs.writeFileSync(idx, updated, 'utf8');
    }
  }
}
console.log(`OK: ${posts.length}件 → api/_posts-static.json (公開中 ${posts.filter(p => new Date(p.createdAt) <= now).length} / 予約 ${posts.filter(p => new Date(p.createdAt) > now).length})`);
posts.forEach(p => console.log(` - ${p.createdAt.slice(0, 10)} [${p.category}] ${p.title}`));
