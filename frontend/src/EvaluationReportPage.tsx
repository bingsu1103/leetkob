import { useState } from "react";

import type { EvaluationMetrics, EvaluationOperationReport } from "./api.js";
import {
  OperationReports,
  OperationTime,
  operationUsd,
} from "./OperationsPage.js";
import type { Session } from "./session.js";
import { formatTime } from "./ui.js";

const percent = new Intl.NumberFormat("vi-VN", {
  style: "percent",
  maximumFractionDigits: 1,
});
const noMeasurement = "Chưa có số liệu";
const failures = new Map([
  ["checker-failed", "Checker không chạy xong."],
  ["predictions-invalid", "Dữ liệu dự đoán không hợp lệ."],
  ["cost-audit-invalid", "Không xác minh được chi phí."],
  ["scorer-input-invalid", "Đầu vào của bộ chấm không hợp lệ."],
  ["score-summary-invalid", "Tóm tắt kết quả đánh giá không hợp lệ."],
]);

function passes(metrics: EvaluationMetrics) {
  return (
    metrics.wrongful === 0 && metrics.recall >= 0.9 && metrics.unsureRate <= 0.2
  );
}

function runResult({
  exitCode,
  metrics,
}: Pick<EvaluationOperationReport, "exitCode" | "metrics">) {
  if (exitCode !== 0) return `Thất bại (mã thoát ${exitCode})`;
  if (!metrics) return "Chưa xác minh";
  return passes(metrics) ? "Đạt" : "Thất bại";
}

function showCost(cost: EvaluationOperationReport["cost"]) {
  const usd = cost?.costUsd;
  return typeof usd === "number" && Number.isFinite(usd)
    ? operationUsd(usd)
    : noMeasurement;
}

function showRange(range: { min: number; max: number } | null) {
  return range
    ? `${percent.format(range.min)} – ${percent.format(range.max)}`
    : noMeasurement;
}

function EvaluationDetails({
  title,
  report,
}: {
  title: string;
  report: EvaluationOperationReport;
}) {
  const { metrics, repeatSummary } = report;
  const result = runResult(report);
  const failure = report.failure
    ? (failures.get(report.failure) ?? "Không xác minh được kết quả đánh giá.")
    : undefined;
  return (
    <section className="stack" aria-label={title}>
      <h2>{title}</h2>
      <p>
        <strong className={result === "Đạt" ? "success" : "error"}>
          {result}
        </strong>
      </p>
      {failure && <p>{failure}</p>}
      <dl>
        <dt>Commit</dt>
        <dd>
          <code className="statement">{report.commit}</code>
        </dd>
        <dt>Phiên bản checker</dt>
        <dd>{report.checkerVersion}</dd>
        <dt>Bộ dữ liệu</dt>
        <dd>{report.dataset}</dd>
        <dt>Thời điểm đánh giá</dt>
        <dd>
          <OperationTime value={report.runAt} />
        </dd>
        <dt>Trừ điểm sai</dt>
        <dd>{metrics?.wrongful ?? noMeasurement}</dd>
        <dt>Recall</dt>
        <dd>
          {metrics
            ? `${percent.format(metrics.recall)} (${metrics.caught}/${metrics.violationLabels})`
            : noMeasurement}
        </dd>
        <dt>Chưa chắc chắn</dt>
        <dd>
          {metrics
            ? `${percent.format(metrics.unsureRate)} (${metrics.unsure}/${metrics.pairs})`
            : noMeasurement}
        </dd>
        <dt>Chi phí lượt này</dt>
        <dd>{showCost(report.cost)}</dd>
        <dt>Lượt gọi mô hình</dt>
        <dd>{report.cost?.modelCalls ?? noMeasurement}</dd>
      </dl>
      {repeatSummary && (
        <section className="stack">
          <h3>Kết quả chạy lặp</h3>
          <dl>
            <dt>Số cặp đổi kết quả</dt>
            <dd>{repeatSummary.changedPairs ?? noMeasurement}</dd>
            <dt>Khoảng recall</dt>
            <dd>{showRange(repeatSummary.recallRange)}</dd>
            <dt>Khoảng chưa chắc chắn</dt>
            <dd>{showRange(repeatSummary.unsureRateRange)}</dd>
          </dl>
          <table className="data-table" aria-label="Chi phí theo lần chạy">
            <thead>
              <tr>
                <th>Thời điểm</th>
                <th>Kết quả</th>
                <th>Chi phí</th>
              </tr>
            </thead>
            <tbody>
              {repeatSummary.runs.map((run, index) => (
                <tr key={`${run.runAt}-${index}`}>
                  <td>
                    <OperationTime value={run.runAt} />
                  </td>
                  <td>{runResult(run)}</td>
                  <td>{showCost(run.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  );
}

function CompareReports({ reports }: { reports: EvaluationOperationReport[] }) {
  const [selected, setSelected] = useState("");
  const [comparison, setComparison] = useState("");
  const options = reports
    .toSorted((a, b) => b.runAt.localeCompare(a.runAt))
    .map((report, index) => ({
      report,
      key: report.id ?? `${report.commit}-${index}`,
      label: `${report.commit.slice(0, 12)} · ${report.dataset} · ${formatTime(report.runAt)}`,
    }));
  const current = options.find(({ key }) => key === selected) ?? options[0];
  const other = options.find(({ key }) => key === comparison);
  if (!current) return null;

  return (
    <>
      <div className="actions">
        <label>
          Commit đang xem{" "}
          <select
            value={current.key}
            onChange={(event) => {
              const key = event.target.value;
              setSelected(key);
              if (key === comparison) setComparison("");
            }}
          >
            {options.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {options.length > 1 && (
          <label>
            Đối chiếu với commit{" "}
            <select
              value={comparison}
              onChange={(event) => setComparison(event.target.value)}
            >
              <option value="">Chọn commit</option>
              {options
                .filter(({ key }) => key !== current.key)
                .map(({ key, label }) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      <EvaluationDetails title="Báo cáo đã chọn" report={current.report} />
      {other && (
        <EvaluationDetails title="Báo cáo đối chiếu" report={other.report} />
      )}
    </>
  );
}

export function EvaluationReportPage({ session }: { session: Session }) {
  return (
    <OperationReports session={session} kind="eval" title="Đánh giá checker">
      {(reports) => <CompareReports reports={reports} />}
    </OperationReports>
  );
}
