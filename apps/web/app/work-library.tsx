import type { WorkResponse } from "@artist-guild/contracts";
import { WorkForm } from "./work-form";
import { WORK_MEDIUM_LABELS } from "./work-metadata";

export function WorkLibrary({ works, disabled, workspaceId }: {
  works: WorkResponse[]; disabled: boolean; workspaceId: string;
}): React.JSX.Element {
  if (!works.length) return <div className="empty-state"><p>아직 등록된 작품이 없습니다.</p><span>의뢰나 계약 없이 첫 작품의 창작 기록부터 남겨 보세요.</span></div>;
  return <div className="work-library">{works.map((work) => <article className="work-card" key={work.id}>
    <div className="section-heading"><h3>{work.title}</h3><span className="work-status">{({ draft: "등록 초안", active: "활성", archived: "보관" })[work.status]}</span></div>
    <p>{WORK_MEDIUM_LABELS[work.medium] ?? "미지정"} · 기록 {work.currentRevisionNumber}판</p>
    <p>{work.description ?? "설명 미기재"}</p>
    <p className="field-help">참여 크레딧 · 사용자 기재</p>
    {(work.contributors ?? []).length ? <ul>{work.contributors.map((credit, index) => <li key={index}>{credit.displayName} · {credit.role}</li>)}</ul> : <p>참여자 미기재</p>}
    <dl className="work-facts">
      <dt>창작 시각 · 사용자 기재</dt><dd>{work.authoredAt ?? "미기재"}</dd>
      <dt>최초 공개 시각 · 사용자 기재</dt><dd>{work.firstPublishedAt ?? "미기재"}</dd>
      <dt>등록 주체 · 인증 식별자</dt><dd>{work.createdBySubject}</dd>
      <dt>서버 등록 시각</dt><dd>{work.createdAt}</dd>
    </dl>
    <p className="field-help">시각은 UTC로 표시합니다. 등록 주체는 창작자·권리자를 뜻하지 않습니다.</p>
    {work.publicationUrls.length ? <ul>{work.publicationUrls.map((url) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{url}</a></li>)}</ul> : <p>공개 주소 미기재 · 미공개 여부를 단정하지 않습니다.</p>}
    <details><summary>작품 기록 수정</summary><WorkForm key={`${work.id}-${work.currentRevisionNumber}`} disabled={disabled} minimumMonitoringIntervalMinutes={1440} workLimitReached={false} workspaceId={workspaceId} work={work} /></details>
    <details><summary>변경 이력 {work.revisions.length}건</summary><ol className="work-history">{[...work.revisions].reverse().map((revision) => <li key={revision.revisionNumber}>
      <strong>{revision.revisionNumber}판 · {revision.title}</strong>
      <p>{WORK_MEDIUM_LABELS[revision.medium] ?? "미지정"} · {revision.changedAt} · 기록자 {revision.changedBySubject}</p>
      <p>{revision.description ?? "설명 미기재"}</p>
      <p>{revision.contributors?.map((credit) => `${credit.displayName} (${credit.role})`).join(" · ") || "참여자 미기재"}</p>
      <p>창작: {revision.authoredAt ?? "미기재"} / 최초 공개: {revision.firstPublishedAt ?? "미기재"}</p>
      <p>공개 주소: {revision.publicationUrls.join(" · ") || "미기재"}</p>
    </li>)}</ol></details>
  </article>)}</div>;
}
