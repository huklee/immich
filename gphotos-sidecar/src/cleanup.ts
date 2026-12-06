import type { GooglePhotos } from './google.ts';
import type { DeleteResult, Immich } from './immich.ts';
import type { State } from './state.ts';

type DeleteDeps = {
  google: GooglePhotos;
  immich: Immich;
  state: State;
  log: (entry: Record<string, unknown>) => void;
  maxConsecutiveFailures: number;
};

export const deleteDue = async ({ google, immich, state, log, maxConsecutiveFailures }: DeleteDeps) => {
  const { items, dryRun } = await immich.getDue();
  const byAsset = new Map(Object.entries(state.imported).map(([googleId, assetId]) => [assetId, googleId]));
  const results: DeleteResult[] = [];
  let consecutive = 0;
  let stopped = false;

  for (const { assetId } of items) {
    const googleId = byAsset.get(assetId) ?? (await immich.getGoogleId(assetId));
    let result: DeleteResult;
    if (!googleId) {
      result = { assetId, success: false, error: 'No Google Photos id for this asset' };
    } else {
      try {
        if (dryRun) {
          const exists = await google.exists(googleId);
          result = exists ? { assetId, success: true } : { assetId, success: false, error: 'Not found in Google Photos' };
        } else {
          await google.delete(googleId);
          result = { assetId, success: true };
        }
      } catch (error) {
        result = { assetId, success: false, error: String(error).slice(0, 500) };
      }
    }
    results.push(result);
    log({ action: dryRun ? 'delete-dry-run' : 'delete', assetId, googleId, ...result });
    consecutive = result.success ? 0 : consecutive + 1;
    if (consecutive >= maxConsecutiveFailures) {
      stopped = true;
      break;
    }
  }

  for (let i = 0; i < results.length; i += 100) {
    await immich.reportResults(results.slice(i, i + 100));
  }

  return {
    dryRun,
    ok: results.filter(({ success }) => success).length,
    failed: results.filter(({ success }) => !success).length,
    stopped,
  };
};
