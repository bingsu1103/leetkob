import type { PublicationReadiness } from "./api.js";
import { formatTime } from "./ui.js";

export function PublishReadinessPanel({
  readiness,
}: {
  readiness: PublicationReadiness;
}) {
  if (readiness.publishedAt) return null;
  return (
    <section className="stack" aria-label="Điều kiện công bố">
      <strong>
        {readiness.canPublish
          ? "Có thể công bố điểm"
          : "Chưa đủ điều kiện công bố"}
      </strong>
      <ul>
        <li>Hạn nộp {formatTime(readiness.deadline)}</li>
        <li>{readiness.countedPendingJudge} bài còn chờ chấm</li>
        <li>{readiness.pendingReviews} mục còn chờ duyệt</li>
        <li>{readiness.pendingRechecks} bài đang soát lại</li>
      </ul>
    </section>
  );
}
