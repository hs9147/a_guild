"use client";

import { useState } from "react";
import type { WorkContributor, WorkResponse } from "@artist-guild/contracts";
import { WORK_MEDIUM_LABELS, localDateInput } from "./work-metadata";

export function WorkMetadataFields({ disabled, work }: { disabled: boolean; work?: WorkResponse | undefined }): React.JSX.Element {
  const [contributors, setContributors] = useState<WorkContributor[]>(work?.contributors ?? []);
  return (
    <>
      <label>작품 매체<select defaultValue={work?.medium ?? "unspecified"} disabled={disabled} name="medium">
        {Object.entries(WORK_MEDIUM_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <fieldset className="credit-fields" disabled={disabled}>
        <legend>참여 크레딧 · 선택</legend>
        <p className="field-help">표시명과 역할을 직접 기록합니다. 등록자와 창작자는 다를 수 있으며, 이 기록은 신원 확인·권리 귀속·지분 합의가 아닙니다.</p>
        {contributors.map((credit, index) => <div className="credit-row" key={index}>
          <label>표시명<input name="contributorName" maxLength={200} required value={credit.displayName} onChange={(event) => setContributors(contributors.map((item, i) => i === index ? { ...item, displayName: event.target.value } : item))} /></label>
          <label>역할<input name="contributorRole" maxLength={100} required placeholder="예: 디자인, 작곡, 연주, 믹싱" value={credit.role} onChange={(event) => setContributors(contributors.map((item, i) => i === index ? { ...item, role: event.target.value } : item))} /></label>
          <button type="button" aria-label={`참여 크레딧 ${index + 1} 삭제`} onClick={() => setContributors(contributors.filter((_, i) => i !== index))}>삭제</button>
        </div>)}
        <button disabled={disabled || contributors.length >= 50} type="button" onClick={() => setContributors([...contributors, { displayName: "", role: "" }])}>참여자 추가</button>
      </fieldset>
      <label>창작 시각 · 선택<input type="datetime-local" step="0.001" name="authoredAt" disabled={disabled} defaultValue={localDateInput(work?.authoredAt)} /></label>
      <label>최초 공개 시각 · 선택<input type="datetime-local" step="0.001" name="firstPublishedAt" disabled={disabled} defaultValue={localDateInput(work?.firstPublishedAt)} /></label>
      <label>공개 주소 · 선택<textarea name="publicationUrls" rows={3} maxLength={81940} disabled={disabled} defaultValue={work?.publicationUrls.join("\n") ?? ""} placeholder="포트폴리오·음원·영상의 HTTP(S) 주소를 한 줄에 하나씩, 최대 20개" /></label>
      <p className="field-help">시각은 현재 기기의 시간대로 입력합니다. 공개 시각과 주소는 사용자 기재이며 자동 확인되지 않습니다. 음원·영상은 기록과 외부 공개 주소를 지원하며, 파일 업로드·재생·음악/영상 유사도 탐지는 아직 지원하지 않습니다.</p>
    </>
  );
}
