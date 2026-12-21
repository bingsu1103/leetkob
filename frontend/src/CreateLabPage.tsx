import {
  useEffect,
  useRef,
  useLayoutEffect,
  type RefObject,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import {
  addLabTemplate,
  ApiError,
  createDraft,
  listClasses,
  readClass,
  type ClassSummary,
  errorMessage,
  openDraft,
  previewDraft,
  readDraft,
  saveDraft,
  type Lab,
  type LabDraft,
  type NewLab,
} from "./api.js";
import {
  LabMetadata,
  LabMetadataFields,
  normalizeMetadata,
} from "./LabMetadata.js";
import { ProblemStatement } from "./ProblemStatement.js";
import { LabPreflightPanel } from "./LabPreflightPanel.js";
import { readProblemFiles } from "./problem-files.js";
import { rememberLab, sessionScope, type Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

const MAX_TESTS = 24;
const MAX_CONSTRAINTS = 12;

const emptyTest = { input: "", expectedOutput: "" };

function replace<T>(list: readonly T[], index: number, change: Partial<T>) {
  return list.map((item, at) => (at === index ? { ...item, ...change } : item));
}

function localDeadline(value: string) {
  if (!value) return "";
  const time = new Date(value);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

const emptyDefinition: NewLab = {
  title: "",
  statement: "",
  deadline: "",
  tests: [emptyTest],
  constraints: [],
  outputComparison: "ignore-trailing-whitespace",
};

export function confirmDiscard(dirty: boolean) {
  return (
    !dirty ||
    window.confirm(
      "Bạn có thay đổi chưa lưu. Rời trang và bỏ các thay đổi này?",
    )
  );
}

function classLabel(course: ClassSummary) {
  return course.name + " (" + course.id + ")";
}

type AuthorProps = {
  session: Session;
  dirtyRef?: RefObject<boolean> | undefined;
};

export function CreateLabPage({
  session,
  initialClassId,
  draftId,
  dirtyRef,
}: AuthorProps & {
  initialClassId?: string | undefined;
  draftId?: string | undefined;
}) {
  const [attempt, retry] = useState(0);
  const [classes, setClasses] = useState<ClassSummary[]>();
  const [selected, setSelected] = useState(initialClassId);
  const [saved, setSaved] = useState<LabDraft>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      if (initialClassId) {
        const course = await readClass(session.token, initialClassId, signal);
        if (signal.aborted) return;
        if (course.status !== "active" || course.id !== initialClassId) {
          setError("Lớp không còn hoạt động.");
          return;
        }
        if (draftId) {
          const draft = await readDraft(session.token, draftId, signal);
          if (signal.aborted) return;
          if (draft.classId !== course.id || draft.id !== draftId) {
            setError("Không tìm thấy bản nháp.");
            return;
          }
          setSaved(draft);
        }
        setClasses([course]);
        return;
      }
      const active: ClassSummary[] = [];
      let cursor: string | null = null;
      do {
        const page = await listClasses(
          session.token,
          undefined,
          signal,
          cursor,
        );
        if (signal.aborted) return;
        active.push(...page.items.filter((item) => item.status === "active"));
        cursor = page.nextCursor;
      } while (cursor);
      setClasses(active);
    }
    void load().catch((reason: unknown) => {
      if (!signal.aborted) setError(errorMessage(reason));
    });
    return () => controller.abort();
  }, [session.token, initialClassId, draftId, attempt]);
  const course = classes?.find((item) => item.id === selected);
  if (course)
    return (
      <AuthorForm
        session={session}
        course={course}
        savedDraft={saved}
        changeClass={initialClassId ? undefined : () => setSelected(undefined)}
        dirtyRef={dirtyRef}
      />
    );
  return (
    <main className="narrow stack">
      <Title>Tạo lab mới</Title>
      {error ? (
        <>
          <ErrorText>{error}</ErrorText>
          <button
            onClick={() => {
              setError("");
              retry(attempt + 1);
            }}
          >
            Thử lại
          </button>
        </>
      ) : !classes ? (
        <p role="status">{draftId ? "Đang tải bản nháp…" : "Đang tải lớp…"}</p>
      ) : classes.length === 0 ? (
        <p role="status">
          Bạn chưa được phân công lớp đang hoạt động. Hãy liên hệ quản trị viên
          để được phân công.
        </p>
      ) : (
        <label>
          Lớp
          <select
            className="lab-class-select"
            value=""
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="" disabled>
              Chọn lớp phụ trách
            </option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>
                {classLabel(item)}
              </option>
            ))}
          </select>
        </label>
      )}
    </main>
  );
}

function sameDefinition(next: NewLab, current: NewLab) {
  return (
    next.title === current.title &&
    next.statement === current.statement &&
    next.deadline === current.deadline &&
    next.outputComparison === current.outputComparison &&
    next.difficulty === current.difficulty &&
    JSON.stringify(next.topics ?? []) ===
      JSON.stringify(current.topics ?? []) &&
    JSON.stringify(next.tests) === JSON.stringify(current.tests) &&
    JSON.stringify(next.constraints) === JSON.stringify(current.constraints)
  );
}

function AuthorForm({
  session,
  course,
  savedDraft,
  changeClass,
  dirtyRef,
}: AuthorProps & {
  course: ClassSummary;
  savedDraft: LabDraft | undefined;
  changeClass: (() => void) | undefined;
}) {
  const { deadline: originalDeadline, ...initial } =
    savedDraft?.definition ?? emptyDefinition;
  const [deadline, setDeadline] = useState(localDeadline(originalDeadline));
  const [lab, setLab] = useState<Omit<NewLab, "deadline">>(initial);
  const [importStatus, setImportStatus] = useState("");
  const [importError, setImportError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [draft, setDraft] = useState(savedDraft);
  const [preview, setPreview] = useState<Lab>();
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { title, statement, tests, constraints, outputComparison } = lab;
  const change = (next: Partial<typeof lab>) => {
    setLab((current) => ({ ...current, ...next }));
    setPreview(undefined);
    setNotice("");
  };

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

  function definition(): NewLab {
    const stored = draft?.definition.deadline ?? "";
    return {
      ...lab,
      ...normalizeMetadata(lab),
      deadline:
        !deadline || deadline === localDeadline(stored)
          ? deadline
            ? stored
            : ""
          : new Date(deadline).toISOString(),
    };
  }

  const next = definition();
  const dirty = !sameDefinition(next, draft?.definition ?? emptyDefinition);
  useLayoutEffect(() => {
    if (!dirty) return;
    if (dirtyRef) dirtyRef.current = true;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => {
      if (dirtyRef) dirtyRef.current = false;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, dirtyRef]);

  async function updateDraft() {
    if (draft && !dirty) return draft;
    const saved = draft
      ? await saveDraft(session.token, draft.id, draft.version, next)
      : await createDraft(session.token, course.id, { definition: next });
    if (!mounted.current) throw new Error("Form closed");
    if (dirtyRef) dirtyRef.current = false;
    const { deadline: savedDeadline, ...fields } = saved.definition;
    setLab(fields);
    setDeadline(localDeadline(savedDeadline));
    setDraft(saved);
    setPreview(undefined);
    return saved;
  }

  function prepare(action: () => Promise<void>) {
    setSaving(true);
    setError("");
    setNotice("");
    void action()
      .catch((failure: unknown) => setError(errorMessage(failure)))
      .finally(() => setSaving(false));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || importing) return;
    setSaving(true);
    setError("");
    try {
      const saved = await updateDraft();
      const { id } = await openDraft(session.token, saved.id, saved.version);
      rememberLab(sessionScope(session), id);
      if (mounted.current) location.hash = `#/labs/${encodeURIComponent(id)}`;
    } catch (reason) {
      setError(
        reason instanceof ApiError &&
          (reason.status === 0 || reason.status >= 500)
          ? "Chưa nhận được xác nhận mở lab. Bấm Mở nhận bài để thử lại trên cùng bản nháp."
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
        <Title>{draft ? "Soạn lab" : "Tạo lab mới"}</Title>
        {notice && <p role="status">{notice}</p>}
        <fieldset disabled={saving || importing || Boolean(draft?.openedLabId)}>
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
                  <input readOnly value={classLabel(course)} />
                </label>
              </div>
              {changeClass && !draft && (
                <div>
                  <button
                    className="plain"
                    type="button"
                    onClick={() => {
                      if (confirmDiscard(dirty)) changeClass();
                    }}
                  >
                    Chọn lớp khác
                  </button>
                </div>
              )}
              <LabMetadataFields lab={lab} onChange={change} />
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
                    onChange={(event) => {
                      setDeadline(event.target.value);
                      setPreview(undefined);
                      setNotice("");
                    }}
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
                <button
                  type="button"
                  className="plain"
                  disabled={saving}
                  onClick={() =>
                    prepare(async () => {
                      const saved = await updateDraft();
                      setNotice("Đã lưu bản nháp.");
                      if (!savedDraft)
                        location.hash = `#/classes/${encodeURIComponent(saved.classId)}/drafts/${encodeURIComponent(saved.id)}`;
                    })
                  }
                >
                  Lưu bản nháp
                </button>

                <button
                  type="button"
                  className="plain"
                  disabled={saving}
                  onClick={() =>
                    prepare(async () => {
                      const saved = await updateDraft();
                      setPreview(await previewDraft(session.token, saved.id));
                    })
                  }
                >
                  Xem như sinh viên
                </button>
                {draft && (
                  <button
                    type="button"
                    className="plain"
                    disabled={saving}
                    onClick={() =>
                      prepare(async () => {
                        const saved = await updateDraft();
                        await addLabTemplate(session.token, {
                          draftId: saved.id,
                        });
                        setNotice("Đã lưu vào kho đề.");
                      })
                    }
                  >
                    Lưu làm mẫu
                  </button>
                )}
                <button className="primary" disabled={saving}>
                  {saving ? "Đang xử lý…" : "Mở nhận bài"}
                </button>
              </div>
            </div>
          </section>
        </fieldset>
      </form>
      {draft?.openedLabId && (
        <p className="narrow">
          <a href={`#/labs/${encodeURIComponent(draft.openedLabId)}`}>
            Mở lab đã giao
          </a>
        </p>
      )}
      {preview && (
        <section className="narrow stack">
          <h2>Bản xem trước của sinh viên</h2>
          <h3>{preview.title || "Chưa có tiêu đề"}</h3>
          <LabMetadata lab={preview} />
          <ProblemStatement text={preview.statement} />
          <ul>
            {preview.constraints.map((item) => (
              <li key={item.id}>
                {item.text} · Trừ {item.deduction} điểm
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="plain"
            onClick={() => setPreview(undefined)}
          >
            Đóng bản xem trước
          </button>
        </section>
      )}
      {draft && !draft.openedLabId && (
        <div className="create">
          <LabPreflightPanel
            draftId={draft.id}
            version={draft.version}
            token={session.token}
          />
        </div>
      )}
    </main>
  );
}
