import type { RecoveryOperationReport } from "./api.js";
import type { Session } from "./session.js";
import { OperationReports, OperationTime } from "./OperationsPage.js";

function RecoveryDetails({ report }: { report: RecoveryOperationReport }) {
  const {
    backupAt,
    restoreCheckedAt,
    integrity,
    migrationVersion,
    sampleChecks,
  } = report;
  const restoreAttempted =
    typeof restoreCheckedAt === "string" &&
    Number.isFinite(Date.parse(restoreCheckedAt));
  const verified = integrity === "ok" && restoreAttempted;
  return (
    <article className="stack">
      <h2>Bản sao lưu</h2>
      <dl>
        <dt>Thời điểm sao lưu</dt>
        <dd>
          <OperationTime value={backupAt} />
        </dd>
        <dt>Đã thử phục hồi lúc</dt>
        <dd>
          {restoreAttempted ? (
            <OperationTime value={restoreCheckedAt} />
          ) : (
            "Chưa thử phục hồi"
          )}
        </dd>
        <dt>Phiên bản schema</dt>
        <dd>{migrationVersion ?? "Chưa kiểm tra"}</dd>
      </dl>
      {verified && (
        <p className="success">
          <strong>Đã xác minh phục hồi</strong>
        </p>
      )}
      {integrity === "invalid-manifest" && (
        <p className="error">
          <strong>Manifest không hợp lệ</strong>
        </p>
      )}
      {integrity === "failed" && (
        <p className="error">
          <strong>Kiểm tra phục hồi thất bại</strong>
        </p>
      )}
      {restoreAttempted && integrity === null && <p>Chưa xác minh phục hồi</p>}
      {sampleChecks && (
        <section className="stack">
          <h3>Số bản ghi kiểm tra</h3>
          <dl>
            <dt>Lớp</dt>
            <dd>{sampleChecks.classes ?? "Chưa kiểm tra"}</dd>
            <dt>Bài nộp</dt>
            <dd>{sampleChecks.submissions ?? "Chưa kiểm tra"}</dd>
            <dt>Phiên bản điểm</dt>
            <dd>{sampleChecks.gradeRevisions ?? "Chưa kiểm tra"}</dd>
            <dt>Khiếu nại</dt>
            <dd>{sampleChecks.appeals ?? "Chưa kiểm tra"}</dd>
          </dl>
        </section>
      )}
    </article>
  );
}

export function RecoveryStatusPage({ session }: { session: Session }) {
  return (
    <OperationReports
      session={session}
      kind="recovery"
      title="Sao lưu và phục hồi"
    >
      {(reports) =>
        reports.map((report, index) => (
          <RecoveryDetails
            key={report.id ?? `${report.backupAt}-${index}`}
            report={report}
          />
        ))
      }
    </OperationReports>
  );
}
