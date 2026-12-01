import { useEffect, useState } from "react";

import {
  createDraft,
  errorMessage,
  listLabTemplates,
  type LabTemplate,
} from "./api.js";
import type { Session } from "./session.js";
import { ErrorText, Title } from "./ui.js";

export function LabTemplatesPage({
  classId,
  session,
}: {
  classId: string;
  session: Session;
}) {
  const [q, setQ] = useState("");
  const [templates, setTemplates] = useState<LabTemplate[]>();
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void listLabTemplates(session.token, q, controller.signal).then(
      ({ items }) => {
        if (!controller.signal.aborted) {
          setTemplates(items);
          setProblem("");
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) setProblem(errorMessage(failure));
      },
    );
    return () => controller.abort();
  }, [q, session.token]);

  function copy(templateId: string) {
    setPending(true);
    setProblem("");
    void createDraft(session.token, classId, { templateId }).then(
      (draft) => {
        location.hash = `#/classes/${encodeURIComponent(classId)}/drafts/${encodeURIComponent(draft.id)}`;
      },
      (failure: unknown) => {
        setPending(false);
        setProblem(errorMessage(failure));
      },
    );
  }

  return (
    <main className="narrow stack">
      <Title>Kho đề</Title>
      <a href={`#/classes/${encodeURIComponent(classId)}/labs`}>
        Về danh sách lab
      </a>
      <label htmlFor="find-template">Tìm mẫu theo tiêu đề</label>
      <input
        id="find-template"
        value={q}
        onChange={(event) => setQ(event.target.value)}
      />
      {problem && <ErrorText>{problem}</ErrorText>}
      {!templates && !problem && <p role="status">Đang tải kho đề…</p>}
      {templates?.length === 0 && (
        <p>
          Chưa có mẫu phù hợp. Bạn có thể lưu một lab làm mẫu từ trang soạn.
        </p>
      )}
      {templates?.map((template) => (
        <section className="stack" key={template.id}>
          <h2>{template.title}</h2>
          <p>
            {template.definition.tests.length} test ·{" "}
            {template.definition.constraints.length} ràng buộc
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={pending}
              onClick={() => copy(template.id)}
            >
              Nhân bản vào lớp
            </button>
          </div>
        </section>
      ))}
    </main>
  );
}
