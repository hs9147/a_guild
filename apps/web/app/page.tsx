import { getDashboardData } from "../lib/api";
import { WorkForm } from "./work-form";
import { OperationsConsole } from "./operations-console";
import { SubscriptionPanel } from "./subscription-panel";
import { VaultUploadPanel } from "./vault-upload-panel";

const workspaceId =
  process.env.DEFAULT_WORKSPACE_ID ??
  "00000000-0000-4000-8000-000000000001";

export default async function HomePage() {
  const data = await getDashboardData(workspaceId);
  const activeCapabilities =
    data.capabilities?.capabilities.filter(
      (capability) => capability.status === "implemented",
    ).length ?? 0;
  const pendingDetections = data.detections.items.filter(
    (detection) =>
      detection.reviewStatus === "pending" ||
      detection.reviewStatus === "needs_review",
  );
  const openCases = data.cases.items.filter(
    (rightsCase) =>
      rightsCase.status !== "resolved" &&
      rightsCase.status !== "closed_no_action",
  );
  const workLimit = data.subscription?.limits.maxWorks;
  const workLimitReached =
    workLimit !== undefined &&
    (data.subscription?.usage.workCount ?? 0) >= workLimit;

  return (
    <main>
      <header className="site-header">
        <div>
          <p className="eyebrow">Creative Rights Workspace</p>
          <h1>Artist Guild</h1>
        </div>
        <span
          className={`status ${data.reachable ? "status-online" : "status-offline"}`}
        >
          {data.reachable ? "API 연결됨" : "API 연결 대기"}
        </span>
      </header>

      <section className="hero">
        <p className="eyebrow">Core Rights Workflow</p>
        <h2>작품의 기록에서 권리 활동까지, 한 흐름으로 연결합니다.</h2>
        <p>
          작품을 활성화하고 탐지 결과를 검토한 뒤, 무단 사용 의심 건을
          사건으로 전환하는 핵심 업무 규칙이 연결돼 있습니다.
        </p>
      </section>

      <section aria-label="개발 상태" className="metric-grid">
        <article>
          <span>등록 작품</span>
          <strong>{data.works.items.length}</strong>
        </article>
        <article>
          <span>검토 대기</span>
          <strong>{pendingDetections.length}</strong>
        </article>
        <article>
          <span>진행 사건</span>
          <strong>{openCases.length}</strong>
        </article>
        <article>
          <span>연결 모듈</span>
          <strong>{activeCapabilities}</strong>
        </article>
        <article>
          <span>API 상태</span>
          <strong>{data.health?.status === "ok" ? "정상" : "대기"}</strong>
        </article>
      </section>

      <SubscriptionPanel subscription={data.subscription} />

      <div className="content-grid">
        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Work Registry</p>
              <h2>새 작품</h2>
            </div>
            <span>Draft로 시작</span>
          </div>
          <WorkForm
            disabled={!data.reachable}
            minimumMonitoringIntervalMinutes={
              data.subscription?.limits.minimumMonitoringIntervalMinutes ??
              1_440
            }
            workLimitReached={workLimitReached}
            workspaceId={workspaceId}
          />
        </section>

        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Recent Works</p>
              <h2>최근 작품</h2>
            </div>
            <span>{data.works.items.length}개</span>
          </div>

          {data.works.items.length === 0 ? (
            <div className="empty-state">
              <p>아직 등록된 작품이 없습니다.</p>
              <span>
                API를 실행한 뒤 첫 작품을 등록하면 이곳에 표시됩니다.
              </span>
            </div>
          ) : (
            <ul className="work-list">
              {data.works.items.map((work) => (
                <li key={work.id}>
                  <div>
                    <strong>{work.title}</strong>
                    <span>{work.description ?? "설명 없음"}</span>
                  </div>
                  <span className="work-status">{work.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <VaultUploadPanel
        disabled={!data.reachable}
        files={data.vaultFiles}
        works={data.works.items}
        workspaceId={workspaceId}
      />

      <div className="content-grid rights-grid">
        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Monitoring Review</p>
              <h2>검토할 탐지 결과</h2>
            </div>
            <span>{pendingDetections.length}개</span>
          </div>

          {pendingDetections.length === 0 ? (
            <div className="empty-state">
              <p>검토 대기 중인 탐지 결과가 없습니다.</p>
              <span>활성 작품의 신규 탐지 결과가 이곳에 표시됩니다.</span>
            </div>
          ) : (
            <ul className="rights-list">
              {pendingDetections.map((detection) => (
                <li key={detection.id}>
                  <div>
                    <strong>{detection.domain}</strong>
                    <a href={detection.sourceUrl}>
                      {detection.sourceUrl}
                    </a>
                  </div>
                  <span>{formatMatchType(detection.matchType)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Case Management</p>
              <h2>진행 중 사건</h2>
            </div>
            <span>{openCases.length}개</span>
          </div>

          {openCases.length === 0 ? (
            <div className="empty-state">
              <p>진행 중인 사건이 없습니다.</p>
              <span>무단 사용 의심 결과를 사건으로 전환할 수 있습니다.</span>
            </div>
          ) : (
            <ul className="rights-list">
              {openCases.map((rightsCase) => (
                <li key={rightsCase.id}>
                  <div>
                    <strong>{rightsCase.title}</strong>
                    <span>{rightsCase.subjectUrl}</span>
                  </div>
                  <span>{formatCaseStatus(rightsCase.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="operations-heading">
        <p className="eyebrow">Operations Console</p>
        <h2>권리 운영 작업대</h2>
        <p>판정과 사건 전환, 계약 상태, 알림, 감사·데이터 이동을 같은 작업공간에서 처리합니다.</p>
      </section>
      <OperationsConsole
        cases={openCases}
        captureOperations={data.captureOperations}
        cryptographicOperations={data.cryptographicOperations}
        detections={pendingDetections}
        eventOperations={data.eventOperations}
        licenses={data.licenses.items}
        notifications={data.notifications.items}
        preference={data.notificationPreference}
        retentionPolicies={data.retentionPolicies.items}
        reachable={data.reachable}
        workspaceId={workspaceId}
      />

      <section className="roadmap">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Module Boundaries</p>
            <h2>확장 순서</h2>
          </div>
        </div>
        <ol>
          <li>
            <span>01</span>
            <strong>Work Registry</strong>
            <p>작품·작업공간·상태</p>
          </li>
          <li>
            <span>02</span>
            <strong>Vault</strong>
            <p>원본·버전·무결성</p>
          </li>
          <li>
            <span>03</span>
            <strong>Monitoring</strong>
            <p>탐지·중복 제거·판정</p>
          </li>
          <li>
            <span>04</span>
            <strong>Case & License</strong>
            <p>대응·문서·이용 조건</p>
          </li>
        </ol>
      </section>
    </main>
  );
}

function formatMatchType(matchType: string): string {
  return {
    exact: "정확 일치",
    partial: "부분 일치",
    similar: "유사 이미지",
  }[matchType] ?? matchType;
}

function formatCaseStatus(status: string): string {
  return {
    contact_prepared: "연락 준비",
    new: "신규",
    reviewing: "검토 중",
    sent: "발송 완료",
    waiting: "응답 대기",
  }[status] ?? status;
}
