import type { WorkMedium, WorkContributor, UpdateWorkMetadataRequest } from "@artist-guild/contracts";

export const WORK_MEDIUM_LABELS: Record<WorkMedium, string> = {
  unspecified: "미지정", design: "디자인", illustration: "일러스트레이션",
  photography: "사진", music: "음악·사운드", video: "영상·모션",
  mixed: "복합 매체", other: "기타",
};

export function readWorkMetadata(form: FormData): UpdateWorkMetadataRequest {
  const medium = String(form.get("medium") ?? "unspecified") as WorkMedium;
  if (!Object.hasOwn(WORK_MEDIUM_LABELS, medium)) throw new Error("작품 매체를 확인해 주세요.");
  const names = form.getAll("contributorName");
  const roles = form.getAll("contributorRole");
  if (names.length !== roles.length || names.length > 50) throw new Error("참여 크레딧을 확인해 주세요.");
  const contributors: WorkContributor[] = names.map((name, index) => {
    const displayName = String(name).trim();
    const role = String(roles[index]).trim();
    if (!displayName || !role || displayName.length > 200 || role.length > 100) {
      throw new Error("참여자의 표시명(200자 이내)과 역할(100자 이내)을 모두 입력해 주세요.");
    }
    return { displayName, role };
  });
  const publicationUrls = String(form.get("publicationUrls") ?? "")
    .split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  return {
    medium, contributors, publicationUrls,
    authoredAt: readDate(form, "authoredAt"),
    firstPublishedAt: readDate(form, "firstPublishedAt"),
  };
}

function readDate(form: FormData, name: string): string | null {
  const raw = String(form.get(name) ?? "").trim();
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new Error("창작·공개 시각을 확인해 주세요.");
  return date.toISOString();
}

/** datetime-local displays local time, while the API records an explicit UTC instant. */
export function localDateInput(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 23);
}
