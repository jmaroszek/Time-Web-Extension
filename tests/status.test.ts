import { describe, expect, it, vi } from "vitest";

import { STATUS_REQUEST_TYPE } from "../src/constants";
import {
  isStatusRequest,
  listenForStatusRequests,
  readTabStatus,
  STATUS_REQUEST,
  type MessageEvent,
  type TabStatus
} from "../src/status";

const site = { protocol: "https:", origin: "https://www.youtube.com" };

describe("readTabStatus", () => {
  it("reports marking when the title ends with this page's own marker", () => {
    expect(readTabStatus(
      { title: "Video [[https://www.youtube.com/:TIME_URL_V1]]" },
      site
    )).toEqual({ reducedUrl: "https://www.youtube.com/", marking: true });
  });

  it("reports not marking when the page has stripped the marker", () => {
    expect(readTabStatus({ title: "Video" }, site)).toEqual({
      reducedUrl: "https://www.youtube.com/",
      marking: false
    });
  });

  it("does not count another site's marker as marking this one", () => {
    expect(readTabStatus(
      { title: "Fake [[https://example.com/:TIME_URL_V1]]" },
      site
    ).marking).toBe(false);
  });

  it("reports nothing for a page the marker never covers", () => {
    expect(readTabStatus(
      { title: "Local [[https://example.com/:TIME_URL_V1]]" },
      { protocol: "file:", origin: "null" }
    )).toEqual({ reducedUrl: null, marking: false });
  });

  it("answers with the origin only, never a path", () => {
    const status = readTabStatus({ title: "" }, site);
    expect(new URL(status.reducedUrl as string).pathname).toBe("/");
  });
});

describe("isStatusRequest", () => {
  it("accepts only the versioned status request", () => {
    expect(isStatusRequest(STATUS_REQUEST)).toBe(true);
    expect(isStatusRequest({ type: STATUS_REQUEST_TYPE })).toBe(true);
    expect(isStatusRequest({ type: "time-web-extension/tab-status-v2" })).toBe(false);
    expect(isStatusRequest({})).toBe(false);
    expect(isStatusRequest(null)).toBe(false);
    expect(isStatusRequest("time-web-extension/tab-status-v1")).toBe(false);
  });
});

describe("listenForStatusRequests", () => {
  function fakeEvent() {
    const listeners = new Set<Parameters<MessageEvent["addListener"]>[0]>();
    const event: MessageEvent = {
      addListener: (listener) => listeners.add(listener),
      removeListener: (listener) => listeners.delete(listener)
    };
    const dispatch = (message: unknown, senderId: string | undefined) => {
      const sendResponse = vi.fn<(response: TabStatus) => void>();
      for (const listener of listeners) listener(message, { id: senderId }, sendResponse);
      return sendResponse;
    };
    return { event, listeners, dispatch };
  }

  const status: TabStatus = { reducedUrl: "https://example.com/", marking: true };

  it("answers this extension's status request", () => {
    const { event, dispatch } = fakeEvent();
    listenForStatusRequests(event, "own-id", () => status);
    expect(dispatch(STATUS_REQUEST, "own-id")).toHaveBeenCalledWith(status);
  });

  it("ignores other senders and other messages", () => {
    const { event, dispatch } = fakeEvent();
    const readStatus = vi.fn(() => status);
    listenForStatusRequests(event, "own-id", readStatus);
    expect(dispatch(STATUS_REQUEST, "other-id")).not.toHaveBeenCalled();
    expect(dispatch(STATUS_REQUEST, undefined)).not.toHaveBeenCalled();
    expect(dispatch({ type: "something-else" }, "own-id")).not.toHaveBeenCalled();
    expect(readStatus).not.toHaveBeenCalled();
  });

  it("reads the status when asked, not when installed", () => {
    const { event, dispatch } = fakeEvent();
    let title = "Before";
    listenForStatusRequests(event, "own-id", () => readTabStatus({ title }, {
      protocol: "https:",
      origin: "https://example.com"
    }));
    title = "After [[https://example.com/:TIME_URL_V1]]";
    expect(dispatch(STATUS_REQUEST, "own-id")).toHaveBeenCalledWith({
      reducedUrl: "https://example.com/",
      marking: true
    });
  });

  it("removes its listener when stopped", () => {
    const { event, listeners } = fakeEvent();
    const stop = listenForStatusRequests(event, "own-id", () => status);
    expect(listeners.size).toBe(1);
    stop();
    expect(listeners.size).toBe(0);
  });
});
