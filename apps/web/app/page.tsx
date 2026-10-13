import { getDashboardData } from "../lib/api";
import { WorkForm } from "./work-form";
import { OperationsConsole } from "./operations-console";
import { SubscriptionPanel } from "./subscription-panel";
import { VaultUploadPanel } from "./vault-upload-panel";
import { WorkLibrary } from "./work-library";

const workspaceId =
  process.env.DEFAULT_WORKSPACE_ID ??
  "00000000-0000-4000-8000-000000000001";

export default async function HomePage() {
  const data = await getDashboardData(workspaceId);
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
          <p className="eyebrow">Independent Media Artists</p>
          <h1>Artist Guild</h1>
        </div>
        <span
          className={`status ${data.reachable ? "status-online" : "status-offline"}`}
        >
          {data.reachable ? "API 연결됨" : "API 연결 대기"}
        </span>
      </header>

      <section className="hero">
        <p className="eyebrow">Your Work, Your Creative Record</p>
        <h2>당신의 창작을, 작품의 기록으로 이어갑니다.</h2>
        <p>
          디자인·음악·영상, 매체가 달라도 작품이 시작점입니다.
          의뢰나 계약 없이 작품과 참여 크레딧, 창작·공개 이력을 기록하세요.
          원본 보관과 사용 허락, 이미지 권리 관리는 필요할 때 이어갑니다.
        </p>
      </section>

      <section aria-label="현재 불러온 작품과 권리 활동" className="metric-grid">
        <article>
          <span>현재 목록의 작품</span>
          <strong>{data.works.items.length}</strong>
        </article>
        <article>
          <span>크레딧 기록 작품</span>
          <strong>{data.works.items.filter((work) => work.contributors?.length > 0).length}</strong>
        </article>
        <article>
          <span>원본 등록 작품</span>
          <strong>{new Set(data.vaultFiles.filter((file) => file.fileKind === "source").map((file) => file.workId)).size}</strong>
        </article>
        <article>
          <span>공개 주소 기록 작품</span>
          <strong>{data.works.items.filter((work) => work.publicationUrls.length > 0).length}</strong>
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
            <span>의뢰·계약 없이 등록</span>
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

          <WorkLibrary works={data.works.items} disabled={!data.reachable} workspaceId={workspaceId} />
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
              <h2>검토할 이미지 탐지 결과</h2>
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
        <p>필요할 때 이미지 탐지와 사건 대응, 작품 사용 허락·알림·기록 다운로드를 이용합니다. 사용 허락은 의뢰나 납품 절차가 아닙니다.</p>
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
            <h2>작품에서 이어지는 기능</h2>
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
