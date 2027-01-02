import { PGlite } from "../web/node_modules/@electric-sql/pglite/dist/index.js";
import { readFileSync } from "node:fs";
const sql = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const db = new PGlite();
const stub = `create role anon; create role authenticated; create role service_role;
create schema stand_private; create schema cron;
create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
create table stand_private.alerts(event text primary key,body text);
create table public.stand_feeds(kind text primary key,payload jsonb,updated_at timestamptz default now());
`;
try {
  await db.exec(
    stub + `
create schema net;
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language sql as $$select 7::bigint$$;
`,
  );
  await db.exec(
    sql("seoul.sql").replace(/^create extension.*$/gm, "").replace(
      "t timestamp:=now() at time zone 'Asia/Seoul'",
      "t timestamp:=current_date+time '08:00'",
    ),
  );
  await db.exec(`
do $$begin
 assert not has_function_privilege('anon','public.stand_seoul_claim(uuid)','execute');
 assert not has_function_privilege('authenticated','public.stand_seoul_finish(uuid,jsonb,text)','execute');
 assert has_function_privilege('service_role','public.stand_seoul_claim(uuid)','execute');
end$$;
select public.stand_seoul_configure('https://aaaaaaaaaaaaaaaaaaaa.supabase.co','eyJ.a.b');
select stand_private.seoul_tick();
do $$begin assert not exists(select from stand_private.seoul_runs);end$$;
update stand_private.seoul_config set enabled=true;
select stand_private.seoul_tick();
select stand_private.seoul_tick();
do $$begin assert (select count(*) from stand_private.seoul_runs)=1;end$$;
`);
  const source = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : {
    news: {
      items: { u: {} },
      editions: {},
      status: Object.fromEntries(
        ["mfds", "kcia", "kcii", "geniepark", "cosmorning", "beautynury", "cosinkorea"].map(
          (k) => [k, { last: new Date().toISOString(), error: "" }],
        ),
      ),
    },
    sanctions: {
      records: { 1: { first: "a", revision: "b", details: [{ revision: "b" }] } },
      changes: [{ event: "new" }],
      count: 1,
      error: "",
      last: new Date().toISOString(),
    },
  };
  const live = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], "utf8")) : source;
  for (const kind of ["news", "sanctions"]) {
    await db.query("insert into public.stand_feeds(kind,payload) values($1,$2)", [kind, source[kind]]);
  }
  await db.exec(`do $$declare r uuid;begin
select id into strict r from stand_private.seoul_runs;
assert public.stand_seoul_claim(r) is not null;
assert public.stand_seoul_claim(r) is null;
begin perform public.stand_seoul_finish(r,'{}','ap-northeast-2');raise exception 'accepted bad data';
exception when others then if sqlerrm<>'Invalid snapshot' then raise;end if;end;
end$$;`);
  const finish = async (data) =>
    db.query(
      "select public.stand_seoul_finish(id,$1,'ap-northeast-2') as result from stand_private.seoul_runs",
      [data],
    );
  try {
    await finish({ ...live, sanctions: { ...live.sanctions, changes: [] } });
    throw Error("lost history");
  } catch (e) {
    if (e.message !== "History regression") throw e;
  }
  const ok = await finish(live);
  console.log("saved", ok.rows[0].result.count, ok.rows[0].result.failed);
  await db.exec(`update stand_private.seoul_runs set status='partial',started=now()-interval '61 minutes';
select stand_private.seoul_tick();
update stand_private.seoul_runs set started=now()-interval '5 minutes' where attempt=2;
select stand_private.seoul_tick();
do $$begin
 assert (select count(*) from stand_private.seoul_runs)=2;
 assert exists(select from stand_private.alerts where event like 'run/seoul/%');
end$$;`);
  console.log("Seoul queue, history, auth, retry and watchdog passed");
} catch (e) {
  console.error(e.message, e.position, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
