"use client";

import type { CaseCaptureOperationsStatusResponse, CryptographicOperationsStatusResponse, DetectionResponse, LicenseResponse, NotificationPreferenceResponse, NotificationResponse, RightsCaseResponse, WorkspaceRetentionPolicyResponse } from "@artist-guild/contracts";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import type { EventOperationsStatus } from "../lib/api";
import {
  captureAlertLabel,
  captureCleanupLabel,
} from "./capture-operations-view";
import {
  cryptographicAlertLabel,
  cryptographicServiceLabel,
} from "./cryptographic-operations-view";

interface Props {
  cases: RightsCaseResponse[];
  captureOperations: CaseCaptureOperationsStatusResponse | null;
  cryptographicOperations: CryptographicOperationsStatusResponse | null;
  detections: DetectionResponse[];
  eventOperations: EventOperationsStatus | null;
  licenses: LicenseResponse[];
  notifications: NotificationResponse[];
  preference: NotificationPreferenceResponse | null;
  reachable: boolean;
  retentionPolicies: WorkspaceRetentionPolicyResponse[];
  workspaceId: string;
}

export function OperationsConsole(props: Props) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setToken(sessionStorage.getItem("artist-guild-access-token") ?? ""), []);

  const headers = (json = true) => {
    const value: Record<string, string> = { "x-workspace-id": props.workspaceId };
    const developmentSubject = process.env.NEXT_PUBLIC_DEVELOPMENT_SUBJECT;
    if (json) value["content-type"] = "application/json";
    if (token.trim()) value.authorization = `Bearer ${token.trim()}`;
    else if (developmentSubject) value["x-development-subject"] = developmentSubject;
    if (!token.trim() && developmentSubject) {
      value["x-development-authenticated-at"] = new Date().toISOString();
      value["x-development-authentication-methods"] = "mfa";
    }
    return value;
  };
  const mutate = async (key: string, path: string, method: string, body?: unknown) => {
    setBusy(key); setMessage("");
    try {
      const response = await fetch(`/backend${path}`, {
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        headers: headers(),
        method,
      });
      if (!response.ok) throw new Error(String(response.status));
      setMessage("변경 사항을 저장했습니다."); router.refresh();
    } catch { setMessage("요청에 실패했습니다. 권한과 API 연결을 확인해 주세요."); }
    finally { setBusy(null); }
  };
  const download = async (kind: "audit" | "data") => {
    setBusy(kind); setMessage("");
    const now = new Date(); const from = new Date(now.getTime() - 30 * 86_400_000);
    const path = kind === "audit" ? `/v1/audit-events/export.ndjson?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(now.toISOString())}` : "/v1/exports/workspace-data.ndjson";
    try {
      const response = await fetch(`/backend${path}`, { headers: headers(false) });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = url;
      anchor.download = dispositionFileName(response.headers.get("content-disposition")) ?? `${kind}-${now.toISOString().slice(0, 10)}.ndjson`;
      anchor.click(); URL.revokeObjectURL(url); setMessage("내보내기 파일을 생성했습니다.");
    } catch { setMessage("내보내기에 실패했습니다. Owner 또는 Admin 권한을 확인해 주세요."); }
    finally { setBusy(null); }
  };
  const savePreference = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    await mutate("preference", "/v1/notification-preferences/me", "PUT", {
      detectionCreatedEmail: form.get("detectionCreatedEmail") === "on",
      detectionCreatedInApp: form.get("detectionCreatedInApp") === "on",
      email: String(form.get("email") ?? "").trim() || null,
      licenseExpiryEmail: form.get("licenseExpiryEmail") === "on",
      licenseExpiryInApp: form.get("licenseExpiryInApp") === "on",
      licenseExpiryLeadDays: Number(form.get("leadDays")),
    });
  };
  const saveRetentionPolicy = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    await mutate("retention-policy", `/v1/workspaces/${encodeURIComponent(props.workspaceId)}/retention-policies`, "POST", {
      activeLicenseRetentionDays: Number(form.get("activeLicenseDays")),
      changeReason: String(form.get("changeReason") ?? "").trim(),
      confirmation: String(form.get("confirmation") ?? ""),
      evidencePackageRetentionDays: Number(form.get("evidenceDays")),
      licenseDocumentRetentionDays: Number(form.get("licenseDocumentDays")),
      version: String(form.get("policyVersion") ?? "").trim(),
    });
  };

  return <>
    <section className="panel operations-panel" aria-labelledby="access-title">
      <div className="section-heading"><div><p className="eyebrow">Secure session</p><h2 id="access-title">API 접근</h2></div><span>{token ? "OIDC 토큰 사용" : "개발 모드"}</span></div>
      <div className="token-row"><label>Bearer 토큰<input aria-label="Bearer 토큰" onChange={(event) => setToken(event.target.value)} placeholder="OIDC 환경에서만 입력" type="password" value={token} /></label><button onClick={() => { sessionStorage.setItem("artist-guild-access-token", token.trim()); setMessage("이 브라우저 탭의 토큰을 저장했습니다."); }} type="button">세션 저장</button></div>
    </section>
    <div className="content-grid operations-grid">
      <section className="panel"><div className="section-heading"><div><p className="eyebrow">Data control</p><h2>감사·이동권</h2></div><span>SHA-256 검증</span></div><div className="button-stack"><button disabled={!props.reachable || busy !== null} onClick={() => void download("audit")} type="button">최근 30일 감사 기록</button><button disabled={!props.reachable || busy !== null} onClick={() => void download("data")} type="button">전체 데이터 내보내기</button></div></section>
      <section className="panel"><div className="section-heading"><div><p className="eyebrow">Notification settings</p><h2>알림 설정</h2></div></div><form className="preference-form" onSubmit={(event) => void savePreference(event)}><label>이메일<input defaultValue={props.preference?.email ?? ""} name="email" type="email" /></label><label>만료 사전 알림일<input defaultValue={props.preference?.licenseExpiryLeadDays ?? 30} max={90} min={1} name="leadDays" type="number" /></label><label className="check"><input defaultChecked={props.preference?.detectionCreatedInApp ?? true} name="detectionCreatedInApp" type="checkbox" />신규 탐지 인앱 알림</label><label className="check"><input defaultChecked={props.preference?.detectionCreatedEmail ?? false} name="detectionCreatedEmail" type="checkbox" />신규 탐지 이메일 알림</label><label className="check"><input defaultChecked={props.preference?.licenseExpiryInApp ?? true} name="licenseExpiryInApp" type="checkbox" />만료 인앱 알림</label><label className="check"><input defaultChecked={props.preference?.licenseExpiryEmail ?? false} name="licenseExpiryEmail" type="checkbox" />만료 이메일 알림</label><button disabled={busy !== null} type="submit">설정 저장</button></form></section>
    </div>
    <section className="panel"><div className="section-heading"><div><p className="eyebrow">Retention governance</p><h2>보존 정책 승인</h2></div><span>{props.retentionPolicies[0] ? `${props.retentionPolicies[0].version} · r${props.retentionPolicies[0].revision}` : "미승인"}</span></div><form className="preference-form" onSubmit={(event) => void saveRetentionPolicy(event)}><label>정책 버전<input defaultValue={props.retentionPolicies[0]?.version ?? "retention-v1"} name="policyVersion" required /></label><label>계약 보존일<input defaultValue={props.retentionPolicies[0]?.activeLicenseRetentionDays ?? 2555} max={36500} min={1} name="activeLicenseDays" type="number" /></label><label>증거 패키지 보존일<input defaultValue={props.retentionPolicies[0]?.evidencePackageRetentionDays ?? 3650} max={36500} min={1} name="evidenceDays" type="number" /></label><label>라이선스 문서 보존일<input defaultValue={props.retentionPolicies[0]?.licenseDocumentRetentionDays ?? 2555} max={36500} min={1} name="licenseDocumentDays" type="number" /></label><label>변경 사유<input name="changeReason" required /></label><label>작업공간 ID 확인<input name="confirmation" placeholder={props.workspaceId} required /></label><button disabled={busy !== null || !props.reachable} type="submit">강화 인증으로 정책 승인</button></form></section>
    <section className="panel event-health"><div className="section-heading"><div><p className="eyebrow">Event health</p><h2>메시지 지연</h2></div><span className={`health-${props.eventOperations?.alerts.status ?? "unknown"}`}>{props.eventOperations?.alerts.status ?? "연결 대기"}</span></div><div className="event-metrics"><div><span>Outbox 대기</span><strong>{props.eventOperations?.outbox.pending ?? "—"}</strong></div><div><span>Inbox 처리 중</span><strong>{props.eventOperations?.inbox.processing ?? "—"}</strong></div><div><span>실패</span><strong>{(props.eventOperations?.outbox.failed ?? 0) + (props.eventOperations?.inbox.failed ?? 0)}</strong></div><div><span>최고 지연</span><strong>{formatDelay(Math.max(props.eventOperations?.delays.outboxOldestMs ?? 0, props.eventOperations?.delays.inboxOldestMs ?? 0))}</strong></div></div></section>
    <section className="panel event-health" aria-labelledby="capture-health-title">
      <div className="section-heading">
        <div><p className="eyebrow">Capture health</p><h2 id="capture-health-title">캡처 처리·정리</h2></div>
        <span className={`health-${props.captureOperations?.alerts.status ?? "unknown"}`}>{props.captureOperations?.alerts.status ?? "연결 대기"}</span>
      </div>
      <div className="event-metrics">
        <div><span>처리 대기</span><strong>{props.captureOperations?.counts.requested ?? "—"}</strong></div>
        <div><span>최근 성공</span><strong>{props.captureOperations?.counts.capturedRecent ?? "—"}</strong></div>
        <div><span>최근 실패</span><strong>{props.captureOperations?.counts.failedRecent ?? "—"}</strong></div>
        <div><span>최고 지연</span><strong>{formatDelay(props.captureOperations?.delays.oldestRequestedMs ?? 0)}</strong></div>
      </div>
      <div className="capture-cleanup-summary">
        <span>고아 객체 정리</span>
        <strong>{captureCleanupLabel(props.captureOperations?.cleanup.latest ?? null)}</strong>
      </div>
      {props.captureOperations && props.captureOperations.alerts.reasons.length > 0 && (
        <ul className="capture-alert-list" aria-label="캡처 운영 경보">
          {props.captureOperations.alerts.reasons.map((reason) => (
            <li key={reason}>{captureAlertLabel(reason)}</li>
          ))}
        </ul>
      )}
    </section>
    <section className="panel event-health" aria-labelledby="cryptographic-health-title">
      <div className="section-heading">
        <div><p className="eyebrow">Cryptographic services</p><h2 id="cryptographic-health-title">KMS·독립 TSA</h2></div>
        <span className={`health-${props.cryptographicOperations?.alerts.status ?? "unknown"}`}>{props.cryptographicOperations?.alerts.status ?? "연결 대기"}</span>
      </div>
      <div className="event-metrics">
        {(["kms", "tsa"] as const).map((serviceName) => {
          const service = props.cryptographicOperations?.services[serviceName];
          return <div key={serviceName}>
            <span>{serviceName.toUpperCase()} · {service ? cryptographicServiceLabel(service) : "—"}</span>
            <strong>{service ? `${service.counts.failed}/${service.counts.attempted} 실패` : "—"}</strong>
            <small>{service ? `평균 ${formatMilliseconds(service.latency.averageMs)} · 최대 ${formatMilliseconds(service.latency.maximumMs)}` : "측정 없음"}</small>
          </div>;
        })}
      </div>
      {props.cryptographicOperations && props.cryptographicOperations.alerts.reasons.length > 0 && (
        <ul className="capture-alert-list" aria-label="암호 서비스 운영 경보">
          {props.cryptographicOperations.alerts.reasons.map((reason) => (
            <li key={reason}>{cryptographicAlertLabel(reason)}</li>
          ))}
        </ul>
      )}
    </section>
    <div className="content-grid operations-grid">
      <section className="panel"><div className="section-heading"><div><p className="eyebrow">Rights decisions</p><h2>탐지 판정</h2></div><span>{props.detections.length}개</span></div><ul className="action-list">{props.detections.length === 0 ? <li className="empty-row">대기 중인 탐지가 없습니다.</li> : props.detections.map((item) => <li key={item.id}><div><strong>{item.domain}</strong><span>{item.sourceUrl}</span></div><div className="inline-actions"><button disabled={busy !== null} onClick={() => void mutate(`authorized-${item.id}`, `/v1/detections/${encodeURIComponent(item.id)}/review`, "PATCH", { status: "authorized" })}>허가됨</button><button disabled={busy !== null} onClick={() => void mutate(`suspected-${item.id}`, `/v1/detections/${encodeURIComponent(item.id)}/review`, "PATCH", { status: "suspected_infringement" })}>침해 의심</button><button disabled={busy !== null} onClick={() => void mutate(`case-${item.id}`, "/v1/cases", "POST", { detectionId: item.id })}>사건 전환</button></div></li>)}</ul></section>
      <section className="panel"><div className="section-heading"><div><p className="eyebrow">Case workflow</p><h2>사건 처리</h2></div><span>{props.cases.length}개</span></div><ul className="action-list">{props.cases.length === 0 ? <li className="empty-row">진행 중인 사건이 없습니다.</li> : props.cases.map((item) => <li key={item.id}><div><strong>{item.title}</strong><span>{item.status}</span></div><select aria-label={`${item.title} 상태`} disabled={busy !== null} onChange={(event) => void mutate(`case-status-${item.id}`, `/v1/cases/${encodeURIComponent(item.id)}/status`, "PATCH", { status: event.target.value })} value={item.status}>{["new","reviewing","contact_prepared","sent","waiting","resolved","closed_no_action"].map((status) => <option key={status}>{status}</option>)}</select></li>)}</ul></section>
    </div>
    <div className="content-grid operations-grid">
      <section className="panel"><div className="section-heading"><div><p className="eyebrow">License control</p><h2>라이선스</h2></div><span>{props.licenses.length}개</span></div><ul className="action-list">{props.licenses.length === 0 ? <li className="empty-row">라이선스가 없습니다.</li> : props.licenses.map((item) => <li key={item.id}><div><strong>{item.buyerName}</strong><span>{item.status} · {new Date(item.validUntil).toLocaleDateString("ko-KR")}</span></div><div className="inline-actions">{item.status === "draft" && <button onClick={() => void mutate(`issue-${item.id}`, `/v1/licenses/${encodeURIComponent(item.id)}/status`, "PATCH", { status: "issued" })}>발급</button>}{item.status === "issued" && <button onClick={() => void mutate(`accept-${item.id}`, `/v1/licenses/${encodeURIComponent(item.id)}/status`, "PATCH", { status: "accepted" })}>수락 처리</button>}{item.status !== "revoked" && <button className="danger" onClick={() => void mutate(`revoke-${item.id}`, `/v1/licenses/${encodeURIComponent(item.id)}/status`, "PATCH", { note: "운영 UI에서 취소", status: "revoked" })}>취소</button>}</div></li>)}</ul></section>
      <section className="panel"><div className="section-heading"><div><p className="eyebrow">Inbox</p><h2>알림</h2></div><span>{props.notifications.filter((item) => !item.readAt).length}개 읽지 않음</span></div><ul className="action-list">{props.notifications.length === 0 ? <li className="empty-row">도착한 알림이 없습니다.</li> : props.notifications.map((item) => <li key={item.id}><div><strong>{item.title}</strong><span>{item.resolution ? "갱신으로 해소됨" : item.body}</span></div>{!item.readAt && <button onClick={() => void mutate(`read-${item.id}`, `/v1/notifications/${encodeURIComponent(item.id)}/read`, "POST")}>읽음</button>}</li>)}</ul></section>
    </div>
    <p className="operation-message" aria-live="polite">{message}</p>
  </>;
}

function dispositionFileName(value: string | null): string | null { const match = value?.match(/filename="([^"]+)"/u); return match?.[1] ?? null; }
function formatDelay(milliseconds: number): string { if (milliseconds < 1_000) return "0초"; if (milliseconds < 60_000) return `${Math.floor(milliseconds / 1_000)}초`; return `${Math.floor(milliseconds / 60_000)}분`; }
function formatMilliseconds(milliseconds: number): string { return milliseconds < 1_000 ? `${Math.round(milliseconds)}ms` : `${(milliseconds / 1_000).toFixed(1)}초`; }
