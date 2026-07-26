import type { Pool, PoolClient } from "pg";

export async function withWorkspaceTransaction<TResult>(
  pool: Pool,
  workspaceId: string,
  action: (client: PoolClient) => Promise<TResult>,
): Promise<TResult> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.workspace_id', $1, true)",
      [workspaceId],
    );
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
