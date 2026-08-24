"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { monitoringIntervalsForMinimum } from "./subscription-view";

interface WorkFormProps {
  disabled: boolean;
  minimumMonitoringIntervalMinutes: number;
  workLimitReached: boolean;
  workspaceId: string;
}

export function WorkForm({
  disabled,
  minimumMonitoringIntervalMinutes,
  workLimitReached,
  workspaceId,
}: WorkFormProps): React.JSX.Element {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [monitoringEnabled, setMonitoringEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const monitoringOptions = monitoringIntervalsForMinimum(
    minimumMonitoringIntervalMinutes,
  );
  const formDisabled = disabled || submitting || workLimitReached;

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSubmitting(true);
    setMessage("");

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const title = String(form.get("title") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const aiClassification = String(
      form.get("aiClassification") ?? "not_declared",
    );
    const monitoringIntervalMinutes = Number(
      form.get("monitoringIntervalMinutes") ?? 1440,
    );

    try {
      const accessToken = sessionStorage.getItem("artist-guild-access-token")?.trim();
      const developmentSubject = process.env.NEXT_PUBLIC_DEVELOPMENT_SUBJECT;
      const response = await fetch("/backend/v1/works", {
        body: JSON.stringify({
          aiDisclosure: {
            classification: aiClassification,
          },
          ...(description ? { description } : {}),
          monitoring: {
            enabled: monitoringEnabled,
            intervalMinutes: monitoringIntervalMinutes,
          },
          title,
        }),
        headers: {
          "content-type": "application/json",
          "x-workspace-id": workspaceId,
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          ...(!accessToken && developmentSubject
            ? { "x-development-subject": developmentSubject }
            : {}),
        },
        method: "POST",
      });

      if (!response.ok) {
        const error = await response.json().catch(() => null) as
          | { message?: string }
          | null;
        throw new Error(error?.message ?? "작품을 등록하지 못했습니다.");
      }

      formElement.reset();
      setMonitoringEnabled(true);
      setMessage("작품을 등록했습니다.");
      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "API 연결을 확인한 뒤 다시 시도해 주세요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="work-form" onSubmit={(event) => void onSubmit(event)}>
      <label>
        작품명
        <input
          disabled={formDisabled}
          maxLength={200}
          name="title"
          placeholder="예: 봄의 초상"
          required
        />
      </label>
      <label>
        메모
        <textarea
          disabled={formDisabled}
          maxLength={2000}
          name="description"
          placeholder="작품 설명이나 등록 목적을 적어두세요."
          rows={3}
        />
      </label>
      <label>
        AI 관련 자기신고
        <select
          defaultValue="not_declared"
          disabled={formDisabled}
          name="aiClassification"
        >
          <option value="not_declared">신고하지 않음</option>
          <option value="human">Human · 사람 창작</option>
          <option value="ai_assisted">AI-assisted · AI 보조</option>
          <option value="ai_generated">AI-generated · AI 생성</option>
          <option value="mixed">Mixed · 혼합</option>
        </select>
      </label>
      <label>
        모니터링 주기
        <select
          defaultValue={String(monitoringOptions[0]?.value ?? 1_440)}
          disabled={formDisabled}
          name="monitoringIntervalMinutes"
        >
          {monitoringOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          checked={monitoringEnabled}
          disabled={formDisabled}
          onChange={(event) => setMonitoringEnabled(event.target.checked)}
          type="checkbox"
        />
        작품 활성화 후 정기 모니터링 사용
      </label>
      <div className="form-actions">
        <button disabled={formDisabled} type="submit">
          {submitting ? "등록 중…" : "작품 등록"}
        </button>
        <span aria-live="polite">
          {workLimitReached
            ? "현재 플랜의 작품 수 한도에 도달했습니다."
            : message}
        </span>
      </div>
    </form>
  );
}
