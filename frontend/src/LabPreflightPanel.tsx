import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  errorMessage,
  readPreflight,
  startPreflight,
  type PreflightResult,
} from "./api.js";
import { ErrorText } from "./ui.js";

const statuses = {
  queued: "Đang chờ",
  running: "Đang kiểm định",
  retrying: "Đang chờ thử lại",
  completed: "Đã hoàn tất",
};

export function LabPreflightPanel({
  draftId,
  version,
  token,
}: {
  draftId: string;
  version: number;
  token: string;
}) {
  const [source, setSource] = useState("");
  const [samples, setSamples] = useState<{ label: string; source: string }[]>(
    [],
  );
  const [id, setId] = useState("");
  const [report, setReport] = useState<PreflightResult>();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const retryKey = useRef<{ body: string; key: string } | undefined>(undefined);
  const completed = report?.status === "completed";

  useEffect(() => {
    if (!id || completed) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await readPreflight(
          token,
          draftId,
          id,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setReport(result);
        setProblem("");
        if (result.status === "completed") return;
      } catch (failure) {
        if (controller.signal.aborted) return;
        setProblem(errorMessage(failure));
      }
      timeout = setTimeout(() => {
        void poll();
      }, 1400);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [completed, draftId, id, token]);

  function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = {
      draftVersion: version,
      referenceSource: source,
      incorrectSamples: samples,
    };
    const body = JSON.stringify(input);
    if (retryKey.current?.body !== body)
      retryKey.current = { body, key: crypto.randomUUID() };
    setPending(true);
    setProblem("");
    void startPreflight(token, draftId, retryKey.current.key, input)
      .then(
        ({ id: next }) => {
          retryKey.current = undefined;
          setReport(undefined);
          setId(next);
        },
        (failure: unknown) => setProblem(errorMessage(failure)),
      )
      .finally(() => setPending(false));
  }

  return (
    <section className="part">
      <div>
        <h2>Kiểm định bộ test</h2>
        <p className="soft">
          Kiểm tra lời giải chuẩn và lời giải sai mẫu trên bản nháp đã lưu.
        </p>
      </div>
      <form className="stack" onSubmit={run}>
        <label htmlFor="reference-source">Lời giải chuẩn C++17</label>
        <textarea
          id="reference-source"
          rows={5}
          value={source}
          onChange={(event) => setSource(event.target.value)}
          required
        />
        {samples.map((sample, index) => (
          <fieldset className="stack" key={index}>
            <legend>Mẫu sai {index + 1}</legend>
            <label>
              Tên mẫu{" "}
              <input
                value={sample.label}
                onChange={(event) =>
                  setSamples(
                    samples.map((item, at) =>
                      at === index
                        ? { ...item, label: event.target.value }
                        : item,
                    ),
                  )
                }
                required
              />
            </label>
            <label>
              Mã nguồn mẫu{" "}
              <textarea
                rows={4}
                value={sample.source}
                onChange={(event) =>
                  setSamples(
                    samples.map((item, at) =>
                      at === index
                        ? { ...item, source: event.target.value }
                        : item,
                    ),
                  )
                }
                required
              />
            </label>
            <button
              type="button"
              className="plain"
              onClick={() =>
                setSamples(samples.filter((_, at) => at !== index))
              }
            >
              Bỏ mẫu
            </button>
          </fieldset>
        ))}
        <div className="actions">
          {samples.length < 4 && (
            <button
              type="button"
              className="plain"
              onClick={() =>
                setSamples([...samples, { label: "", source: "" }])
              }
            >
              Thêm mẫu sai
            </button>
          )}
          <button
            className="primary"
            disabled={pending || Boolean(id && !completed)}
          >
            {pending ? "Đang gửi…" : "Kiểm định"}
          </button>
        </div>
        {problem && <ErrorText>{problem}</ErrorText>}
        {id && (
          <p role="status">{report ? statuses[report.status] : "Đang chờ"}</p>
        )}
        {report && (report.stale || report.draftVersion !== version) && (
          <p role="alert">Kết quả thuộc phiên bản cũ của bản nháp.</p>
        )}
        {report?.referenceVerdicts && (
          <section aria-label="Kết quả lời giải chuẩn">
            <h3>Lời giải chuẩn · {report.referenceVerdicts.verdict}</h3>
            <ul>
              {report.referenceVerdicts.tests.map((test) => (
                <li key={test.test}>
                  Test {test.test} · {test.verdict}
                </li>
              ))}
            </ul>
          </section>
        )}
        {report?.samples.map((sample) => (
          <p key={sample.label}>
            {sample.label} · {sample.verdict}
          </p>
        ))}
        {report?.warnings.map((warning) => (
          <p role="alert" key={warning.label}>
            Mẫu sai “{warning.label}” qua tất cả test.
          </p>
        ))}
      </form>
    </section>
  );
}
