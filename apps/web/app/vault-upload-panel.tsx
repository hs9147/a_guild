"use client";

import type {
  CreateVaultUploadResponse,
  VaultFileResponse,
  VaultFileVisibility,
  WorkResponse,
} from "@artist-guild/contracts";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import {
  MAX_VAULT_FILE_SIZE_BYTES,
  resolveVaultUploadUrl,
  sha256Hex,
  VAULT_ACCEPTED_CONTENT_TYPES,
  vaultContentType,
} from "./vault-upload";

interface VaultUploadPanelProps {
  disabled: boolean;
  files: VaultFileResponse[];
  works: WorkResponse[];
  workspaceId: string;
}

export function VaultUploadPanel(props: VaultUploadPanelProps): React.JSX.Element {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const uploadableWorks = props.works.filter((work) => work.status !== "archived");

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setBusy(true);
    setMessage("파일 SHA-256을 계산하고 있습니다…");
    try {
      const form = new FormData(formElement);
      const file = form.get("file");
      const workId = String(form.get("workId") ?? "");
      const visibility = String(form.get("visibility") ?? "private") as VaultFileVisibility;
      if (!(file instanceof File) || file.size === 0) {
        throw new Error("업로드할 파일을 선택해 주세요.");
      }
      if (file.size > MAX_VAULT_FILE_SIZE_BYTES) {
        throw new Error("파일은 100MiB 이하여야 합니다.");
      }
      const contentType = vaultContentType(file);
      const clientSha256 = await sha256Hex(await file.arrayBuffer());
      const authHeaders = browserApiHeaders(props.workspaceId);
      setMessage("보안 업로드 주소를 준비하고 있습니다…");
      const createdResponse = await fetch(
        `/backend/v1/works/${encodeURIComponent(workId)}/uploads`,
        {
          body: JSON.stringify({
            clientSha256,
            contentType,
            fileKind: "source",
            fileName: file.name,
            sizeBytes: file.size,
            visibility,
          }),
          headers: { ...authHeaders, "content-type": "application/json" },
          method: "POST",
        },
      );
      if (!createdResponse.ok) throw await responseError(createdResponse);
      const created = await createdResponse.json() as CreateVaultUploadResponse;
      const targetUrl = resolveVaultUploadUrl(created.target.url);
      const targetHeaders = new Headers(created.target.headers);
      if (created.target.url.startsWith("/")) {
        for (const [key, value] of Object.entries(authHeaders)) {
          targetHeaders.set(key, value);
        }
      }
      setMessage("원본 파일을 전송하고 있습니다…");
      const putResponse = await fetch(targetUrl, {
        body: file,
        headers: targetHeaders,
        method: created.target.method,
      });
      if (!putResponse.ok) throw await responseError(putResponse);
      setMessage("업로드 무결성을 확인하고 있습니다…");
      const completedResponse = await fetch(
        `/backend/v1/vault/uploads/${encodeURIComponent(created.file.id)}/complete`,
        { headers: authHeaders, method: "POST" },
      );
      if (!completedResponse.ok) throw await responseError(completedResponse);
      const completed = await completedResponse.json() as VaultFileResponse;
      setMessage(
        completed.status === "quarantined"
          ? "업로드를 완료했습니다. 악성·형식 검사를 진행합니다."
          : completed.status === "rejected"
            ? `파일이 거부되었습니다: ${completed.failureCode ?? "검증 실패"}`
            : `업로드 상태: ${formatVaultStatus(completed.status)}`,
      );
      formElement.reset();
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "파일 업로드에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel vault-panel">
      <div className="section-heading">
        <div><p className="eyebrow">Original Vault</p><h2>원본 업로드</h2></div>
        <span>SHA-256 · 최대 100MiB</span>
      </div>
      <form className="vault-upload-form" onSubmit={(event) => void onSubmit(event)}>
        <label>작품<select disabled={props.disabled || busy || uploadableWorks.length === 0} name="workId" required>{uploadableWorks.map((work) => <option key={work.id} value={work.id}>{work.title}</option>)}</select></label>
        <label>공개 범위<select defaultValue="private" disabled={props.disabled || busy} name="visibility"><option value="private">비공개</option><option value="monitoring">이미지 모니터링 허용</option><option value="public">공개 파생본 허용</option></select></label>
        <label className="vault-file-input">원본 파일<input accept={VAULT_ACCEPTED_CONTENT_TYPES.join(",")} disabled={props.disabled || busy || uploadableWorks.length === 0} name="file" required type="file" /></label>
        <button disabled={props.disabled || busy || uploadableWorks.length === 0} type="submit">{busy ? "처리 중…" : "원본 업로드"}</button>
      </form>
      <p className="field-help">지원 원본: PDF·JPEG·PNG·WebP·TIFF·제한 PSD. 음원·영상 파일 업로드는 미지원입니다. 음악 작품의 커버 이미지나 악보 PDF는 보관할 수 있지만 음원 원본 보관을 대신하지 않습니다.</p>
      <p className="vault-message" aria-live="polite">{uploadableWorks.length === 0 ? "업로드할 수 있는 작품을 먼저 등록해 주세요." : message}</p>
      <ul className="vault-file-list">
        {props.files.length === 0 ? <li className="empty-row">등록된 원본 파일이 없습니다.</li> : props.files.slice(0, 8).map((file) => <li key={file.id}><div><strong>{file.fileName}</strong><span>{workTitle(props.works, file.workId)} · v{file.versionNumber} · {file.visibility}</span></div><span className={`vault-status vault-${file.status}`}>{formatVaultStatus(file.status)}</span></li>)}
      </ul>
    </section>
  );
}

function browserApiHeaders(workspaceId: string): Record<string, string> {
  const accessToken = sessionStorage.getItem("artist-guild-access-token")?.trim();
  const developmentSubject = process.env.NEXT_PUBLIC_DEVELOPMENT_SUBJECT;
  return {
    "x-workspace-id": workspaceId,
    ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    ...(!accessToken && developmentSubject
      ? { "x-development-subject": developmentSubject }
      : {}),
  };
}

async function responseError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null) as { message?: string } | null;
  return new Error(body?.message ?? `업로드 요청에 실패했습니다. (${response.status})`);
}

function formatVaultStatus(status: VaultFileResponse["status"]): string {
  return ({
    available: "사용 가능",
    pending_upload: "업로드 대기",
    quarantined: "격리 검사",
    rejected: "거부됨",
    validated: "형식 확인",
    verified: "악성 검사 완료",
  } satisfies Record<VaultFileResponse["status"], string>)[status];
}

function workTitle(works: WorkResponse[], workId: string): string {
  return works.find((work) => work.id === workId)?.title ?? "작품";
}
