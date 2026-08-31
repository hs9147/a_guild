import { createPostgresPool } from "../index.js";

/**
 * 두 데이터베이스의 **모양이 같은가.**
 *
 * ## 왜 필요한가 — 이중 기입에 검산이 없었다
 *
 * 이 저장소의 관례는 같은 변경을 두 번 적는 것이다: `CREATE TABLE` 상수가
 * 최종 모양을 한 번에 내고(빈 DB), 같은 것을 `ALTER` 마이그레이션이 한 번 더
 * 적는다(기존 DB). SQL 상수 78개 중 8개가 그렇게 고쳐졌다.
 *
 * **그런데 두 경로가 같은 결과를 내는지 아무도 확인하지 않았다.** `party_ref`가
 * 그 자리에서 갈렸다 — 앞쪽만 적고 뒤쪽을 빠뜨렸고, 배포 DB에는 손으로 넣은
 * `NOT NULL`이 있는데 코드에는 없어 **새로 세우면 운영보다 느슨한 스키마**가
 * 나왔다. 어느 쪽도 시험이 못 잡았다: **시험은 늘 빈 DB에서 시작하므로
 * `CREATE TABLE` 경로만 지난다.** `ALTER` 경로는 배포에서 처음 실행된다.
 *
 * ## 칸 순서는 보지 않는다
 *
 * `ALTER TABLE ADD COLUMN`으로 붙은 칸은 표의 **끝**에 서고, 같은 칸이
 * `CREATE TABLE` 안에 적히면 **가운데**에 선다. Postgres에서 그 순서는 뜻이
 * 없는데 `pg_dump` 대조에는 그대로 잡혀 진짜 차이를 가린다. 그래서
 * 카탈로그를 이름으로 정렬해 읽는다.
 *
 * ```
 * DRIFT_LEFT_URL=... DRIFT_RIGHT_URL=... pnpm db:schema-drift
 * ```
 */
const QUERIES: { name: string; sql: string }[] = [
  {
    name: "칸",
    sql: `select table_name || '.' || column_name || ' :: ' || data_type
              || ' null=' || is_nullable
              || ' default=' || coalesce(column_default, '-')
            from information_schema.columns
           where table_schema = 'public'
           order by 1`,
  },
  {
    // 제약은 **이름까지 본다.** 인라인 CHECK와 ALTER ADD CONSTRAINT는 이름이
    // 다르게 붙고, 그 차이가 곧 두 경로가 갈렸다는 신호다.
    name: "제약",
    sql: `select conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
            from pg_constraint
           where connamespace = 'public'::regnamespace
           order by 1`,
  },
  {
    name: "인덱스",
    sql: `select indexdef from pg_indexes where schemaname = 'public' order by 1`,
  },
  {
    // **트리거가 가장 조용히 빠진다.** IF NOT EXISTS로 감쌀 수 없어서 한쪽에만
    // 서기 쉽고, 없어도 아무 오류가 안 난다 — 지키던 것이 안 지켜질 뿐이다.
    name: "트리거",
    sql: `select pg_get_triggerdef(t.oid)
            from pg_trigger t
            join pg_class c on c.oid = t.tgrelid
            join pg_namespace n on n.oid = c.relnamespace
           where not t.tgisinternal and n.nspname = 'public'
           order by 1`,
  },
  {
    name: "함수",
    sql: `select pg_get_functiondef(p.oid)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
           order by 1`,
  },
];

const read = async (connectionString: string): Promise<Map<string, string[]>> => {
  const pool = createPostgresPool({ connectionString });
  try {
    const out = new Map<string, string[]>();
    for (const { name, sql } of QUERIES) {
      const { rows } = await pool.query<Record<string, string>>(sql);
      out.set(name, rows.map((row) => String(Object.values(row)[0] ?? "")));
    }
    return out;
  } finally {
    await pool.end();
  }
};

const left = process.env.DRIFT_LEFT_URL ?? process.argv[2];
const right = process.env.DRIFT_RIGHT_URL ?? process.argv[3];
if (!left || !right) {
  throw new Error(
    "DRIFT_LEFT_URL·DRIFT_RIGHT_URL(또는 인자 둘)이 필요하다. 왼쪽이 기준이다.",
  );
}

const [a, b] = await Promise.all([read(left), read(right)]);

let drifted = 0;
for (const { name } of QUERIES) {
  const onlyLeft = (a.get(name) ?? []).filter((line) => !(b.get(name) ?? []).includes(line));
  const onlyRight = (b.get(name) ?? []).filter((line) => !(a.get(name) ?? []).includes(line));
  if (onlyLeft.length === 0 && onlyRight.length === 0) {
    process.stdout.write(`✔ ${name} — 같다 (${(a.get(name) ?? []).length})\n`);
    continue;
  }
  drifted += onlyLeft.length + onlyRight.length;
  process.stdout.write(`\n✖ ${name}\n`);
  for (const line of onlyLeft) process.stdout.write(`  왼쪽에만  ${line}\n`);
  for (const line of onlyRight) process.stdout.write(`  오른쪽에만 ${line}\n`);
}

if (drifted > 0) {
  process.stdout.write(`\n${drifted}곳이 갈렸다.\n`);
  process.exit(1);
}
process.stdout.write("\n갈린 곳이 없다.\n");
