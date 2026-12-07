import { LoginRequiredError, NotFoundError, type GooglePhotos } from './google.ts';
import type { DeleteResult, Immich } from './immich.ts';
import type { State } from './state.ts';

type DeleteDeps = {
  google: GooglePhotos;
  immich: Immich;
  state: State;
  log: (entry: Record<string, unknown>) => void;
  maxConsecutiveFailures: number;
  attempts?: number;
  retryDelayMs?: number;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// One item, retried on transient errors. A login wall aborts the whole run (thrown).
const deleteOne = async (google: GooglePhotos, googleId: string, dryRun: boolean, attempts: number, retryDelayMs: number) => {
  for (let attempt = 1; ; attempt++) {
    try {
      if (dryRun) {
        return (await google.exists(googleId)) ? { success: true } : { success: false, error: 'Not found in Google Photos' };
      }
      await google.delete(googleId);
      return { success: true };
    } catch (error) {
      if (error instanceof LoginRequiredError) {
        throw error;
      }
      if (error instanceof NotFoundError) {
        // Found on the first try, gone now: an earlier attempt deleted it before timing out.
        return attempt === 1 ? { success: false, error: 'Not found in Google Photos' } : { success: true };
      }
      if (attempt >= attempts) {
        return { success: false, error: `Failed after ${attempts} attempts: ${String(error)}`.slice(0, 500) };
      }
      await sleep(retryDelayMs);
    }
  }
};

export const deleteDue = async ({
  google,
  immich,
  state,
  log,
  maxConsecutiveFailures,
  attempts = 5,
  retryDelayMs = 3000,
}: DeleteDeps) => {
  const { items, dryRun } = await immich.getDue();
  const byAsset = new Map(Object.entries(state.imported).map(([googleId, assetId]) => [assetId, googleId]));
  const results: DeleteResult[] = [];
  let consecutive = 0;
  let stopped = false;
  let aborted: unknown;
  let next = 0;

  for (; next < items.length; next++) {
    const { assetId } = items[next];
    let result: DeleteResult;
    let googleId: string | undefined;
    try {
      googleId = byAsset.get(assetId) ?? (await immich.getGoogleId(assetId));
      result = googleId
        ? { assetId, ...(await deleteOne(google, googleId, dryRun, attempts, retryDelayMs)) }
        : { assetId, success: false, error: 'No Google Photos id for this asset' };
      // Report each item right away so the web queue shows live progress.
      await immich.reportResults([result]);
    } catch (error) {
      aborted = error;
      break;
    }
    results.push(result);
    log({ action: dryRun ? 'delete-dry-run' : 'delete', googleId, ...result });
    consecutive = result.success ? 0 : consecutive + 1;
    if (consecutive >= maxConsecutiveFailures) {
      stopped = true;
      next++;
      break;
    }
  }

  // Hand the items this run did not finish back to the queue instead of leaving them waiting.
  const reason = aborted instanceof LoginRequiredError ? 'Google login required' : aborted ? String(aborted) : 'Stopped after repeated failures';
  const skipped = items.slice(next).map(({ assetId }) => ({ assetId, success: false, error: `Not deleted: ${reason}`.slice(0, 500) }));
  for (let i = 0; i < skipped.length; i += 100) {
    await immich.reportResults(skipped.slice(i, i + 100)).catch(() => {});
  }
  if (skipped.length > 0) {
    log({ action: 'delete-returned', count: skipped.length, reason });
  }
  if (aborted) {
    throw aborted;
  }

  return {
    dryRun,
    ok: results.filter(({ success }) => success).length,
    failed: results.filter(({ success }) => !success).length + skipped.length,
    stopped,
  };
};
