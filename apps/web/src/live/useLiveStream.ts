import { useEffect, useRef, useState } from "react";
import { readSseStream } from "./sse.js";
import type { LiveEvent, LiveEventName } from "./types.js";

export type LiveStreamStatus = "connecting" | "connected" | "polling" | "closed";

export interface UseLiveStreamOptions {
  token?: string;
  enabled?: boolean;
  endpoint?: string;
  poll?: (signal: AbortSignal) => Promise<void>;
  pollIntervalMs?: number;
  onEvent?: (event: LiveEvent) => void;
}

export interface LiveStreamState {
  status: LiveStreamStatus;
  lastEventId: string | null;
}

const initialRetryMs = 500;
const maximumRetryMs = 30_000;

export function useLiveStream(options: UseLiveStreamOptions = {}): LiveStreamState {
  const {
    token,
    enabled = true,
    endpoint = "/api/live/stream",
    poll,
    pollIntervalMs = 5_000,
    onEvent
  } = options;
  const callbacks = useRef({ onEvent, poll });
  callbacks.current = { onEvent, poll };
  const [status, setStatus] = useState<LiveStreamStatus>(enabled ? "connecting" : "closed");
  const [lastEventId, setLastEventId] = useState<string | null>(null);
  const cursorRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setStatus("closed");
      return;
    }

    let stopped = false;
    let cursor = cursorRef.current;
    let retryAttempt = 0;
    let pollingTimer: ReturnType<typeof setInterval> | undefined;
    let pollingController: AbortController | undefined;
    const controller = new AbortController();

    const runPoll = async () => {
      const pollCallback = callbacks.current.poll;
      if (!pollCallback || stopped) return;
      pollingController?.abort();
      pollingController = new AbortController();
      try {
        await pollCallback(pollingController.signal);
      } catch {
        // Poll failures are retried on the next polling interval.
      }
    };

    const startPolling = () => {
      if (!callbacks.current.poll || pollingTimer) return;
      setStatus("polling");
      void runPoll();
      pollingTimer = setInterval(() => void runPoll(), Math.max(1000, pollIntervalMs));
    };

    const stopPolling = () => {
      if (pollingTimer) clearInterval(pollingTimer);
      pollingTimer = undefined;
      pollingController?.abort();
      pollingController = undefined;
    };

    const connect = async () => {
      while (!stopped && !controller.signal.aborted) {
        setStatus(pollingTimer ? "polling" : "connecting");
        const headers = new Headers({ Accept: "text/event-stream" });
        if (token) headers.set("Authorization", `Bearer ${token}`);
        if (cursor) headers.set("Last-Event-ID", cursor);
        const startedAt = Date.now();
        try {
          const response = await fetch(endpoint, {
            headers,
            signal: controller.signal,
            cache: "no-store"
          });
          if (!response.ok || !response.body) {
            throw new Error(`Live stream returned ${response.status}`);
          }
          if (response.headers.get("X-Live-Replay-Available") === "false") {
            await runPoll();
          }
          stopPolling();
          setStatus("connected");
          await readSseStream(
            response.body,
            (message) => {
              if (!isLiveEvent(message.event)) return;
              let data: unknown;
              try {
                data = JSON.parse(message.data) as unknown;
              } catch {
                return;
              }
              if (message.id) {
                cursor = message.id;
                cursorRef.current = message.id;
                setLastEventId(message.id);
              }
              callbacks.current.onEvent?.({
                id: message.id ?? cursor ?? "",
                event: message.event,
                data
              } as LiveEvent);
            },
            (id) => {
              if (!id) return;
              cursor = id;
              cursorRef.current = id;
              setLastEventId(id);
            },
            controller.signal
          );
          if (Date.now() - startedAt >= 30_000) retryAttempt = 0;
        } catch {
          if (controller.signal.aborted) break;
          startPolling();
        }

        if (stopped || controller.signal.aborted) break;
        if (!pollingTimer) startPolling();
        const retryMs = Math.min(maximumRetryMs, initialRetryMs * (2 ** retryAttempt));
        retryAttempt += 1;
        await wait(retryMs, controller.signal);
      }
    };

    void connect();
    return () => {
      stopped = true;
      controller.abort();
      stopPolling();
      setStatus("closed");
    };
  }, [enabled, endpoint, pollIntervalMs, token]);

  return { status, lastEventId };
}

function isLiveEvent(event: string): event is LiveEventName {
  return event === "ride.updated" ||
    event === "capacity.updated" ||
    event === "hold.expiring" ||
    event === "leaderboard.updated";
}

function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}
