import { useEffect, useState, type FormEvent } from "react";

import {
  errorMessage,
  listClasses,
  listLabs,
  listLabSubmissions,
  readMyProgress,
  type ClassSummary,
  type LabSummary,
  type MySubmissionSummary,
  type StudentLabProgress,
} from "./api.js";
import { useOperationRequest } from "./OperationsPage.js";
import { sessionScope, type Session } from "./session.js";
import { StudentProgress } from "./StudentProgress.js";
import { submissionStatus } from "./SubmissionHistory.js";
import { ErrorText, formatExactTime, Title } from "./ui.js";

const UPCOMING_LIMIT = 5;
type LatestSubmission = MySubmissionSummary | null | "unavailable";

type DashboardState = { key: string } & (
  | { error: string }
  | {
      classes: ClassSummary[];
      labs: LabSummary[];
      latest: ReadonlyMap<string, LatestSubmission>;
    }
);

// Judging finishes without the student, so wait for it only while it runs.
const whileJudging = ({ items }: { items: StudentLabProgress[] }) =>
  items.some(({ attempt }) => attempt === "pending") ? 5000 : undefined;

async function enrolledClasses(token: string, signal: AbortSignal) {
  const classes: ClassSummary[] = [];
  let cursor: string | null = null;
  do {
    const page = await listClasses(token, undefined, signal, cursor);
    classes.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && !signal.aborted);
  return classes;
}

function latestLabel(attempt: LatestSubmission | undefined) {
  if (attempt === undefined) return "Đang tải bài nộp…";
  if (attempt === null) return "Chưa nộp";
  if (attempt === "unavailable") return "Chưa tải được kết quả";
  return submissionStatus(attempt);
}

// The progress refreshes more often than the attempt details, so it decides.
function currentLabel(
  detail: LatestSubmission | undefined,
  state: StudentLabProgress["attempt"] | undefined,
) {
  const verdict =
    typeof detail === "object" && detail?.status === "judged"
      ? detail.verdict
      : undefined;
  if (state === "accepted") return "AC";
  if (state === "missing") return "Chưa nộp";
  if (state === "not-accepted" && (!verdict || verdict === "AC"))
    return "Chưa AC";
  if (state === "pending" && verdict) return "Đang chấm";
  return latestLabel(detail);
}

export function StudentDashboard({ session }: { session: Session }) {
  const [state, setState] = useState<DashboardState>();
  const [retry, setRetry] = useState(0);
  const [labCode, setLabCode] = useState("");
  const requestKey = JSON.stringify([sessionScope(session), retry]);
  const current = state?.key === requestKey ? state : undefined;
  const dashboard = current && "classes" in current ? current : undefined;

  const { state: progress, refresh } = useOperationRequest(
    session,
    readMyProgress,
    { enabled: true, interval: whileJudging },
  );

  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      try {
        const [classes, openLabs] = await Promise.all([
          enrolledClasses(session.token, signal),
          listLabs(session.token, null, { status: "open" }, signal),
        ]);
        if (signal.aborted) return;
        const labs = openLabs.items
          .toSorted(
            (a, b) =>
              a.deadline.localeCompare(b.deadline) || a.id.localeCompare(b.id),
          )
          .slice(0, UPCOMING_LIMIT);
        setState({ key: requestKey, classes, labs, latest: new Map() });

        const latest = await Promise.all(
          labs.map(async (lab): Promise<[string, LatestSubmission]> => {
            try {
              const page = await listLabSubmissions(
                session.token,
                lab.id,
                null,
                signal,
              );
              return [
                lab.id,
                page.items.find((item) => item.isCounted) ?? null,
              ];
            } catch {
              return [lab.id, "unavailable"];
            }
          }),
        );
        if (!signal.aborted) {
          setState({ key: requestKey, classes, labs, latest: new Map(latest) });
        }
      } catch (error) {
        if (!signal.aborted) {
          setState({ key: requestKey, error: errorMessage(error) });
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [requestKey, session.token]);

  function openLab(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (labCode.trim())
      location.hash = `#/labs/${encodeURIComponent(labCode.trim())}`;
  }

  return (
    <main className="narrow stack">
      <Title>Lớp của tôi</Title>
      <div className="actions">
        <a href="#/me/submissions">Lịch sử nộp bài</a>
        <a href="#/me/grades">Điểm của tôi</a>
      </div>
      {!current && <p role="status">Đang tải lớp và lab…</p>}
      {current && "error" in current && (
        <>
          <ErrorText>{current.error}</ErrorText>
          <button
            className="plain"
            type="button"
            onClick={() => setRetry(retry + 1)}
          >
            Thử lại
          </button>
        </>
      )}
      {progress && !progress.data && progress.pending && (
        <p role="status">Đang tải tiến độ…</p>
      )}
      {progress?.error && !progress.pending && (
        <>
          <ErrorText>{`Chưa tải được tiến độ. ${progress.error}`}</ErrorText>
          <button className="plain" type="button" onClick={refresh}>
            Thử lại
          </button>
        </>
      )}
      {dashboard && (
        <>
          {dashboard.classes.length === 0 ? (
            <p>Bạn chưa tham gia lớp nào.</p>
          ) : (
            <ul className="recent" aria-label="Lớp của tôi">
              {dashboard.classes.map((item) => (
                <li key={item.id}>
                  <a href={`#/classes/${encodeURIComponent(item.id)}`}>
                    {item.name}
                  </a>
                  {item.status === "archived" && (
                    <span className="soft"> · Đã lưu trữ</span>
                  )}
                  {progress?.data && (
                    <StudentProgress
                      labs={progress.data.items.filter(
                        ({ classId }) => classId === item.id,
                      )}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <section className="stack">
            <h2>Lab sắp đến hạn</h2>
            {dashboard.labs.length === 0 ? (
              <p>Không có lab đang nhận bài.</p>
            ) : (
              <ul className="recent" aria-label="Lab sắp đến hạn">
                {dashboard.labs.map((lab) => (
                  <li className="stack" key={lab.id}>
                    <div className="actions">
                      <a href={`#/labs/${encodeURIComponent(lab.id)}`}>
                        {lab.title}
                      </a>
                      <time dateTime={lab.deadline}>
                        {formatExactTime(lab.deadline)}
                      </time>
                      <strong>
                        {currentLabel(
                          dashboard.latest.get(lab.id),
                          progress?.data?.items.find(
                            ({ labId }) => labId === lab.id,
                          )?.attempt,
                        )}
                      </strong>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      <section className="stack">
        <h2>Mở lab bằng mã</h2>
        <form className="stack" onSubmit={openLab}>
          <label htmlFor="dashboard-lab-code">Mã lab</label>
          <div className="go">
            <input
              id="dashboard-lab-code"
              required
              autoComplete="off"
              spellCheck={false}
              value={labCode}
              onChange={(event) => setLabCode(event.target.value)}
            />
            <button className="primary">Mở lab</button>
          </div>
        </form>
      </section>
    </main>
  );
}
