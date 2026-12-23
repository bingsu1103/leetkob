import { useCallback, useState } from "react";

import {
  readClassProgress,
  type ClassProgressData,
  type TaDashboardData,
} from "./api.js";
import { useOperationRequest } from "./OperationsPage.js";
import type { Session } from "./session.js";
import { ErrorText, formatExactTime, percentOf } from "./ui.js";

const SOON_MS = 7 * 24 * 60 * 60_000;
const filters = {
  all: "Mọi lab",
  soon: "Sắp đến hạn (7 ngày)",
  overdue: "Đã quá hạn",
};
type Filter = keyof typeof filters;

function matches(lab: ClassProgressData["labs"][number], filter: Filter) {
  if (filter === "all") return true;
  if (filter === "overdue") return lab.status !== "open";
  return (
    lab.status === "open" && Date.parse(lab.deadline) - Date.now() <= SOON_MS
  );
}

function Students({ data }: { data: ClassProgressData }) {
  const total = data.labs.length;
  if (data.students.length === 0) return <p>Lớp chưa có sinh viên.</p>;
  return (
    <div className="table-scroll">
      <table className="data-table" aria-label="Tiến độ từng sinh viên">
        <thead>
          <tr>
            <th scope="col">Sinh viên</th>
            <th scope="col">Đã nộp</th>
            <th scope="col">Đạt AC</th>
            <th scope="col">Chưa nộp</th>
            <th scope="col">Tỷ lệ AC trên số lab</th>
          </tr>
        </thead>
        <tbody>
          {data.students.map(({ id, displayName, submitted, accepted }) => (
            <tr key={id}>
              <th scope="row">{displayName}</th>
              <td>
                {submitted}/{total}
              </td>
              <td>{accepted}</td>
              <td>{total - submitted}</td>
              <td>{percentOf(accepted, total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Labs({ data }: { data: ClassProgressData }) {
  const [filter, setFilter] = useState<Filter>("all");
  const names = new Map(
    data.students.map(({ id, displayName }) => [id, displayName]),
  );
  const total = data.students.length;
  const labs = data.labs.filter((lab) => matches(lab, filter));
  if (data.labs.length === 0) return <p>Lớp chưa có lab.</p>;
  return (
    <>
      <label>
        Lọc lab{" "}
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value as Filter)}
        >
          {Object.entries(filters).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {labs.length === 0 ? (
        <p>Không có lab phù hợp.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table" aria-label="Tiến độ từng lab">
            <thead>
              <tr>
                <th scope="col">Lab</th>
                <th scope="col">Hạn nộp</th>
                <th scope="col">Đã nộp</th>
                <th scope="col">Sinh viên chưa nộp</th>
              </tr>
            </thead>
            <tbody>
              {labs.map(({ labId, title, deadline, status, missing }) => {
                const submitted = total - missing.length;
                return (
                  <tr key={labId}>
                    <th scope="row">
                      <a
                        href={`#/labs/${encodeURIComponent(labId)}/submissions`}
                      >
                        {title}
                      </a>
                    </th>
                    <td>
                      <time dateTime={deadline}>
                        {formatExactTime(deadline)}
                      </time>
                      {status !== "open" && (
                        <span className="soft block">Đã quá hạn</span>
                      )}
                    </td>
                    <td>
                      {submitted}/{total} ({percentOf(submitted, total)})
                    </td>
                    <td>
                      {missing.length === 0 ? (
                        "Không có"
                      ) : (
                        <details>
                          <summary>{missing.length} sinh viên</summary>
                          <ul>
                            {missing.map((id) => (
                              <li key={id}>{names.get(id) ?? id}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function ClassProgress({
  session,
  classes,
}: {
  session: Session;
  classes: TaDashboardData["classes"];
}) {
  const [selected, setSelected] = useState(classes[0]?.id ?? "");
  const read = useCallback(
    (token: string, signal: AbortSignal) =>
      readClassProgress(token, selected, signal),
    [selected],
  );
  const { state, refresh } = useOperationRequest(session, read, {
    enabled: selected !== "",
    resource: selected,
  });
  return (
    <section className="stack">
      <h2>Tiến độ theo lớp</h2>
      <div>
        <label htmlFor="progress-class">Lớp</label>{" "}
        <select
          id="progress-class"
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
        >
          {classes.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {state?.error && !state.pending && (
        <>
          <ErrorText>{state.error}</ErrorText>
          <div className="actions">
            <button type="button" className="plain" onClick={refresh}>
              Thử lại
            </button>
          </div>
        </>
      )}
      {state?.data ? (
        <>
          <Students data={state.data} />
          <Labs key={selected} data={state.data} />
        </>
      ) : (
        (!state || state.pending) && <p role="status">Đang tải tiến độ…</p>
      )}
    </section>
  );
}
