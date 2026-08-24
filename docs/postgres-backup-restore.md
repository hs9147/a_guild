# PostgreSQL 백업·복구 운영

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-12 |
| 물리 백업 | AWS Backup vault 복구 지점과 작업공간 삭제 증명 |
| 논리 백업 | `pg_dump` custom format, SHA-256 sidecar |
| 복구 검증 | 빈 대상 강제, checksum·archive·migration·핵심 테이블·FORCE RLS 검사 |

## 역할 경계

- `MIGRATION_DATABASE_URL`: 스키마 소유 및 migration/restore 전용 역할
- `DATABASE_URL`: API·Worker·Scheduler의 개별 LOGIN 역할
- production 애플리케이션은 `RUN_DATABASE_MIGRATIONS=true`를 거부한다.
- runtime 시작 시 SUPERUSER, BYPASSRLS, CREATEDB, CREATEROLE, REPLICATION 또는 public schema CREATE 권한이 있으면 실패한다.

047은 `artist_guild_runtime`과 API·Worker·Scheduler NOLOGIN 구성 역할을 만들고 DML·sequence 권한과 이후 생성 객체의 default privilege를 설정한다. 실제 LOGIN 역할은 다음처럼 별도 생성한다. 비밀번호는 shell history 대신 secret injection으로 전달한다.

```bash
MIGRATION_DATABASE_URL='postgresql://migration@db/artist_guild' \
DATABASE_EXPECTED_MIGRATION_ROLE=artist_guild_migration \
RUNTIME_DATABASE_COMPONENT=api \
RUNTIME_DATABASE_ROLE=artist_guild_api_prod \
RUNTIME_DATABASE_PASSWORD="$INJECTED_DATABASE_PASSWORD" \
pnpm db:provision-runtime-role
```

각 애플리케이션에는 자신의 역할을 고정한다.

```bash
DATABASE_EXPECTED_RUNTIME_ROLE=artist_guild_api_prod
VERIFY_DATABASE_RUNTIME_ROLE=true
```

## 논리 백업

백업 대상 경로는 암호화된 운영 volume이어야 한다. 스크립트는 파일 권한을 `umask 077`로 제한하지만 저장 장치 암호화를 대신하지 않는다.

```bash
BACKUP_DATABASE_URL='postgresql://backup_reader@db/artist_guild' \
BACKUP_OUTPUT_PATH='/secure-backups/artist-guild-2026-08-12.dump' \
./scripts/postgres-backup.sh
```

기존 파일은 기본적으로 덮어쓰지 않는다. 승인된 동일 경로 교체만 `ALLOW_BACKUP_OVERWRITE=true`로 실행한다. `.dump.sha256`을 dump와 별도 장애 영역에도 복제한다.

## 복구 연습

대상 데이터베이스는 미리 생성하되 public user table이 하나라도 있으면 스크립트가 중단된다. 기존 운영 DB에 직접 실행하지 않는다.

```bash
RESTORE_DATABASE_URL='postgresql://migration@db/artist_guild_restore_drill' \
BACKUP_INPUT_PATH='/secure-backups/artist-guild-2026-08-12.dump' \
./scripts/postgres-restore-verify.sh
```

검증 순서:

1. SHA-256 sidecar와 dump 본문 일치
2. `pg_restore --list` archive 구조 검증
3. 복구 대상 public table 0개 확인
4. `--exit-on-error --no-owner --no-privileges` 복원
5. migration 명령으로 누락 migration과 cluster-global runtime 역할 복구
6. migration 수·최신 ID, 핵심 테이블 8개, 작업공간 업무 테이블 FORCE RLS 확인

연습 후에는 복구 DB에서 API read-only smoke test와 표본 증거 package·라이선스 문서 해시 재검증을 수행한다. 분기별로 RPO/RTO, 시작·완료 시각, dump SHA-256, 최신 migration, 검증 결과와 폐기 시각을 운영 감사 원장에 기록한다.

## 실패 대응

- checksum 불일치: 복구 금지, 복제본과 원본 백업 작업 조사
- archive 오류: 해당 백업 격리, 직전 정상 복구 지점 사용
- migration 실패: 대상 복구 DB 폐기 후 원인 수정, 같은 DB 위에서 수동 진행 금지
- RLS 실패: 서비스 연결 금지, 047과 runtime 역할 membership 재적용
- 목표 RTO 초과: 데이터 크기·network·parallel restore 측정 후 복구 계획 갱신
