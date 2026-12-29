import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { initialState, type PortalState } from "./data";

const localLock = globalThis as typeof globalThis & {
  portalWrite?: Promise<unknown>;
};

export class StateConflict extends Error {}

async function firestoreDocument() {
  const { Firestore } = await import("@google-cloud/firestore");
  return new Firestore().doc("portal/workspace");
}

const directory = () =>
  process.env.DATA_DIRECTORY || path.join(process.cwd(), ".data");

export async function readState(): Promise<PortalState> {
  if (process.env.STORAGE_DRIVER === "firestore") {
    const snapshot = await (await firestoreDocument()).get();
    return snapshot.exists ? (snapshot.data() as PortalState) : initialState();
  }
  if (process.env.K_SERVICE)
    throw new Error("Local storage is not supported on Cloud Run");
  try {
    return JSON.parse(
      await readFile(path.join(directory(), "portal.json"), "utf8"),
    ) as PortalState;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return initialState();
    throw error;
  }
}

export async function updateState(
  revision: number,
  mutate: (state: PortalState) => void,
): Promise<PortalState> {
  function apply(state: PortalState) {
    if (state.revision !== revision)
      throw new StateConflict(
        "Data changed in another tab. Reload before saving.",
      );
    mutate(state);
    state.revision += 1;
    if (Buffer.byteLength(JSON.stringify(state)) > 700000)
      throw new Error("Workspace exceeds this milestone's storage limit");
    return state;
  }
  if (process.env.STORAGE_DRIVER === "firestore") {
    const document = await firestoreDocument();
    return document.firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(document);
      const state = apply(
        snapshot.exists ? (snapshot.data() as PortalState) : initialState(),
      );
      transaction.set(document, JSON.parse(JSON.stringify(state)));
      return state;
    });
  }
  const pending = (localLock.portalWrite ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const state = apply(await readState());
      await mkdir(directory(), { recursive: true, mode: 0o700 });
      const temporary = path.join(directory(), `${randomUUID()}.tmp`);
      await writeFile(temporary, JSON.stringify(state, null, 2), {
        mode: 0o600,
      });
      await rename(temporary, path.join(directory(), "portal.json"));
      return state;
    });
  localLock.portalWrite = pending;
  return pending;
}
