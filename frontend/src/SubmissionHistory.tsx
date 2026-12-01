import type { MySubmissionSummary } from "./api.js";
import { formatTime } from "./ui.js";

export function submissionStatus(item: MySubmissionSummary) {
  switch (item.status) {
    case "queued":
      return "Đang xếp hàng";
    case "running":
      return "Đang chấm";
    case "judged":
      return item.verdict ?? "Đã chấm";
  }
}

export function SubmissionHistory({
  items,
  activeId,
  onSelect,
}: {
  items: readonly MySubmissionSummary[];
  activeId?: string | undefined;
  onSelect?: ((id: string) => void) | undefined;
}) {
  if (items.length === 0) return <p>Chưa có bài nộp.</p>;

  return (
    <ul className="recent" aria-label="Các lần nộp">
      {items.map((item) => {
        const date = item.submittedAt;
        const href = `#/labs/${encodeURIComponent(item.labId)}?submission=${encodeURIComponent(item.id)}`;
        return (
          <li className="stack" key={item.id}>
            <div className="actions">
              {onSelect ? (
                <button
                  type="button"
                  className="plain"
                  aria-pressed={activeId === item.id}
                  onClick={() => onSelect(item.id)}
                >
                  Xem kết quả
                </button>
              ) : (
                <a href={href}>{item.title}</a>
              )}
              {date ? (
                <time dateTime={date}>{formatTime(date)}</time>
              ) : (
                <span className="soft">Chưa ghi thời gian nộp</span>
              )}
              <strong>{submissionStatus(item)}</strong>
              {item.isCounted && <span>Được tính điểm</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
