import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import { ApiError, createLab, errorMessage, type NewLab } from "./api.js";
import { readProblemFiles } from "./problem-files.js";
import { rememberLab, type Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

const MAX_TESTS = 24;
const MAX_CONSTRAINTS = 12;

const emptyTest = { input: "", expectedOutput: "" };

function replace<T>(list: readonly T[], index: number, change: Partial<T>) {
  return list.map((item, at) => (at === index ? { ...item, ...change } : item));
}

export function CreateLabPage({ session }: { session: Session }) {
  const [classId, setClassId] = useState("demo-class");
  const [deadline, setDeadline] = useState("");
  const [lab, setLab] = useState<Omit<NewLab, "deadline">>({
    title: "",
    statement: "",
    tests: [emptyTest],
    constraints: [],
    outputComparison: "ignore-trailing-whitespace",
  });
  const [importStatus, setImportStatus] = useState("");
  const [importError, setImportError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { title, statement, tests, constraints, outputComparison } = lab;
  const change = (next: Partial<typeof lab>) =>
    setLab((current) => ({ ...current, ...next }));

  async function importFolder(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const picked = Array.from(input.files ?? []);
    setImporting(true);
    setImportError("");
    setImportStatus("");
    try {
      const problem = readProblemFiles(
        await Promise.all(
          picked.map(async (file) => ({
            path: file.webkitRelativePath,
            text: new TextDecoder("utf-8", {
              fatal: true,
              ignoreBOM: true,
            }).decode(await file.arrayBuffer()),
          })),
        ),
      );
      change(problem);
      setImportStatus(
        `Đã nhập ${problem.tests.length} test và ${problem.constraints.length} ràng buộc.`,
      );
    } catch (reason) {
      setImportError(
        reason instanceof Error && !(reason instanceof TypeError)
          ? reason.message
          : "Không đọc được thư mục. Các tệp cần ở dạng UTF-8.",
      );
    } finally {
      input.value = "";
      setImporting(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || importing) return;
    setSaving(true);
    setError("");
    try {
      const { id } = await createLab(classId.trim(), session.token, {
        ...lab,
        deadline: new Date(deadline).toISOString(),
      });
      rememberLab(session.token, id);
      if (mounted.current) location.hash = `#/labs/${encodeURIComponent(id)}`;
    } catch (reason) {
      setError(
        reason instanceof ApiError &&
          (reason.status === 0 || reason.status >= 500)
          ? "Chưa rõ lab đã được tạo hay chưa vì mất phản hồi. Tạo lại có thể sinh ra hai lab; hãy dùng mã lab mới nhất."
          : errorMessage(reason),
      );
      setSaving(false);
    }
  }

  return (
    <main>
      <form
        className="create"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <Title>Tạo lab mới</Title>
        <fieldset disabled={saving || importing}>
          <section className="part">
            <div>
              <h2>Nhập đề có sẵn</h2>
              <p className="soft">
                Thư mục gồm statement.md, constraints.json và tests.
              </p>
            </div>
            <div className="stack">
              <label>
                Chọn thư mục đề
                <input
                  type="file"
                  multiple
                  {...{ webkitdirectory: "" }}
                  onChange={(event) => {
                    void importFolder(event);
                  }}
                />
              </label>
              <p role="status" className="success">
                {importStatus}
              </p>
              {importError && <ErrorText>{importError}</ErrorText>}
            </div>
          </section>

          <section className="part">
            <h2>Thông tin</h2>
            <div className="stack">
              <div className="pair">
                <label>
                  Tên lab
                  <input
                    required
                    maxLength={200}
                    value={title}
                    onChange={(event) => change({ title: event.target.value })}
                  />
                </label>
                <label>
                  Lớp
                  <input
                    required
                    value={classId}
                    onChange={(event) => setClassId(event.target.value)}
                  />
                </label>
              </div>
              <label>
                Đề bài
                <textarea
                  required
                  rows={6}
                  value={statement}
                  onChange={(event) =>
                    change({ statement: event.target.value })
                  }
                />
              </label>
              <div className="pair">
                <label>
                  Hạn nộp
                  <input
                    type="datetime-local"
                    required
                    value={deadline}
                    onChange={(event) => setDeadline(event.target.value)}
                  />
                </label>
                <fieldset>
                  <legend>So sánh kết quả</legend>
                  <label className="radio">
                    <input
                      type="radio"
                      name="comparison"
                      checked={outputComparison === "exact"}
                      onChange={() => change({ outputComparison: "exact" })}
                    />
                    Chính xác từng ký tự
                  </label>
                  <label className="radio">
                    <input
                      type="radio"
                      name="comparison"
                      checked={outputComparison !== "exact"}
                      onChange={() =>
                        change({
                          outputComparison: "ignore-trailing-whitespace",
                        })
                      }
                    />
                    Bỏ khoảng trắng cuối dòng
                  </label>
                </fieldset>
              </div>
            </div>
          </section>

          <section className="part">
            <div>
              <h2>Test</h2>
              <p className="soft">Sinh viên không thấy nội dung test.</p>
            </div>
            <div className="stack">
              {tests.map((test, index) => (
                <div className="test-row" key={index}>
                  <label>
                    Đầu vào {index + 1}
                    <textarea
                      className="mono"
                      rows={3}
                      value={test.input}
                      onChange={(event) =>
                        change({
                          tests: replace(tests, index, {
                            input: event.target.value,
                          }),
                        })
                      }
                    />
                  </label>
                  <label>
                    Kết quả mong đợi {index + 1}
                    <textarea
                      className="mono"
                      rows={3}
                      value={test.expectedOutput}
                      onChange={(event) =>
                        change({
                          tests: replace(tests, index, {
                            expectedOutput: event.target.value,
                          }),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="plain"
                    disabled={tests.length === 1}
                    aria-label={`Xóa test ${index + 1}`}
                    onClick={() =>
                      change({ tests: tests.filter((_, at) => at !== index) })
                    }
                  >
                    Xóa
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  disabled={tests.length >= MAX_TESTS}
                  onClick={() => change({ tests: [...tests, emptyTest] })}
                >
                  Thêm test
                </button>
              </div>
            </div>
          </section>

          <section className="part">
            <div>
              <h2>Ràng buộc</h2>
              <p className="soft">
                Câu bắt đầu bằng “Do not use” hoặc “Do not call”, với tên đặt
                trong dấu `, do luật cứng kiểm tra.
              </p>
            </div>
            <div className="stack">
              {constraints.map((constraint, index) => (
                <div className="constraint-row" key={index}>
                  <label>
                    Mã
                    <input
                      required
                      pattern="[a-zA-Z0-9_\-]{1,64}"
                      title="Chữ không dấu, số, gạch dưới hoặc gạch nối"
                      value={constraint.id}
                      onChange={(event) =>
                        change({
                          constraints: replace(constraints, index, {
                            id: event.target.value,
                          }),
                        })
                      }
                    />
                  </label>
                  <label>
                    Nội dung
                    <textarea
                      required
                      rows={2}
                      value={constraint.text}
                      onChange={(event) =>
                        change({
                          constraints: replace(constraints, index, {
                            text: event.target.value,
                          }),
                        })
                      }
                    />
                  </label>
                  <label>
                    Điểm trừ
                    <input
                      className="minus"
                      type="number"
                      required
                      min={0}
                      max={10}
                      step="any"
                      value={
                        Number.isNaN(constraint.deduction)
                          ? ""
                          : constraint.deduction
                      }
                      onChange={(event) =>
                        change({
                          constraints: replace(constraints, index, {
                            deduction: event.target.valueAsNumber,
                          }),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="plain"
                    aria-label={`Xóa ràng buộc ${constraint.id}`}
                    onClick={() =>
                      change({
                        constraints: constraints.filter(
                          (_, at) => at !== index,
                        ),
                      })
                    }
                  >
                    Xóa
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  disabled={constraints.length >= MAX_CONSTRAINTS}
                  onClick={() =>
                    change({
                      constraints: [
                        ...constraints,
                        {
                          id: `C${constraints.length + 1}`,
                          text: "",
                          deduction: 1,
                        },
                      ],
                    })
                  }
                >
                  Thêm ràng buộc
                </button>
              </div>
            </div>
          </section>

          <section className="part">
            <span />
            <div className="stack">
              {error && <ErrorText>{error}</ErrorText>}
              <div>
                <button className="primary" disabled={saving}>
                  {saving ? "Đang tạo…" : "Tạo lab"}
                </button>
              </div>
            </div>
          </section>
        </fieldset>
      </form>
    </main>
  );
}
