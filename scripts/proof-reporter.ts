// `node --test` reporter for `pnpm proof` (scripts/proof.ts): one JSON line per finished test and
// per stderr line, with just what proof.ts needs to sort the results.
interface TestEvent {
  type: string;
  data: {
    name?: string;
    file?: string;
    /** Where the test() call is: a template-literal name is matched by its source line (#1393). */
    line?: number;
    nesting?: number;
    message?: string;
    details?: { type?: string; error?: ErrorLike };
  };
}
interface ErrorLike {
  message?: string;
  code?: string;
  name?: string;
  failureType?: string;
  cause?: ErrorLike | unknown;
}

const plain = (e: unknown): ErrorLike | undefined =>
  e && typeof e === "object"
    ? { message: String((e as ErrorLike).message ?? ""), code: (e as ErrorLike).code, name: (e as ErrorLike).name, failureType: (e as ErrorLike).failureType }
    : e === undefined
      ? undefined
      : { message: String(e) };

export default async function* proofReporter(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of source) {
    if (type === "test:pass" || type === "test:fail") {
      if (data.details?.type === "suite") continue;
      const err = data.details?.error;
      yield `${JSON.stringify({
        kind: type === "test:pass" ? "pass" : "fail",
        name: data.name,
        file: data.file,
        line: data.line,
        nesting: data.nesting,
        error: plain(err),
        cause: plain(err?.cause),
      })}\n`;
    } else if (type === "test:stderr") {
      yield `${JSON.stringify({ kind: "stderr", file: data.file, message: data.message })}\n`;
    }
  }
}
