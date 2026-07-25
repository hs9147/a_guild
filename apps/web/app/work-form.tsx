"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

interface WorkFormProps {
  disabled: boolean;
  workspaceId: string;
}

export function WorkForm({
  disabled,
  workspaceId,
}: WorkFormProps): React.JSX.Element {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSubmitting(true);
    setMessage("");

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const title = String(form.get("title") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();

    try {
      const response = await fetch("/backend/v1/works", {
        body: JSON.stringify({
          ...(description ? { description } : {}),
          title,
        }),
        headers: {
          "content-type": "application/json",
          "x-workspace-id": workspaceId,
        },
        method: "POST",
      });

      if (!response.ok) {
        throw new Error("작품을 등록하지 못했습니다.");
      }

      formElement.reset();
      setMessage("작품을 등록했습니다.");
      router.refresh();
    } catch {
      setMessage("API 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="work-form" onSubmit={(event) => void onSubmit(event)}>
      <label>
        작품명
        <input
          disabled={disabled || submitting}
          maxLength={200}
          name="title"
          placeholder="예: 봄의 초상"
          required
        />
      </label>
      <label>
        메모
        <textarea
          disabled={disabled || submitting}
          maxLength={2000}
          name="description"
          placeholder="작품 설명이나 등록 목적을 적어두세요."
          rows={3}
        />
      </label>
      <div className="form-actions">
        <button disabled={disabled || submitting} type="submit">
          {submitting ? "등록 중…" : "작품 등록"}
        </button>
        <span aria-live="polite">{message}</span>
      </div>
    </form>
  );
}
