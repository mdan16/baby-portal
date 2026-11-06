// Server-Sent Events の組み立てと読み取り（docs/design.md 6.0.4）。サーバーとブラウザの両方で使う
export type SseEvent = { type: string; data: unknown };

export function formatSse(type: string, data: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

// 受け取った文字列を足していき、区切り（空行）までの分をイベントにする。残りは次に回す
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const parts = buffer.split('\n\n');
  const rest = parts.pop() ?? '';
  for (const part of parts) {
    let type = 'message';
    const data: string[] = [];
    for (const line of part.split('\n')) {
      if (line.startsWith('event: ')) type = line.slice(7);
      else if (line.startsWith('data: ')) data.push(line.slice(6));
    }
    if (data.length > 0) events.push({ type, data: JSON.parse(data.join('\n')) });
  }
  return { events, rest };
}
