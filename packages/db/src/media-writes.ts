// Editor media writes (07-6b). A registration is ONE batch: the media insert
// with RETURNING, its audit row (only when the insert changed a row), and the
// statement that fails when the row exists without this batch's audit row.
// storage_key is metadata only: no upload, presign or R2 exists until 07-7.
import type { Orm } from "./d1";
import type { MediaCreateInput, MediaWriteResult } from "./repository";

/** The media writes of one destination. */
export function mediaWrites(o: Orm, owner: string) {
  // RED STUB (07-6b): nothing is written until the batch is implemented.
  void o;
  void owner;
  return {
    async create(input: MediaCreateInput): Promise<MediaWriteResult> {
      void input;
      return { ok: false, reason: "unknown_place" };
    },
  };
}
