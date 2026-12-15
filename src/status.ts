import { STATUS_REQUEST_TYPE } from "./constants";
import { parseBrowserTitle } from "./title";
import { reducePageLocation, type PageLocation } from "./url";

// What the content script tells this extension's own popup about its tab. The
// reduced URL is the value already written into the title, so answering the
// popup discloses nothing the marker does not.
export type TabStatus = {
  reducedUrl: string | null;
  marking: boolean;
};

export type StatusRequest = { type: typeof STATUS_REQUEST_TYPE };

export const STATUS_REQUEST: StatusRequest = { type: STATUS_REQUEST_TYPE };

export function isStatusRequest(message: unknown): message is StatusRequest {
  return (
    typeof message === "object"
    && message !== null
    && (message as { type?: unknown }).type === STATUS_REQUEST_TYPE
  );
}

export function readTabStatus(
  document: Pick<Document, "title">,
  location: PageLocation
): TabStatus {
  const reducedUrl = reducePageLocation(location);
  // "Marking" means the title carries this page's own marker right now, not
  // merely that the script runs: a page can refuse or keep resetting its title.
  const marking = reducedUrl !== null
    && parseBrowserTitle(document.title).reducedUrl === reducedUrl;
  return { reducedUrl, marking };
}

type MessageSender = { id?: string | undefined };
type StatusListener = (
  message: unknown,
  sender: MessageSender,
  sendResponse: (response: TabStatus) => void
) => void;

export type MessageEvent = {
  addListener(listener: StatusListener): void;
  removeListener(listener: StatusListener): void;
};

export function listenForStatusRequests(
  onMessage: MessageEvent,
  extensionId: string,
  readStatus: () => TabStatus
): () => void {
  // runtime.onMessage only delivers this extension's own messages; the sender
  // check keeps that true even if a browser ever widens the event.
  const listener: StatusListener = (message, sender, sendResponse) => {
    if (sender.id !== extensionId || !isStatusRequest(message)) return;
    sendResponse(readStatus());
  };
  onMessage.addListener(listener);
  return () => onMessage.removeListener(listener);
}
