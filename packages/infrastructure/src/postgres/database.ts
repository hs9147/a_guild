import { Pool, type PoolConfig } from "pg";

export interface PostgresPoolOptions {
  connectionString: string;
  maxConnections?: number;
}

export function createPostgresPool(options: PostgresPoolOptions): Pool {
  const config: PoolConfig = {
    allowExitOnIdle: false,
    connectionString: options.connectionString,
    idleTimeoutMillis: 30_000,
    max: options.maxConnections ?? 10,
  };

  const pool = new Pool(config);

  // **유휴 연결이 서버 쪽에서 끊기면 그 오류는 풀이 낸다.**
  //
  // `pg`는 대여 중이 아닌 클라이언트의 오류를 Pool의 `error` 이벤트로 올린다.
  // 리스너가 없으면 Node가 그대로 던지고 **프로세스가 죽는다** — 잡을 `try`가
  // 어디에도 없다. 요청 하나가 실패하는 것이 아니라 서버가 사라진다.
  //
  // 2026-08-31에 계열 재시작으로 실측했다. 길드는 그때 살아남았지만 그것은
  // 설계가 달라서가 아니라 **그 순간 유휴 연결이 없었기 때문**이다
  // (`idleTimeoutMillis: 30_000`이 이미 회수한 뒤였다). society·mentor는 죽었다.
  //
  // **다시 던지지 않는다.** 풀은 끊긴 클라이언트를 스스로 버리고 다음 요청에
  // 새로 연결한다 — 여기서 할 일은 그런 일이 있었다고 남기는 것뿐이다.
  pool.on("error", (error: Error & { code?: string }) => {
    console.error(
      `[postgres] 유휴 연결 오류 — 버리고 계속한다: ${error.code ?? "?"} ${error.message}`,
    );
  });

  return pool;
}
