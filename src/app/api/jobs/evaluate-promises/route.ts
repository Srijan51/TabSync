import { requireOwnerSession } from '@/server/auth/owner-session';
import { jsonWithRequestId, UnauthorizedError, withApiHandler } from '@/server/errors';
import { runNightlyPromiseEvaluation } from '@/server/payment-pattern/service';

export const POST = withApiHandler(async (req, _ctx, requestId) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get('authorization')?.trim();

  let shopId: string | undefined;
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    shopId = undefined; // Run across all shops
  } else {
    try {
      const session = await requireOwnerSession(req);
      shopId = session.shopId;
    } catch {
      throw new UnauthorizedError('Unauthorized to run promise evaluation job.');
    }
  }

  const result = await runNightlyPromiseEvaluation(shopId);

  return jsonWithRequestId(
    {
      ok: true,
      ...result,
      requestId,
    },
    requestId,
    200,
  );
});
