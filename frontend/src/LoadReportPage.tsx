import type { LoadOperationReport } from "./api.js";
import type { Session } from "./session.js";
import {
  OperationReports,
  OperationTime,
  operationMillis,
} from "./OperationsPage.js";

function LoadDetails({ report }: { report: LoadOperationReport }) {
  const {
    accepted,
    attempted,
    completed,
    distinctReceipts,
    environment,
    finalVerdicts,
    p95AcceptMs,
    p95JudgeMs,
    p95QueueMs,
    retryCount,
  } = report;
  const passed =
    report.passed &&
    attempted === 80 &&
    accepted === attempted &&
    distinctReceipts === attempted &&
    completed === attempted &&
    finalVerdicts.AC === attempted;
  const machine = [
    environment.cpu,
    environment.platform,
    environment.architecture,
  ]
    .filter(Boolean)
    .join(" · ");
  const verdicts = Object.entries(finalVerdicts);

  return (
    <article className="stack">
      <h2>
        {environment.restartWorker
          ? "Thử tải khi khởi động lại worker"
          : "Thử tải nộp bài"}
      </h2>
      <p>
        <strong className={passed ? "success" : "error"}>
          {passed ? "Đạt" : "Thất bại"}
        </strong>
      </p>
      <dl>
        <dt>Commit</dt>
        <dd>
          <code className="statement">{report.commit}</code>
        </dd>
        {environment.workingTreeDirty && (
          <>
            <dt>Mã nguồn khi chạy</dt>
            <dd>Checkout có thay đổi chưa commit</dd>
          </>
        )}
        {environment.observedAt && (
          <>
            <dt>Thời điểm đo</dt>
            <dd>
              <OperationTime value={environment.observedAt} />
            </dd>
          </>
        )}
        {machine && (
          <>
            <dt>Máy đo</dt>
            <dd>{machine}</dd>
          </>
        )}
        {environment.node && (
          <>
            <dt>Node.js</dt>
            <dd>{environment.node}</dd>
          </>
        )}
        {environment.sandboxImage && (
          <>
            <dt>Ảnh sandbox</dt>
            <dd>{environment.sandboxImage}</dd>
          </>
        )}
        {environment.sandboxImageId && (
          <>
            <dt>Mã ảnh sandbox</dt>
            <dd>
              <code className="statement">{environment.sandboxImageId}</code>
            </dd>
          </>
        )}
        {environment.workerCount !== undefined && (
          <>
            <dt>Số worker</dt>
            <dd>{environment.workerCount}</dd>
          </>
        )}
        {environment.leaseMs !== undefined && (
          <>
            <dt>Lease</dt>
            <dd>{operationMillis(environment.leaseMs)}</dd>
          </>
        )}
        <dt>Yêu cầu được nhận</dt>
        <dd>
          {accepted}/{attempted}
        </dd>
        <dt>Biên nhận riêng</dt>
        <dd>{distinctReceipts}</dd>
        <dt>Bài có kết quả cuối</dt>
        <dd>{completed}</dd>
        <dt>Lượt chấm lại</dt>
        <dd>{retryCount}</dd>
      </dl>
      <section className="stack" aria-label="Độ trễ p95">
        <h3>Độ trễ p95</h3>
        <dl>
          <dt>Nhận biên nhận</dt>
          <dd>{operationMillis(p95AcceptMs)}</dd>
          <dt>Chờ worker</dt>
          <dd>{operationMillis(p95QueueMs)}</dd>
          <dt>Chấm bài</dt>
          <dd>{operationMillis(p95JudgeMs)}</dd>
        </dl>
      </section>
      {verdicts.length > 0 && (
        <section className="stack">
          <h3>Kết quả chấm</h3>
          <dl>
            {verdicts.map(([verdict, count]) => (
              <div key={verdict}>
                <dt>{verdict}</dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}

export function LoadReportPage({ session }: { session: Session }) {
  return (
    <OperationReports session={session} kind="load" title="Báo cáo thử tải">
      {(reports) =>
        reports.map((report, index) => (
          <LoadDetails
            key={report.id ?? `${report.commit}-${index}`}
            report={report}
          />
        ))
      }
    </OperationReports>
  );
}
