export interface SseMessage {
  id?: string;
  event: string;
  data: string;
}

export async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onMessage: (message: SseMessage) => void,
  onCursor: (id: string) => void,
  signal: AbortSignal
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "";
  let data: string[] = [];

  const processLine = (line: string) => {
    if (line === "") {
      if (data.length > 0) onMessage({ id: currentId, event: event || "message", data: data.join("\n") });
      event = "";
      data = [];
      return;
    }
    if (line.startsWith(":")) return;
    const separator = line.indexOf(":");
    const field = separator < 0 ? line : line.slice(0, separator);
    let value = separator < 0 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    if (field === "data") data.push(value);
    if (field === "id" && !value.includes("\0")) {
      currentId = value;
      onCursor(value);
    }
  };

  let currentId: string | undefined;
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = processLines(buffer, processLine, false);
    }
    buffer += decoder.decode();
    processLines(buffer, processLine, true);
  } finally {
    if (signal.aborted) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function processLines(
  input: string,
  processLine: (line: string) => void,
  flush: boolean
): string {
  let start = 0;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (character !== "\n" && character !== "\r") continue;
    if (character === "\r" && index === input.length - 1 && !flush) break;
    processLine(input.slice(start, index));
    if (character === "\r" && input[index + 1] === "\n") index += 1;
    start = index + 1;
  }
  if (flush) {
    if (start < input.length) processLine(input.slice(start));
    else if (input.endsWith("\n") || input.endsWith("\r")) processLine("");
    return "";
  }
  return input.slice(start);
}
