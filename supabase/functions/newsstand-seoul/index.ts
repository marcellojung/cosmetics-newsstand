// @ts-nocheck
// Only fixed public listing/detail URLs are fetched. No database credentials on publisher requests.
import { parseHTML } from "npm:linkedom@0.18.12";
const hosts = {
  beautynury: "https://www.beautynury.com/news/lists/cat/10",
  cosinkorea: "https://www.cosinkorea.com/news/article_list_all.html",
  geniepark: "https://www.geniepark.co.kr/news/articleList.html?view_type=sm",
  cosmorning: "https://www.cosmorning.com/news/article_list_all.html",
  kcii: "https://www.kcii.re.kr/board/list/?board_cd=B01&page=1&param=",
  kcia: "https://kcia.or.kr/home/notice/notice.php",
  mfds: "https://www.mfds.go.kr/brd/m_74/list.do?srchWord=화장품&srchTp=0&page=1",
};
const base = "https://nedrug.mfds.go.kr/pbp/CCBAO01/";
const fields = ["company", "product", "action", "date", "until"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date(Date.now() + 32400000).toISOString().slice(0, 19) + "+09:00";
const day = (d) => d.slice(0, 10);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const dom = (s) => parseHTML(s).document;
const text = (n) => clean(n?.textContent);
const fail = (s) => {
  throw new Error(s);
};
const valid = (s) =>
  /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && day(new Date(s).toISOString()) === s;
function dateOf(t) {
  const dates = [...t.matchAll(/(20\d\d)[-./년]\s*(\d\d?)[-./월]\s*(\d\d?)/g)];
  for (const [, y, m, d] of dates.reverse()) {
    const s = y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0");
    if (valid(s)) return s;
  }
  return "";
}
export async function read(url) {
  for (let i = 0; i < 2; i++) {
    let r;
    try {
      r = await fetch(url, {
        headers: { "User-Agent": "CosmeticsNewsstand/1.0 (personal news reader)" },
        signal: AbortSignal.timeout(12000),
        redirect: "error",
      });
      if (r.ok) {
        const bytes = await r.arrayBuffer();
        if (bytes.byteLength > 5e6) fail("Size");
        try {
          return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          return new TextDecoder("euc-kr").decode(bytes);
        }
      }
      await r.body?.cancel();
    } catch (e) {
      if (i || e.message === "Size") fail(e.name === "TimeoutError" ? "Timeout" : "Connection");
    }
    if (r && (i || ![408, 500, 502, 503, 504].includes(r.status) || r.headers.has("Retry-After"))) {
      fail("HTTP " + r.status);
    }
    await sleep(1800);
  }
}
export function parseNews(k, t, listing = true) {
  const d = dom(t), origin = new URL(hosts[k]).origin, rows = new Map();
  if (k === "kcii") {
    const raw = t.match(/(?:var|let|const)\s+list\s*=\s*("(?:[^"\\]|\\.)*"|\[.*?\])\s*;/s)?.[1];
    if (!raw) fail("Board");
    let list = JSON.parse(raw);
    if (typeof list === "string") list = JSON.parse(list);
    for (const v of list) {
      if (v.BOARD_CD !== "B01" || v.OPEN_YN === "N" || !v.TITLE || !/^\d+$/.test(String(v.ID))) continue;
      const date = v.REGDATE ? day(new Date(Date.parse(v.REGDATE) + 32400000).toISOString()) : "";
      rows.set(v.ID, {
        title: clean(v.TITLE).replace(/&amp;/g, "&").replace(/&quot;/g, '"'),
        date,
        url: origin + "/board/view/" + v.ID + "?board_cd=B01&page=1",
      });
    }
  } else {for (const a of d.querySelectorAll("a[href],a[onclick]")) {
      const href = a.getAttribute("href") || "";
      let u;
      try {
        u = new URL(href, hosts[k]);
      } catch {
        continue;
      }
      const q = u.searchParams;
      let box = a.closest("li,tr,article") || a;
      if (k === "kcia" || k === "mfds") {
        const mf = k === "mfds";
        let id = mf
          ? (u.pathname.endsWith("view.do") && q.get("seq"))
          : (q.get("type") === "view" && q.get("no"));
        if (!/^\d+$/.test(id)) {
          id = ((a.getAttribute("onclick") || "") + " " + href).match(
            /(?:view|detail|read)\w*\s*\(\s*['"]?(\d{3,})/i,
          )?.[1];
        }
        const title = text(a).replace(/\s*NEW$/, "").trim(), line = text(box === a ? a.parentElement : box);
        if (!id || title.length < 4 || mf && !/화장품|기능성화장|코스메틱|K-?뷰티/i.test(line)) continue;
        rows.set(id, {
          title,
          url: origin + (mf ? "/brd/m_74/view.do?seq=" : "/home/notice/notice.php?type=view&no=") + id,
          date: dateOf(line),
        });
        continue;
      }
      if (
        !/^https?:$/.test(u.protocol) ||
        u.hostname.replace(/^www\./, "") !== new URL(origin).hostname.replace(/^www\./, "")
      ) continue;
      const b = k === "beautynury",
        g = k === "geniepark",
        path = g ? "/news/articleView.html" : "/news/article.html",
        key = g ? "idxno" : "no";
      const id = b
        ? u.pathname.match(/^\/news\/view\/(\d+)(?:\/[\w/-]*)?$/)?.[1]
        : u.pathname === path && q.get(key);
      if (!/^\d+$/.test(id)) continue;
      const url = origin + (b ? u.pathname.replace(/\/page\/\d+$/, "/page/1") : path + "?" + key + "=" + id);
      if (new Set([...box.querySelectorAll("a[href]")].map((x) => x.getAttribute("href"))).size > 3) box = a;
      const chunks = [];
      function visit(x) {
        if (x.nodeType === 3 && text(x)) chunks.push(text(x));
        else for (const c of x.childNodes) visit(c);
      }
      visit(a);
      const heading =
        a.querySelector(".title,.tit,.titles,.headline,.list_title,.article-title,.news_tit,dt,h2,h3,h4") ||
        a.querySelector("strong,b");
      const title = clean(
        text(heading) || chunks.find((s) => s.length >= 6) || chunks[0] || a.getAttribute("title"),
      ).split(/\s+(?:[가-힣]{2,4}\s*(?:기자)?\s*\|\s*)?20\d\d[-.]\d\d[-.]\d\d\s+\d\d:/)[0];
      if (
        title.length < 5 || title.length > 160 ||
        /^(?:\[오늘 하루,|기사보기|사진보기|더보기|바로가기|이미지$|동영상$)/.test(title)
      ) continue;
      const line = clean([...box.childNodes].map(text).join(" "));
      let date = dateOf(box.querySelector("time[datetime]")?.getAttribute("datetime") || line);
      const short = line.match(/(?<![\d-])(\d\d-\d\d)\s+\d\d:\d\d/);
      if (!date && short) {
        const y = +stamp().slice(0, 4);
        date = [y, y - 1].map((y) => y + "-" + short[1]).find((s) => valid(s) && s <= day(stamp())) || "";
      }
      const summary = (chunks.find((s) =>
        s.length > 12 && !s.includes(title) && !title.includes(s) && !dateOf(s.slice(-20))
      ) || "").replace(/^\[코스인코리아닷컴[^\]]*\]\s*/, "").slice(0, 220);
      const old = rows.get(id);
      if (!old || Number(!!date) * 2 + Number(!!summary) > Number(!!old.date) * 2 + Number(!!old.summary)) {
        rows.set(id, { title, url, date, summary });
      }
    }}
  let result = [...rows.values()];
  if (!result.length && !(k === "mfds" && /검색 결과가 없|게시물이 없/.test(text(d)))) fail("Empty");
  if (listing && result.filter((r) => r.date).length >= 3 && !["kcii", "kcia", "mfds"].includes(k)) {
    result = result.filter((r) => r.date);
  }
  return result.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
}
async function newsRows(k, get) {
  const listing = hosts[k];
  let page, rows;
  try {
    page = await get(listing);
    rows = parseNews(k, page);
  } catch (e) {
    if (["kcia", "kcii"].includes(k) || /^HTTP (401|403|429)/.test(e.message)) throw e;
    const alt = k === "mfds"
      ? listing.split("?")[0]
      : new URL(listing).origin + (k === "cosinkorea" ? "/index.html" : "/");
    return parseNews(k, await get(alt), false);
  }
  if (
    !["kcia", "kcii", "mfds"].includes(k) &&
    rows.at(-1)?.date >= day(new Date(Date.now() - 54000000).toISOString())
  ) {
    const href = [...dom(page).querySelectorAll("a[href]")].find((a) => text(a) === "2")?.getAttribute(
      "href",
    );
    if (href) {
      try {
        const second = new URL(href, listing);
        if (
          second.origin === new URL(listing).origin && second.href !== listing && !second.username &&
          !second.password
        ) {
          rows.push(
            ...parseNews(k, await get(second.href)).filter((r) => !rows.some((a) => a.url === r.url)),
          );
        }
      } catch { /* first page is complete */ }
    }
  }
  return rows;
}
export function parsePage(t) {
  const d = dom(t), opt = d.querySelector("[name=searchTypeCode] option[selected]");
  if (opt?.getAttribute("value") !== "C" || !text(opt).includes("화장품")) fail("Category");
  const total = Number(t.replace(/<[^>]*>/g, " ").match(/총\s*([\d,]+)\s*건/)?.[1]?.replaceAll(",", ""));
  const rows = [];
  for (const tr of d.querySelectorAll("table tbody tr")) {
    const c = [...tr.children].filter((n) => n.localName === "td");
    if (c.length !== 6) continue;
    const link = c[1].querySelector("a")?.outerHTML || "", id = link.match(/dispsApplySeq=(\d+)/)?.[1];
    if (!id || !link.includes("searchTypeCode=C")) fail("Notice");
    for (const n of tr.querySelectorAll(".s-th")) n.remove();
    const vals = c.slice(1).map((n) => clean(valueOfCell(n)));
    const row = { id, ...Object.fromEntries(fields.map((f, i) => [f, vals[i]])) };
    if (!row.company || !row.action || !valid(row.date) || !valid(row.until)) fail("Fields");
    rows.push(row);
  }
  if (!total || !rows.length) fail("Empty");
  return { total, rows };
}
export async function allNotices(get) {
  const records = new Map();
  let total;
  for (let p = 1; p <= 100; p++) {
    if (p > 1) await sleep(550);
    const page = parsePage(await get(base + "getList?searchTypeCode=C&page=" + p + "&limit=50"));
    total ??= page.total;
    if (total !== page.total) fail("Changed total");
    for (const r of page.rows) {
      if (records.has(r.id)) fail("Duplicate");
      records.set(r.id, r);
    }
    if (records.size === total) return records;
    if (records.size > total) break;
  }
  fail("Incomplete");
}
export { hosts, newsRows };
function valueOfCell(n) {
  if (n.nodeType === 3) return n.textContent;
  let out = "", lastText = false;
  for (const part of n.childNodes) {
    if (part.nodeType === 8) continue;
    const isText = part.nodeType === 3;
    if (!isText || !lastText) out += " ";
    out += valueOfCell(part);
    lastText = isText;
  }
  return out;
}
export function mergeSanctions(s, live, now) {
  const records = { ...s.records }, changes = [...s.changes];
  const snapshot = (r) => r ? Object.fromEntries(fields.map((k) => [k, r[k]])) : null;
  for (const [id, row] of live) {
    const prev = records[id],
      event = !prev
        ? "new"
        : prev.missing
        ? "returned"
        : fields.some((k) => row[k] !== prev[k])
        ? "changed"
        : "";
    if (s.last && event) changes.push({ event, id, at: now, before: snapshot(prev), after: snapshot(row) });
    records[id] = { ...row, first: prev?.first || now, lastSeen: now, revision: event ? now : prev.revision };
    if (prev?.details) records[id].details = prev.details;
  }
  for (const [id, row] of Object.entries(records)) {
    if (row.missing || live.has(id)) continue;
    records[id] = { ...row, missing: now, revision: now, lastSeen: row.lastSeen || s.last };
    changes.push({ event: "missing", id, at: now, before: snapshot(row), after: null });
  }
  return {
    ...s,
    records,
    changes,
    last: now,
    attempt: now,
    count: live.size,
    error: "",
    baseline: s.baseline || now,
  };
}
export function detail(t, row, now) {
  const keys = new Map([["위반내용", "violation"], ["근거법령", "law"], ["업체명", "company"], [
    "업종",
    "industry",
  ]]);
  const v = {};
  for (const tr of dom(t).querySelectorAll("table tr")) {
    const cells = [...tr.children];
    for (let i = 1; i < cells.length; i++) {
      const key = keys.get(text(cells[i - 1]).replace(/\s/g, ""));
      if (key && cells[i].localName === "td" && text(cells[i])) v[key] = clean(valueOfCell(cells[i]));
    }
  }
  const norm = (s) => s?.replace(/\s+|주식회사|\(주\)|㈜|유한회사|\(유\)/g, "").toLowerCase();
  if (
    !v.industry?.includes("화장품") || !v.violation || !norm(v.company) ||
    norm(v.company) !== norm(row.company)
  ) fail("Detail");
  return { ...v, at: now, revision: row.revision };
}
const safe = (e) =>
  /^(HTTP \d{3}|Timeout|Connection|Category|Notice|Fields|Empty|Changed total|Duplicate|Incomplete|Board|Size|Detail)$/
      .test(e.message)
    ? e.message
    : "Parse";
export async function collect(data, get = read, retry = false) {
  const { news } = data;
  let sanctions = data.sanctions;
  const now = stamp(), today = day(now), current = new Set(news.editions[today] || []);
  const keys = Object.keys(hosts).filter((k) =>
    !retry || news.status[k]?.error || day(news.status[k]?.last || "") !== today
  );
  const refresh = !retry || sanctions.error || day(sanctions.last || "") !== today;
  async function government() {
    if (refresh) {
      try {
        sanctions = mergeSanctions(sanctions, await allNotices(get), now);
      } catch (e) {
        sanctions = { ...sanctions, error: safe(e), attempt: now };
        return;
      }
    }
    const pending = Object.values(sanctions.records).filter((r) =>
      !r.missing && r.details?.at(-1)?.revision !== r.revision
    );
    const end = Date.now() + 40000;
    for (const r of pending.slice(0, 8)) {
      if (Date.now() > end) break;
      try {
        if (!/^\d{1,18}$/.test(r.id)) fail("Notice");
        await sleep(600);
        const v = detail(await get(base + "getItem?dispsApplySeq=" + r.id + "&searchTypeCode=C"), r, now);
        r.details = [...(r.details || []), v];
      } catch { /* retry on next pass without dropping old detail versions */ }
    }
  }
  const job = government();
  let publish = false;
  await Promise.all(keys.map(async (k) => {
    try {
      const rows = await newsRows(k, get);
      const unique = new Map(rows.map((v) => [v.url, v]));
      for (const [url, v] of unique) {
        const prev = news.items[url];
        news.items[url] = {
          title: clean(v.title).slice(0, 320),
          url,
          source: k,
          date: v.date && v.date <= today ? v.date : prev?.date || "",
          seen: prev?.seen || today,
          summary: v.summary || prev?.summary || "",
        };
        current.add(url);
      }
      news.status[k] = { count: unique.size, last: now, error: "" };
      if (unique.size) publish = true;
    } catch (e) {
      news.status[k] = { count: 0, last: news.status[k]?.last || "", error: safe(e) };
      for (
        const r of Object.values(news.items).filter((v) => v.source === k).sort((a, b) =>
          b.seen.localeCompare(a.seen)
        ).slice(0, 15)
      ) current.add(r.url);
    }
  }));
  if (keys.length) news.attempt = now;
  if (publish) {
    news.updated = now;
    news.published[today] = now;
    news.editions[today] = [...current].sort();
  }
  await job;
  return { news, sanctions };
}

// A random run ID issued by the scheduler is claimed exactly once. No inbound URLs or feed payloads.
async function rpc(name, params) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/stand_seoul_" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
    body: JSON.stringify(params),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    console.error(name, r.status);
    fail("RPC");
  }
  return await r.json();
}
if (Deno.env.get("SB_REGION")) {
  Deno.serve(async (req) => {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const body = await req.json().catch(() => null);
    const region = Deno.env.get("SB_REGION");
    if (region !== "ap-northeast-2") return Response.json({ region }, { status: 409 });
    try {
      if (
        body?.name === "Functions" &&
        req.headers.get("authorization") === "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
      ) {
        const configured = await rpc("configure", {
          origin_url: Deno.env.get("SUPABASE_URL"),
          public_jwt: Deno.env.get("SUPABASE_ANON_KEY"),
        });
        return Response.json({ region, configured });
      }
      const rid = body?.run;
      if (
        typeof rid !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(rid)
      ) return new Response(null, { status: 403 });
      const job = await rpc("claim", { rid });
      if (!job) return new Response(null, { status: 409 });
      const get = async (url) => {
        try {
          return await read(url);
        } catch (e) {
          if (url !== hosts.beautynury || e.message !== "Connection") throw e;
          return await rpc("beauty", { rid }) || fail("Connection");
        }
      };
      const feeds = await collect(job.feeds, get, job.retry);
      const result = await rpc("finish", { rid, feeds, region });
      return Response.json({ region, ok: !result.failed }, { status: result.failed ? 502 : 200 });
    } catch {
      return Response.json({ region, ok: false }, { status: 500 });
    }
  });
}
