import { PostsService } from '@/services/posts-service';
import { ValidateIdsMessage } from '@/types/validate-ids-message';

export const X_VALIDATOR_CONFIG: {
  matches: string[];
  batch: {
    size: number;
    flushIntervalMs: number;
    retryMs: number;
  };
} = {
  matches: ['*://x.com/*', '*://www.x.com/*', '*://twitter.com/*', '*://www.twitter.com/*'],
  batch: {
    size: 15,
    flushIntervalMs: 800,
    retryMs: 500,
  },
};

export default defineContentScript({
  matches: X_VALIDATOR_CONFIG.matches,
  runAt: 'document_idle',
  main() {
    console.log('[x-validator] initialized on', location.href);

    const seenPostIds = new Set<string>();
    const pendingIds: string[] = [];
    let flushTimer: number | null = null;

    function scheduleFlush(): void {
      if (flushTimer != null) return;
      flushTimer = window.setTimeout(flushPending, X_VALIDATOR_CONFIG.batch.flushIntervalMs);
    }

    async function flushPending(): Promise<void> {
      flushTimer = null;

      const batch = pendingIds.splice(0, X_VALIDATOR_CONFIG.batch.size);
      if (!batch.length) return;

      const msg: ValidateIdsMessage = { type: 'VALIDATE_POST_IDS', ids: batch };
      try {
        const reply = await browser.runtime.sendMessage(msg);
        console.log('[x-validator] background reply:', reply);
      } catch (err) {
        console.warn('[x-validator] background not ready, will retry', err);
        pendingIds.unshift(...batch);
        flushTimer = window.setTimeout(flushPending, X_VALIDATOR_CONFIG.batch.retryMs);
      }

      if (pendingIds.length && flushTimer == null) scheduleFlush();
    }

    function enqueueArticle(element: HTMLElement): void {
      (async () => {
        const postId = await PostsService.getIdFromArticle(element);
        if (!postId) return;
        if (seenPostIds.has(postId)) return;

        seenPostIds.add(postId);
        pendingIds.push(postId);

        scheduleFlush();
      })().catch((e) => console.error('[x-validator] enqueue failed', e));
    }

    function scanPageForArticles(): void {
      const articles = PostsService.queryArticles(document);
      for (const el of articles) enqueueArticle(el);
      console.log('[x-validator] scan: articles=', articles.length, 'seenIds=', seenPostIds.size);
    }

    scanPageForArticles();
    setInterval(scanPageForArticles, 5000);
  },
});
