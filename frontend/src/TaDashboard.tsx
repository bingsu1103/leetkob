import { useEffect, useState } from "react";

import { errorMessage, readTaDashboard } from "./api.js";
import { ClassProgress } from "./ClassProgress.js";
import type { Session } from "./session.js";
import { ErrorText, formatExactTime, Title } from "./ui.js";

type Dashboard = Awaited<ReturnType<typeof readTaDashboard>>;

export function TaDashboard({ session }: { session: Session }) {
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void readTaDashboard(session.token, controller.signal).then(
      (dashboard) => {
        if (!controller.signal.aborted) setData(dashboard);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(reason));
      },
    );
    return () => controller.abort();
  }, [session.token, session.accountId, attempt]);

  return (
    <main className="narrow stack">
      <Title>Tổng quan trợ giảng</Title>
      <div className="actions">
        <a className="primary" href="#/review-tasks">
          Cần duyệt
        </a>
      </div>
      {error ? (
        <>
          <ErrorText>{error}</ErrorText>
          <button
            className="plain"
            onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}
          >
            Thử lại
          </button>
        </>
      ) : !data ? (
        <p role="status">Đang tải tổng quan…</p>
      ) : (
        <>
          {data.classes.length === 0 && <p>Bạn chưa được phân công lớp nào.</p>}
          {data.classes.length > 0 && (
            <section className="stack">
              <h2>Lớp phụ trách</h2>
              <ul className="recent">
                {data.classes.map((entry) => (
                  <li key={entry.id}>
                    <a href={`#/classes/${encodeURIComponent(entry.id)}`}>
                      {entry.name}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.classes.length > 0 && (
            <ClassProgress session={session} classes={data.classes} />
          )}
          {data.upcomingLabs.length > 0 && (
            <section className="stack">
              <h2>Sắp đến hạn</h2>
              <ul className="stack">
                {data.upcomingLabs.map((lab) => (
                  <li key={lab.id}>
                    <a href={`#/labs/${encodeURIComponent(lab.id)}`}>
                      {lab.title}
                    </a>
                    <time className="soft block" dateTime={lab.deadline}>
                      {formatExactTime(lab.deadline)}
                    </time>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.countsByLab.length > 0 && (
            <section className="stack">
              <h2>Theo dõi bài nộp</h2>
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Lab</th>
                    <th scope="col">Đã nộp</th>
                    <th scope="col">Chưa nộp</th>
                    <th scope="col">Chờ chấm</th>
                    <th scope="col">Cần duyệt</th>
                    <th scope="col">Bài nộp</th>
                  </tr>
                </thead>
                <tbody>
                  {data.countsByLab.map((lab) => (
                    <tr key={lab.labId}>
                      <th scope="row">
                        <a href={`#/labs/${encodeURIComponent(lab.labId)}`}>
                          {lab.title}
                        </a>
                        <span className="soft block">
                          {
                            data.classes.find(({ id }) => id === lab.classId)
                              ?.name
                          }
                        </span>
                      </th>
                      <td>{lab.submitted}</td>
                      <td>{lab.missing}</td>
                      <td>
                        {lab.judgingPending > 0 ? (
                          <a
                            href={`#/labs/${encodeURIComponent(lab.labId)}/submissions`}
                          >
                            {lab.judgingPending}
                          </a>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {lab.requiredPending > 0 ? (
                          <a
                            href={`#/review-tasks?${new URLSearchParams({ classId: lab.classId, state: "pending" })}`}
                          >
                            {lab.requiredPending}
                          </a>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        <a
                          href={`#/labs/${encodeURIComponent(lab.labId)}/submissions`}
                        >
                          Danh sách bài nộp
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </main>
  );
}
